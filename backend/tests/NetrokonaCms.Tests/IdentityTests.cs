using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NetrokonaCms.Api.Data;
using NetrokonaCms.Api.Domain;
using NetrokonaCms.Api.Security;
using NetrokonaCms.Api.Services;
using static NetrokonaCms.Tests.Host;

namespace NetrokonaCms.Tests;

/// <summary>Account and role rules at service level (ported from the former shared identity project).</summary>
public class IdentityTests : IDisposable
{
    private readonly Host _h = new();
    public void Dispose() => _h.Dispose();

    private (IServiceScope Scope, IdentityService Ids, AccessService Access, NetrokonaDbContext Db) Services()
    {
        _ = _h.Anonymous();   // start the host (creates the database and seeds roles)
        var s = _h.Services.CreateScope();
        return (s, s.ServiceProvider.GetRequiredService<IdentityService>(), s.ServiceProvider.GetRequiredService<AccessService>(), s.ServiceProvider.GetRequiredService<NetrokonaDbContext>());
    }

    [Fact]
    public async Task Password_hash_is_aspnet_identity_compatible_and_weak_passwords_are_rejected()
    {
        var (s, ids, _, _) = Services();
        using var _s = s;
        var u = await ids.CreateUserAsync("A", "a@example.com", Password, emailConfirmed: true);
        Assert.NotEqual(PasswordVerificationResult.Failed, new PasswordHasher<User>().VerifyHashedPassword(u, u.PasswordHash, Password));
        foreach (var weak in new[] { "short1A", "alllowercase123", "ALLUPPERCASE123", "NoDigitsHereAtAll" })
            await Assert.ThrowsAsync<ArgumentException>(() => ids.CreateUserAsync("B", "b@example.com", weak));
    }

    [Fact]
    public async Task Repeated_wrong_passwords_lock_the_account()
    {
        var (s, ids, access, _) = Services();
        using var _s = s;
        var u = await ids.CreateUserAsync("A", "lock@example.com", Password, emailConfirmed: true);
        await access.SetUserRolesAsync(u.Id, new[] { "Editor" }, null);
        for (var i = 0; i < 5; i++) Assert.Equal(AuthFailure.InvalidCredentials, (await ids.AuthenticateAsync("lock@example.com", "Wrong-Passw0rd")).Failure);
        Assert.Equal(AuthFailure.LockedOut, (await ids.AuthenticateAsync("lock@example.com", Password)).Failure);
    }

    [Fact]
    public async Task Authentication_reports_the_reason_internally()
    {
        var (s, ids, access, _) = Services();
        using var _s = s;
        var u = await ids.CreateUserAsync("A", "a@example.com", Password, emailConfirmed: true);
        Assert.Equal(AuthFailure.NoRoles, (await ids.AuthenticateAsync("a@example.com", Password)).Failure);
        await access.SetUserRolesAsync(u.Id, new[] { "Moderator" }, null);
        var ok = await ids.AuthenticateAsync("A@EXAMPLE.COM", Password);   // email is case-insensitive
        Assert.True(ok.Succeeded);
        Assert.Contains("submissions.approve", ok.Access!.Permissions);
        await ids.SetActiveAsync(u.Id, false);
        Assert.Equal(AuthFailure.Inactive, (await ids.AuthenticateAsync("a@example.com", Password)).Failure);
    }

    [Fact]
    public async Task Role_seeding_is_idempotent_and_superadmin_gets_new_permissions()
    {
        var (s, _, access, db) = Services();
        using var _s = s;
        await access.EnsureRolesAsync(NetrokonaApp.Permissions, NetrokonaApp.Roles);
        await access.EnsureRolesAsync(NetrokonaApp.Permissions, NetrokonaApp.Roles);
        Assert.Equal(4, await db.Roles.CountAsync());
        Assert.Equal(NetrokonaApp.Permissions.Length, await db.Permissions.CountAsync());

        // a later release adds a permission: SuperAdmin receives it, other roles keep their (possibly customised) set
        await access.EnsureRolesAsync(NetrokonaApp.Permissions.Append(("news.review", "Review scraped news")).ToArray(), NetrokonaApp.Roles);
        var roles = await access.ListRolesAsync();
        Assert.Contains("news.review", roles.First(r => r.Name == "SuperAdmin").Permissions);
        Assert.DoesNotContain("news.review", roles.First(r => r.Name == "Admin").Permissions);
    }
}
