using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;
using NetrokonaCms.Api.Data;
using NetrokonaCms.Api.Security;
using NetrokonaCms.Api.Services;


var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers().AddJsonOptions(o =>
{
    o.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
    o.JsonSerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
});
builder.Services.Configure<FormOptions>(o => o.MultipartBodyLengthLimit = 31_000_000);
builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = 31_000_000);
builder.Services.AddHttpContextAccessor();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c => c.CustomSchemaIds(t => t.FullName?.Replace('+', '.')));

// --- one database for everything: content, submissions, comments, audit AND staff accounts/roles/permissions
// (settings are resolved lazily from the final IConfiguration, so every config source/override is honoured)S
// Database:Provider selects MySql (default) or Sqlite (local development).
builder.Services.AddDbContext<NetrokonaDbContext>((sp, options) =>
{
    var configuration = sp.GetRequiredService<IConfiguration>();

    var connectionString = configuration.GetConnectionString("Netrokona")
        ?? throw new InvalidOperationException(
            "ConnectionStrings:Netrokona is not configured.");

    var provider = configuration["Database:Provider"] ?? "MySql";
    if (provider.Equals("Sqlite", StringComparison.OrdinalIgnoreCase))
        options.UseSqlite(connectionString);
    else
        options.UseMySql(
            connectionString,
            new MySqlServerVersion(new Version(8, 0, 36)),
            mysql => mysql.EnableRetryOnFailure()
        );
});
builder.Services.AddSingleton(sp => new IdentityOptions
{
    RequireConfirmedEmail = sp.GetRequiredService<IConfiguration>().GetValue("Auth:RequireConfirmedEmail", true),
});
builder.Services.AddScoped<AccessService>();
builder.Services.AddScoped<IdentityService>();

builder.Services.AddNetrokonaAuth(builder.Environment);

builder.Services.AddSingleton(sp => sp.GetRequiredService<IConfiguration>().GetSection("Security").Get<SecurityOptions>() ?? new SecurityOptions());
builder.Services.AddSingleton(sp => sp.GetRequiredService<IConfiguration>().GetSection("Uploads").Get<UploadOptions>() ?? new UploadOptions());
builder.Services.AddSingleton(sp => sp.GetRequiredService<IConfiguration>().GetSection("Submissions").Get<SubmissionOptions>() ?? new SubmissionOptions());
builder.Services.AddScoped<RequestInfo>();
builder.Services.AddScoped<AuditService>();
builder.Services.AddScoped<DuplicateDetector>();
builder.Services.AddScoped<UploadService>();
builder.Services.AddScoped<ContentService>();
builder.Services.AddScoped<SubmissionService>();
builder.Services.AddScoped<CommentService>();

// --- rate limiting (per client IP)
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    void Add(string name, string key, int def, TimeSpan window) =>
        o.AddPolicy(name, ctx =>
        {
            var limit = ctx.RequestServices.GetRequiredService<IConfiguration>().GetValue($"RateLimiting:{key}", def);
            return RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = limit, Window = window, QueueLimit = 0 });
        });
    Add("login", "LoginPerMinute", 5, TimeSpan.FromMinutes(1));
    Add("submit", "SubmitPerHour", 10, TimeSpan.FromHours(1));
    Add("track", "TrackPerMinute", 20, TimeSpan.FromMinutes(1));
    Add("comment", "CommentPer10Minutes", 5, TimeSpan.FromMinutes(10));
    Add("public-read", "PublicReadPerMinute", 240, TimeSpan.FromMinutes(1));
});

var app = builder.Build();

// Admin commands (`dotnet run -- create-user ...`): run against the configured database and exit.
if (Cli.IsCommand(args))
{
    var provider = app.Configuration["Database:Provider"] ?? "MySql";
    if (args[0] == "migrate")   // create/upgrade the tables first, then seed roles
    {
        Environment.ExitCode = await Cli.RunAsync(app.Services, args);
        if (Environment.ExitCode == 0) await Initializer.RunAsync(app.Services, app.Configuration, provider, app.Logger);
    }
    else
    {
        await Initializer.RunAsync(app.Services, app.Configuration, provider, app.Logger);
        Environment.ExitCode = await Cli.RunAsync(app.Services, args);
    }
    return;
}

