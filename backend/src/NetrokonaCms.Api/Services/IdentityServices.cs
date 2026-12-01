using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using NetrokonaCms.Api.Data;
using NetrokonaCms.Api.Domain;

namespace NetrokonaCms.Api.Services;

/// <summary>What a signed-in staff member may do: their roles and the union of those roles' permissions.</summary>
public record UserAccess(Guid UserId, string FullName, string Email, string SecurityStamp,
    IReadOnlyList<string> Roles, IReadOnlySet<string> Permissions);

public enum AuthFailure { None, InvalidCredentials, LockedOut, Inactive, EmailNotConfirmed, NoRoles }

public record AuthResult(AuthFailure Failure, UserAccess? Access)
{
    public bool Succeeded => Failure == AuthFailure.None;
}

public class IdentityOptions
{
    public int MaxFailedAttempts { get; set; } = 5;
    public TimeSpan LockoutDuration { get; set; } = TimeSpan.FromMinutes(15);
    public bool RequireConfirmedEmail { get; set; } = true;
    public int MinPasswordLength { get; set; } = 10;
}

public record RoleDefinition(string Name, string Description, string[] Permissions);

public record MemberView(Guid UserId, string FullName, string Email, bool IsActive, string[] Roles, DateTime? LastLoginAtUtc);

/// <summary>Staff accounts: creation, password rules, credential verification, lockout. The only code that touches PasswordHash.</summary>
public class IdentityService
{
    private readonly NetrokonaDbContext _db;
    private readonly IdentityOptions _opt;
    private readonly AccessService _access;
    private readonly PasswordHasher<User> _hasher = new();

    public IdentityService(NetrokonaDbContext db, IdentityOptions opt, AccessService access) { _db = db; _opt = opt; _access = access; }

    public static string Normalize(string email) => email.Trim().ToUpperInvariant();

    public async Task<User> CreateUserAsync(string fullName, string email, string password, string? phone = null,
        bool emailConfirmed = false, CancellationToken ct = default)
    {
        if (!new EmailAddressAttribute().IsValid(email)) throw new ArgumentException("Invalid email address.");
        if (string.IsNullOrWhiteSpace(fullName)) throw new ArgumentException("Full name is required.");
        ValidatePassword(password);
        var norm = Normalize(email);
        if (await _db.Users.AnyAsync(u => u.NormalizedEmail == norm, ct))
            throw new InvalidOperationException("An account with this email already exists.");
        var user = new User { FullName = fullName.Trim(), Email = email.Trim(), NormalizedEmail = norm, PhoneNumber = phone, EmailConfirmed = emailConfirmed };
        user.PasswordHash = _hasher.HashPassword(user, password);
        _db.Users.Add(user);
        await _db.SaveChangesAsync(ct);
        return user;
    }

    public void ValidatePassword(string password)
    {
        if (password.Length < _opt.MinPasswordLength || !password.Any(char.IsUpper) || !password.Any(char.IsLower) || !password.Any(char.IsDigit))
            throw new ArgumentException($"Password needs at least {_opt.MinPasswordLength} characters with upper-case, lower-case and a digit.");
    }

