using System.Net;
using System.Net.Http.Json;
using Microsoft.Data.Sqlite;
using static NetrokonaCms.Tests.Host;

namespace NetrokonaCms.Tests;

public class AuthTests : IDisposable
{
    private readonly Host _h = new();
    public void Dispose() => _h.Dispose();

    [Fact]
    public async Task Member_can_login_and_me_lists_their_roles_permissions_only()
    {
        await _h.CreateMember("ed@example.com", "Editor");
        var c = await _h.LoginAs("ed@example.com");
        var me = await Json(await c.GetAsync("/api/auth/me"));
        Assert.Contains("content.edit", me.GetProperty("permissions").EnumerateArray().Select(x => x.GetString()));
        Assert.DoesNotContain("members.manage", me.GetProperty("permissions").EnumerateArray().Select(x => x.GetString()));
        Assert.Equal("Editor", me.GetProperty("roles")[0].GetString());
    }

    [Fact]
    public async Task Unauthenticated_and_underprivileged_requests_are_blocked()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await _h.Anonymous().GetAsync("/api/admin/content")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _h.Anonymous().GetAsync("/api/admin/submissions")).StatusCode);
        await _h.CreateMember("ed@example.com", "Editor");
        var ed = await _h.LoginAs("ed@example.com");
        Assert.Equal(HttpStatusCode.Forbidden, (await ed.GetAsync("/api/admin/audit")).StatusCode);       // Editor has no audit.view
        Assert.Equal(HttpStatusCode.Forbidden, (await ed.GetAsync("/api/admin/members")).StatusCode);
    }

    [Fact]
    public async Task Failures_are_indistinguishable_and_account_without_roles_cannot_enter()
    {
        await _h.CreateUser("noroles@example.com");                      // valid account, but no role
        await _h.CreateMember("ed@example.com", "Editor");
        var c = _h.Anonymous();
        var a = await c.PostAsJsonAsync("/api/auth/login", new { email = "noroles@example.com", password = Password });
        var b = await c.PostAsJsonAsync("/api/auth/login", new { email = "ed@example.com", password = "wrong" });
        var d = await c.PostAsJsonAsync("/api/auth/login", new { email = "nobody@example.com", password = Password });
        Assert.All(new[] { a, b, d }, r => Assert.Equal(HttpStatusCode.Unauthorized, r.StatusCode));
        Assert.Equal(await a.Content.ReadAsStringAsync(), await b.Content.ReadAsStringAsync());
        Assert.Equal(await b.Content.ReadAsStringAsync(), await d.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Unconfirmed_email_cannot_login()
    {
        var u = await _h.CreateUser("new@example.com", confirmed: false);
        await _h.SetRoles(u.Id, "Editor");
        var r = await _h.Anonymous().PostAsJsonAsync("/api/auth/login", new { email = "new@example.com", password = Password });
        Assert.Equal(HttpStatusCode.Unauthorized, r.StatusCode);
    }

    [Fact]
    public async Task Mutations_without_the_csrf_header_are_rejected()
    {
        await _h.CreateMember("ed@example.com", "Editor");
        var c = await _h.LoginAs("ed@example.com");
        c.DefaultRequestHeaders.Remove("X-Requested-With");
        var r = await c.PostAsJsonAsync("/api/admin/content", new { fields = new { type = "Place", titleEn = "X place" } });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }

    [Fact]
    public async Task Accounts_live_in_the_one_application_database()
    {
        _ = _h.Anonymous();   // force startup (creates the database)
        await using var conn = new SqliteConnection("Data Source=" + _h.NetrokonaDb + ";Mode=ReadOnly");
        await conn.OpenAsync();
        var cmd = conn.CreateCommand();
        cmd.CommandText = "select name from sqlite_master where type='table'";
        var tables = new List<string>();
        await using (var rd = await cmd.ExecuteReaderAsync()) while (await rd.ReadAsync()) tables.Add(rd.GetString(0));
        Assert.Contains("Users", tables);
        Assert.Contains("Roles", tables);
        Assert.Contains("Submissions", tables);
        Assert.DoesNotContain("Applications", tables);       // no multi-application layer any more
        Assert.DoesNotContain("UserApplications", tables);
    }

    [Fact]
    public async Task Deactivating_an_account_ends_its_session_immediately_but_keeps_the_account()
    {
        await _h.CreateMember("boss@example.com", "SuperAdmin");
        var ed = await _h.CreateMember("ed@example.com", "Editor");
        var edClient = await _h.LoginAs("ed@example.com");
        Assert.Equal(HttpStatusCode.OK, (await edClient.GetAsync("/api/admin/content")).StatusCode);
        var boss = await _h.LoginAs("boss@example.com");
        Assert.Equal(HttpStatusCode.NoContent, (await boss.DeleteAsync($"/api/admin/members/{ed.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await edClient.GetAsync("/api/admin/content")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _h.Anonymous().PostAsJsonAsync("/api/auth/login", new { email = "ed@example.com", password = Password })).StatusCode);
        Assert.Equal(2, await _h.CountUsers());   // nothing was deleted

        Assert.Equal(HttpStatusCode.NoContent, (await boss.PostAsync($"/api/admin/members/{ed.Id}/activate", null)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await (await _h.LoginAs("ed@example.com")).GetAsync("/api/admin/content")).StatusCode);
    }
}

public class RateLimitTests
{
    [Fact]
    public async Task Login_is_rate_limited_per_client()
    {
        using var h = new Host(new() { ["RateLimiting:LoginPerMinute"] = "3" });
        var c = h.Anonymous();
        var codes = new List<HttpStatusCode>();
        for (var i = 0; i < 5; i++) codes.Add((await c.PostAsJsonAsync("/api/auth/login", new { email = "a@example.com", password = "x" })).StatusCode);
        Assert.Equal(3, codes.Count(x => x == HttpStatusCode.Unauthorized));
        Assert.Equal(2, codes.Count(x => x == HttpStatusCode.TooManyRequests));
    }

    [Fact]
    public async Task Submissions_are_rate_limited()
    {
        using var h = new Host(new() { ["RateLimiting:SubmitPerHour"] = "2" });
        var c = h.Anonymous();
        var codes = new List<HttpStatusCode>();
        for (var i = 0; i < 4; i++) codes.Add((await c.PostAsync("/api/public/submissions", SubmissionForm(NewPlace("Unique place number " + i)))).StatusCode);
        Assert.Equal(2, codes.Count(x => x == HttpStatusCode.Created));
        Assert.Equal(2, codes.Count(x => x == HttpStatusCode.TooManyRequests));
    }
}