if (app.Configuration.GetValue("Proxy:Enabled", false))   // behind nginx/IIS: trust X-Forwarded-For for rate limiting and IP hashing
    app.UseForwardedHeaders(new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto });

// --- error mapping
app.Use(async (ctx, next) =>
{
    try { await next(); }
    catch (ApiException e)
    {
        ctx.Response.StatusCode = e.Status;
        await ctx.Response.WriteAsJsonAsync(new { message = e.Message, errors = e.Errors });
    }
    catch (DbUpdateConcurrencyException)
    {
        ctx.Response.StatusCode = 409;
        await ctx.Response.WriteAsJsonAsync(new { message = "The record was changed by someone else. Reload and try again." });
    }
});

// --- security headers
app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["X-Frame-Options"] = "DENY";
    h["Referrer-Policy"] = "no-referrer";
    // Swagger UI (Development only) needs its own scripts/styles, so it is left out of the strict CSP.
    if (!ctx.Request.Path.StartsWithSegments("/swagger") && !ctx.Response.Headers.ContainsKey("Content-Security-Policy"))
        h["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'";
    await next();
});
if (app.Environment.IsProduction()) app.UseHsts();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI(c =>
    {
        c.SwaggerEndpoint("/swagger/v1/swagger.json", "Netrokona CMS API v1");
        // "Try it out" must pass the CSRF check below for /api/admin and /api/auth mutations
        c.UseRequestInterceptor("(req) => { req.headers['X-Requested-With'] = 'NetrokonaWeb'; return req; }");
    });
}

// --- CSRF defence for cookie-authenticated mutations: SameSite=Strict cookie + a custom header that a cross-site
//     form/page cannot send (CORS is not enabled).
app.Use(async (ctx, next) =>
{
    var m = ctx.Request.Method;
    var guarded = ctx.Request.Path.StartsWithSegments("/api/admin") || ctx.Request.Path.StartsWithSegments("/api/auth");
    if (guarded && !(HttpMethods.IsGet(m) || HttpMethods.IsHead(m) || HttpMethods.IsOptions(m))
        && ctx.Request.Headers["X-Requested-With"] != "NetrokonaWeb")
    {
        ctx.Response.StatusCode = 400;
        await ctx.Response.WriteAsJsonAsync(new { message = "Missing X-Requested-With header." });
        return;
    }
    await next();
});

app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapGet("/health", () => Results.Ok(new { status = "ok" }));

await Initializer.RunAsync(app.Services, app.Configuration, app.Configuration["Database:Provider"] ?? "MySql", app.Logger);
app.Run();

public partial class Program { }

/// <summary>Idempotent startup: prepare the database, create missing permissions and built-in roles, and optionally
/// grant SuperAdmin to an existing account (Bootstrap:SuperAdminEmail) while nobody holds it yet.</summary>
public static class Initializer
{
    public static async Task RunAsync(IServiceProvider sp, IConfiguration cfg, string provider, ILogger log)
    {
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NetrokonaDbContext>();

        if (provider.Equals("Sqlite", StringComparison.OrdinalIgnoreCase)) await db.Database.EnsureCreatedAsync();
        else if (cfg.GetValue("Database:MigrateOnStartup", false)) await db.Database.MigrateAsync();

        var access = scope.ServiceProvider.GetRequiredService<AccessService>();
        await access.EnsureRolesAsync(NetrokonaApp.Permissions, NetrokonaApp.Roles);

        var email = cfg["Bootstrap:SuperAdminEmail"];
        if (string.IsNullOrWhiteSpace(email)) return;
        if ((await access.ListMembersAsync()).Any(m => m.IsActive && m.Roles.Contains("SuperAdmin"))) return;
        var user = await scope.ServiceProvider.GetRequiredService<IdentityService>().FindByEmailAsync(email);
        if (user is null)
        {
            log.LogWarning("Bootstrap:SuperAdminEmail {Email} has no account yet. Create it with " +
                           "`dotnet run -- create-user --name \"…\" --email {Email} --role SuperAdmin`.", email, email);
            return;
        }
        await access.SetUserRolesAsync(user.Id, new[] { "SuperAdmin" }, null);
        log.LogInformation("Granted SuperAdmin to {Email}.", email);
    }
}