    public Task<User?> FindByEmailAsync(string email, CancellationToken ct = default) =>
        _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.NormalizedEmail == Normalize(email), ct);

    public Task<User?> FindByIdAsync(Guid id, CancellationToken ct = default) =>
        _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == id, ct);

    /// <summary>Names/emails for audit and review screens.</summary>
    public async Task<Dictionary<Guid, (string Name, string Email)>> GetDisplayAsync(IEnumerable<Guid> ids, CancellationToken ct = default)
    {
        var set = ids.Distinct().ToList();
        return await _db.Users.AsNoTracking().Where(u => set.Contains(u.Id))
            .ToDictionaryAsync(u => u.Id, u => (u.FullName, u.Email), ct);
    }

    public async Task ChangePasswordAsync(Guid userId, string newPassword, CancellationToken ct = default)
    {
        ValidatePassword(newPassword);
        var u = await _db.Users.FirstOrDefaultAsync(x => x.Id == userId, ct) ?? throw new KeyNotFoundException("No such user.");
        u.PasswordHash = _hasher.HashPassword(u, newPassword);
        u.SecurityStamp = Guid.NewGuid().ToString("N");   // ends existing sessions
        u.AccessFailedCount = 0;
        u.LockoutEndUtc = null;
        u.UpdatedAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
    }

    /// <summary>Activates or deactivates an account. Deactivating ends its sessions; the last active SuperAdmin cannot be deactivated.</summary>
    public async Task SetActiveAsync(Guid userId, bool active, CancellationToken ct = default)
    {
        var u = await _db.Users.FirstOrDefaultAsync(x => x.Id == userId, ct) ?? throw new KeyNotFoundException("No such user.");
        if (!active) await _access.GuardLastSuperAdminAsync(userId, null, ct);
        if (u.IsActive == active) return;
        u.IsActive = active;
        u.SecurityStamp = Guid.NewGuid().ToString("N");
        u.UpdatedAtUtc = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
    }

    /// <summary>Verifies credentials. A staff member needs an active, confirmed account and at least one role.</summary>
    public async Task<AuthResult> AuthenticateAsync(string email, string password, CancellationToken ct = default)
    {
        var norm = Normalize(email);
        var user = await _db.Users.FirstOrDefaultAsync(u => u.NormalizedEmail == norm, ct);
        if (user is null)
        {
            // equalise timing so unknown emails are not distinguishable from wrong passwords
            _hasher.VerifyHashedPassword(new User(), DummyHash, password);
            return new AuthResult(AuthFailure.InvalidCredentials, null);
        }
        if (user.LockoutEndUtc is { } end && end > DateTime.UtcNow) return new AuthResult(AuthFailure.LockedOut, null);

        var ok = _hasher.VerifyHashedPassword(user, user.PasswordHash, password);
        if (ok == PasswordVerificationResult.Failed)
        {
            user.AccessFailedCount++;
            if (user.AccessFailedCount >= _opt.MaxFailedAttempts)
            {
                user.LockoutEndUtc = DateTime.UtcNow + _opt.LockoutDuration;
                user.AccessFailedCount = 0;
            }
            await _db.SaveChangesAsync(ct);
            return new AuthResult(AuthFailure.InvalidCredentials, null);
        }
        if (!user.IsActive) return new AuthResult(AuthFailure.Inactive, null);
        if (_opt.RequireConfirmedEmail && !user.EmailConfirmed) return new AuthResult(AuthFailure.EmailNotConfirmed, null);

        var acc = await _access.GetAccessAsync(user.Id, ct);
        if (acc is null || acc.Roles.Count == 0) return new AuthResult(AuthFailure.NoRoles, null);

        user.AccessFailedCount = 0;
        user.LockoutEndUtc = null;
        user.LastLoginAtUtc = DateTime.UtcNow;
        if (ok == PasswordVerificationResult.SuccessRehashNeeded) user.PasswordHash = _hasher.HashPassword(user, password);
        await _db.SaveChangesAsync(ct);
        return new AuthResult(AuthFailure.None, acc);
    }

    private static readonly string DummyHash = new PasswordHasher<User>().HashPassword(new User(), "Dummy-Password-1");
}

/// <summary>Roles and permissions of staff accounts.</summary>
public class AccessService
{
    private readonly NetrokonaDbContext _db;
    public AccessService(NetrokonaDbContext db) => _db = db;

    /// <summary>Idempotent: creates missing permissions and system roles (with their default permissions). Never removes or
    /// overrides role->permission links an admin has customised. SuperAdmin always receives every permission.</summary>
    public async Task EnsureRolesAsync((string Key, string Description)[] permissions, RoleDefinition[] roles, CancellationToken ct = default)
    {
        var perms = await _db.Permissions.ToListAsync(ct);
        foreach (var (key, desc) in permissions)
            if (perms.All(p => p.Key != key)) { var p = new Permission { Key = key, Description = desc }; _db.Permissions.Add(p); perms.Add(p); }
        await _db.SaveChangesAsync(ct);

        var existing = await _db.Roles.Include(r => r.RolePermissions).ToListAsync(ct);
        foreach (var rd in roles.Where(rd => existing.All(r => r.Name != rd.Name)))
        {
            var role = new Role { Name = rd.Name, Description = rd.Description, IsSystem = true };
            _db.Roles.Add(role);
            foreach (var pk in rd.Permissions) role.RolePermissions.Add(new RolePermission { Role = role, PermissionId = perms.First(p => p.Key == pk).Id });
        }
        await _db.SaveChangesAsync(ct);

        var sa = await _db.Roles.FirstOrDefaultAsync(r => r.Name == "SuperAdmin", ct);
        if (sa != null)
        {
            var have = (await _db.RolePermissions.Where(rp => rp.RoleId == sa.Id).Select(rp => rp.PermissionId).ToListAsync(ct)).ToHashSet();
            foreach (var p in perms.Where(p => !have.Contains(p.Id))) _db.RolePermissions.Add(new RolePermission { RoleId = sa.Id, PermissionId = p.Id });
            await _db.SaveChangesAsync(ct);
        }
    }

    /// <summary>Roles and permissions of an ACTIVE user, or null.</summary>
    public async Task<UserAccess?> GetAccessAsync(Guid userId, CancellationToken ct = default)
    {
        var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(u => u.Id == userId && u.IsActive, ct);
        if (user is null) return null;
        var roles = await _db.UserRoles.AsNoTracking().Where(ur => ur.UserId == userId).Select(ur => ur.Role!.Name).ToListAsync(ct);
        var perms = await _db.UserRoles.AsNoTracking().Where(ur => ur.UserId == userId)
            .SelectMany(ur => ur.Role!.RolePermissions.Select(rp => rp.Permission!.Key)).Distinct().ToListAsync(ct);
        return new UserAccess(user.Id, user.FullName, user.Email, user.SecurityStamp, roles, perms.ToHashSet());
    }

