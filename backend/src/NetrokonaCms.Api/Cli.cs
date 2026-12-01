using Microsoft.EntityFrameworkCore;
using NetrokonaCms.Api.Data;
using NetrokonaCms.Api.Services;

/// <summary>Admin commands of the API itself, using the normal configuration (appsettings / environment):
///   dotnet run -- migrate
///   dotnet run -- create-user --name "Full Name" --email a@b.com [--phone N] [--role SuperAdmin]   (password: NETROKONA_NEW_PASSWORD or prompt)
///   dotnet run -- set-roles --email a@b.com --role Admin [--role Editor]
///   dotnet run -- users
/// Use create-user for the first SuperAdmin; after that, staff accounts are managed in the admin UI (Members).</summary>
public static class Cli
{
    private static readonly string[] Commands = { "migrate", "create-user", "set-roles", "users" };

    public static bool IsCommand(string[] args) => args.Length > 0 && Commands.Contains(args[0]);

    public static async Task<int> RunAsync(IServiceProvider sp, string[] args)
    {
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<NetrokonaDbContext>();
        var ids = scope.ServiceProvider.GetRequiredService<IdentityService>();
        var access = scope.ServiceProvider.GetRequiredService<AccessService>();

        string Opt(string name, bool required = true)
        {
            var i = Array.IndexOf(args, "--" + name);
            if (i >= 0 && i + 1 < args.Length) return args[i + 1];
            if (required) throw new ArgumentException($"Missing --{name}");
            return "";
        }
        string[] All(string name) => args.Select((a, i) => (a, i)).Where(x => x.a == "--" + name && x.i + 1 < args.Length).Select(x => args[x.i + 1]).ToArray();

        try
        {
            switch (args[0])
            {
                case "migrate":
                    await db.Database.MigrateAsync();
                    Console.WriteLine("Database is up to date.");
                    break;
                case "create-user":
                    var pw = Environment.GetEnvironmentVariable("NETROKONA_NEW_PASSWORD");
                    if (string.IsNullOrEmpty(pw)) { Console.Write("Password: "); pw = ReadSecret(); }
                    var phone = Opt("phone", false);
                    // Accounts created by an operator are trusted: the email counts as confirmed.
                    var u = await ids.CreateUserAsync(Opt("name"), Opt("email"), pw, phone.Length > 0 ? phone : null, emailConfirmed: true);
                    if (All("role") is { Length: > 0 } roles) await access.SetUserRolesAsync(u.Id, roles, null);
                    Console.WriteLine($"Created {u.Email} ({u.Id}), roles: {string.Join(", ", All("role"))}");
                    break;
                case "set-roles":
                    var user = await ids.FindByEmailAsync(Opt("email")) ?? throw new KeyNotFoundException("No account with that email.");
                    await access.SetUserRolesAsync(user.Id, All("role"), null);
                    Console.WriteLine($"{user.Email}: roles now {string.Join(", ", All("role"))}");
                    break;
                case "users":
                    foreach (var m in await access.ListMembersAsync())
                        Console.WriteLine($"{m.Email,-34} active={m.IsActive,-5} roles=[{string.Join(", ", m.Roles)}]");
                    break;
            }
            return 0;
        }
        catch (Exception e) when (e is ArgumentException or InvalidOperationException or KeyNotFoundException)
        {
            Console.Error.WriteLine("error: " + e.Message);
            return 2;
        }
    }

    private static string ReadSecret()
    {
        var sb = new System.Text.StringBuilder();
        ConsoleKeyInfo k;
        while ((k = Console.ReadKey(true)).Key != ConsoleKey.Enter)
        {
            if (k.Key == ConsoleKey.Backspace && sb.Length > 0) sb.Length--;
            else if (!char.IsControl(k.KeyChar)) sb.Append(k.KeyChar);
        }
        Console.WriteLine();
        return sb.ToString();
    }
}
