-- One-time import: staff accounts from the former `shared_identity` database into `netrokona_cms`.
--
-- Only needed if you already ran the old two-database setup. Run it ONCE, after the new schema exists and the
-- roles are seeded, i.e. after:   dotnet run --project src/NetrokonaCms.Api -- migrate
-- Both databases must be on the same MySQL server. Rename the schemas below if yours differ.
-- Safe to re-run: rows that already exist are skipped (INSERT IGNORE); nothing in shared_identity is changed.
--
-- What is copied (only for the application key 'netrokona'):
--   * every user who was a member of netrokona, with the SAME Id and password hash, so existing
--     CreatedBy / UpdatedBy / ReviewedBy / AuditLogs.UserId references and passwords keep working;
--     a deactivated membership becomes a deactivated account;
--   * custom (non-system) roles, then every role's permissions (except SuperAdmin, which always has all);
--   * user -> role assignments.

START TRANSACTION;

-- 1. Accounts
INSERT IGNORE INTO netrokona_cms.Users
    (Id, FullName, Email, NormalizedEmail, PhoneNumber, PasswordHash, ProfileImageUrl, IsActive, EmailConfirmed,
     PhoneNumberConfirmed, AccessFailedCount, LockoutEndUtc, SecurityStamp, CreatedAtUtc, UpdatedAtUtc, LastLoginAtUtc)
SELECT u.Id, u.FullName, u.Email, u.NormalizedEmail, u.PhoneNumber, u.PasswordHash, u.ProfileImageUrl,
       (u.IsActive AND m.IsActive), u.EmailConfirmed, u.PhoneNumberConfirmed, u.AccessFailedCount, u.LockoutEndUtc,
       u.SecurityStamp, u.CreatedAtUtc, u.UpdatedAtUtc, u.LastLoginAtUtc
FROM shared_identity.Users u
JOIN shared_identity.UserApplications m ON m.UserId = u.Id
JOIN shared_identity.Applications a ON a.Id = m.ApplicationId AND a.`Key` = 'netrokona';

-- 2. Custom roles (the built-in ones are created by the API at startup)
INSERT IGNORE INTO netrokona_cms.Roles (Id, Name, Description, IsSystem)
SELECT r.Id, r.Name, r.Description, r.IsSystem
FROM shared_identity.Roles r
JOIN shared_identity.Applications a ON a.Id = r.ApplicationId AND a.`Key` = 'netrokona'
WHERE r.Name NOT IN (SELECT Name FROM netrokona_cms.Roles);

-- 3. Role permissions as they were customised (matched by role name and permission key)
DELETE rp FROM netrokona_cms.RolePermissions rp
JOIN netrokona_cms.Roles nr ON nr.Id = rp.RoleId
WHERE nr.Name <> 'SuperAdmin'
  AND nr.Name IN (SELECT r.Name FROM shared_identity.Roles r
                  JOIN shared_identity.Applications a ON a.Id = r.ApplicationId AND a.`Key` = 'netrokona');

INSERT IGNORE INTO netrokona_cms.RolePermissions (RoleId, PermissionId)
SELECT nr.Id, np.Id
FROM shared_identity.RolePermissions rp
JOIN shared_identity.Roles r ON r.Id = rp.RoleId
JOIN shared_identity.Permissions p ON p.Id = rp.PermissionId
JOIN shared_identity.Applications a ON a.Id = r.ApplicationId AND a.`Key` = 'netrokona'
JOIN netrokona_cms.Roles nr ON nr.Name = r.Name
JOIN netrokona_cms.Permissions np ON np.`Key` = p.`Key`
WHERE r.Name <> 'SuperAdmin';

-- 4. Role assignments
INSERT IGNORE INTO netrokona_cms.UserRoles (UserId, RoleId, AssignedByUserId, AssignedAtUtc)
SELECT ur.UserId, nr.Id, ur.AssignedByUserId, ur.AssignedAtUtc
FROM shared_identity.UserRoles ur
JOIN shared_identity.Roles r ON r.Id = ur.RoleId
JOIN shared_identity.Applications a ON a.Id = r.ApplicationId AND a.`Key` = 'netrokona'
JOIN netrokona_cms.Roles nr ON nr.Name = r.Name
JOIN netrokona_cms.Users nu ON nu.Id = ur.UserId;

COMMIT;

-- Check, then (when satisfied) the old database can be dropped:  DROP DATABASE shared_identity;
SELECT u.Email, u.IsActive, GROUP_CONCAT(r.Name ORDER BY r.Name) AS Roles
FROM netrokona_cms.Users u
LEFT JOIN netrokona_cms.UserRoles ur ON ur.UserId = u.Id
LEFT JOIN netrokona_cms.Roles r ON r.Id = ur.RoleId
GROUP BY u.Id, u.Email, u.IsActive
ORDER BY u.Email;