    /// <summary>Replaces the user's roles.</summary>
    public async Task SetUserRolesAsync(Guid userId, IEnumerable<string> roleNames, Guid? assignedBy, CancellationToken ct = default)
    {
        if (!await _db.Users.AnyAsync(u => u.Id == userId, ct)) throw new KeyNotFoundException("No such user.");
        var names = roleNames.Distinct().ToList();
        var roles = await _db.Roles.Where(r => names.Contains(r.Name)).ToListAsync(ct);
        var unknown = names.Except(roles.Select(r => r.Name)).ToList();
        if (unknown.Count > 0) throw new ArgumentException("Unknown role(s): " + string.Join(", ", unknown));
        await GuardLastSuperAdminAsync(userId, names, ct);

        var current = await _db.UserRoles.Where(ur => ur.UserId == userId).ToListAsync(ct);
        _db.UserRoles.RemoveRange(current.Where(c => roles.All(r => r.Id != c.RoleId)));
        foreach (var r in roles.Where(r => current.All(c => c.RoleId != r.Id)))
            _db.UserRoles.Add(new UserRole { UserId = userId, RoleId = r.Id, AssignedByUserId = assignedBy });
        await _db.SaveChangesAsync(ct);
    }

    /// <summary>Prevents locking everyone out: the last active SuperAdmin cannot lose the role or be deactivated.</summary>
    public async Task GuardLastSuperAdminAsync(Guid userId, IEnumerable<string>? newRoles, CancellationToken ct = default)
    {
        if (newRoles != null && newRoles.Contains("SuperAdmin")) return;
        var holders = await _db.UserRoles.Where(ur => ur.Role!.Name == "SuperAdmin" && ur.User!.IsActive).Select(ur => ur.UserId).ToListAsync(ct);
        if (holders.Contains(userId) && holders.Count == 1)
            throw new InvalidOperationException("The last SuperAdmin cannot be removed, demoted or deactivated.");
    }

    public async Task<List<MemberView>> ListMembersAsync(CancellationToken ct = default)
    {
        var users = await _db.Users.AsNoTracking()
            .Select(u => new { u.Id, u.FullName, u.Email, u.IsActive, u.LastLoginAtUtc }).ToListAsync(ct);
        var roles = await _db.UserRoles.AsNoTracking().Select(ur => new { ur.UserId, ur.Role!.Name }).ToListAsync(ct);
        return users.Select(u => new MemberView(u.Id, u.FullName, u.Email, u.IsActive,
                roles.Where(r => r.UserId == u.Id).Select(r => r.Name).OrderBy(x => x).ToArray(), u.LastLoginAtUtc))
            .OrderByDescending(m => m.IsActive).ThenBy(m => m.Email).ToList();
    }

    public async Task<List<(string Name, string[] Permissions, bool IsSystem)>> ListRolesAsync(CancellationToken ct = default)
    {
        var rows = await _db.Roles.AsNoTracking()
            .Select(r => new { r.Name, r.IsSystem, Perms = r.RolePermissions.Select(rp => rp.Permission!.Key).ToList() }).ToListAsync(ct);
        return rows.OrderBy(r => r.Name).Select(r => (r.Name, r.Perms.OrderBy(p => p).ToArray(), r.IsSystem)).ToList();
    }

    public Task<List<string>> ListPermissionsAsync(CancellationToken ct = default) =>
        _db.Permissions.AsNoTracking().Select(p => p.Key).OrderBy(k => k).ToListAsync(ct);

    /// <summary>Replaces a role's permission set (SuperAdmin is fixed).</summary>
    public async Task SetRolePermissionsAsync(string roleName, IEnumerable<string> permissionKeys, CancellationToken ct = default)
    {
        var role = await _db.Roles.Include(r => r.RolePermissions).FirstOrDefaultAsync(r => r.Name == roleName, ct)
                   ?? throw new KeyNotFoundException("Unknown role.");
        if (role.Name == "SuperAdmin") throw new InvalidOperationException("SuperAdmin always holds every permission and cannot be edited.");
        var keys = permissionKeys.Distinct().ToList();
        var perms = await _db.Permissions.Where(p => keys.Contains(p.Key)).ToListAsync(ct);
        var unknown = keys.Except(perms.Select(p => p.Key)).ToList();
        if (unknown.Count > 0) throw new ArgumentException("Unknown permission(s): " + string.Join(", ", unknown));
        _db.RolePermissions.RemoveRange(role.RolePermissions);
        foreach (var p in perms) _db.RolePermissions.Add(new RolePermission { RoleId = role.Id, PermissionId = p.Id });
        await _db.SaveChangesAsync(ct);
    }
}
