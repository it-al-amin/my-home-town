# Netrokona CMS API (ASP.NET Core 8 + EF Core + MySQL)

Hybrid CMS for the React site: admins manage content; the public contributes information, corrections and
photos; **nothing a visitor sends is ever published without an administrator's approval.**

**One backend, one database.** Content, submissions, comments, the audit log **and** staff accounts (users, roles,
permissions) all live in `netrokona_cms`. Visitors never have accounts: they contribute anonymously and follow their
submission with a tracking code. (Earlier versions kept accounts in a separate `shared_identity` database; see
[Migrating from the two-database setup](#migrating-from-the-two-database-setup).)

## Database (`netrokona_cms`)

| Table | Contents |
|---|---|
| `Content` | One table for Place, Institution, HealthFacility, GovernmentOffice, EmergencyService, News, Event, Info. Bilingual fields, upazila, coordinates, `PublishState` (Draft/Published/Archived), `IsActive`, `Version` (optimistic concurrency), `CreatedBy`/`UpdatedBy` (user ids) |
| `Media` | Image metadata (stored name, sha256, size, alt, credit, status Pending/Approved/Rejected, cover flag) - files live on disk outside the web root |
| `Submissions` | Public submissions (new content or correction), tracking code, hashed edit token, JSON payload, status, duplicate score/match, `ReviewedBy`, `Version` |
| `ReviewEvents` | Full review history: from/to status, reviewer id, internal remark, public note, time |
| `AuditLogs` | Who did what: user id, action, entity, details (diffs for corrections), hashed IP |
| `Comments` | Moderated visitor comments per page |
| `Users` | Staff accounts: name, email (unique, case-insensitive), ASP.NET Identity v3 password hash, active flag, email confirmed, failed-login count / lockout, security stamp, last sign-in |
| `Roles` / `Permissions` / `RolePermissions` / `UserRoles` | Role-based access: built-in roles and permissions are created at startup; role permissions are editable (except SuperAdmin, which always has all) |

## Moderation workflow

`Pending -> UnderReview -> Approved | Rejected | NeedsCorrection`; `NeedsCorrection -> Pending` (contributor resubmits with the secret edit token) or `Rejected`; `Rejected -> UnderReview`; `Approved` is final.
- Rejecting or asking for corrections requires a note shown to the contributor on the tracking page.
- Approving a *new* submission creates a **Draft** unless the reviewer (who also needs `content.publish`) ticks "publish". Approving a *correction* applies only the supplied fields to the live item and records the before/after diff.
- Concurrent edits are rejected (HTTP 409) via version checks on submissions and content.
- Duplicate detection (bigram similarity on normalised English/Bengali titles, plus <100 m coordinate proximity) flags likely duplicates of existing content and of other open submissions for the reviewer; identical re-sends from the same client within 24 h are blocked.

## API surface

Public (`/api/public/*`, `/media/{id}`) - only **Published and active** content; images only when **Approved** and the content is public; submitter contact details are never returned.
`GET meta` · `GET content?type&upazila&q&page` · `GET content/{slug}` · `POST submissions` (multipart: `payload` JSON + up to 5 `images`) · `GET submissions/{code}` · `PUT submissions/{code}` (resubmit with `editToken`).

Admin (`/api/admin/*`, `/api/auth/*`) - signed-in staff accounts (active, email confirmed, **at least one role**), then per-action permissions:
`content.view|create|edit|delete|publish`, `submissions.view|review|approve`, `media.manage`, `audit.view`, `members.manage`, `roles.manage`.
System roles (editable by SuperAdmin): **SuperAdmin** (all), **Admin**, **Editor**, **Moderator**.
Staff accounts (`/api/admin/members`, permission `members.manage`): `GET` list · `POST` create `{fullName, email, password, phone?, roles[]}` · `PUT {id}/roles` · `DELETE {id}` deactivate (sessions end at once; nothing is deleted) · `POST {id}/activate` · `POST {id}/password` reset password (ends sessions) · `GET roles` · `PUT roles/{role}/permissions` (`roles.manage`). The last active SuperAdmin cannot be demoted or deactivated.

## Security

- Auth: HttpOnly, SameSite=Strict, Secure (production) cookie holding only user id + security stamp; roles/permissions reloaded from the database (20 s cache) so revocation is near-immediate. Passwords: PBKDF2 (ASP.NET Identity v3), min. 10 chars with upper, lower and digit.
- CSRF: cookie-authenticated mutations require `X-Requested-With: NetrokonaWeb` (a cross-site page cannot send it; CORS is off).
- Rate limits per client IP (configurable): login 5/min, submissions 10/h, tracking 20/min, public reads 240/min. Account lockout for 15 min after 5 failures. Login failures are indistinguishable.
- Uploads: extension allow-list, 5 MB, magic-byte check, pixel-count cap, minimum size; **every image is decoded and re-encoded** (drops EXIF/GPS and any appended payload), stored under a random name outside `wwwroot`, served only through the API as `image/jpeg` with `nosniff` and a sandbox CSP; rejected submissions' files are deleted.
- Input: lengths, enums, URL schemes (http/https only), coordinate bounds, upazila allow-list, HTML/script markers rejected (all text is plain text and rendered as text).
- Audit: every create/update/publish/delete/review/membership/permission change and login success/failure; raw IPs are never stored (HMAC with `Security:IpHashKey`).
- Headers: `nosniff`, `X-Frame-Options: DENY`, `no-referrer`, API CSP, HSTS in production.

## Configuration (no secrets in the repo)

`ConnectionStrings:Netrokona` (MySQL), `Database:Provider` (`MySql` default | `Sqlite`), `Database:MigrateOnStartup`,
`Security:IpHashKey`, `Auth:RequireConfirmedEmail`, `Bootstrap:SuperAdminEmail`, `Proxy:Enabled` (set behind nginx/IIS), `Uploads:*`, `RateLimiting:*`.
Use environment variables / user-secrets, e.g. `ConnectionStrings__Netrokona`. Local development uses the MySQL connection string in `appsettings.json`; keep real passwords in user-secrets.

## Run it

```bash
cd backend/src/NetrokonaCms.Api
# 1. schema (MySQL) + built-in roles:  dotnet run -- migrate          (or set Database:MigrateOnStartup=true)
# 2. first SuperAdmin:                 dotnet run -- create-user --name "Your Name" --email you@example.com --role SuperAdmin
#    (password from NETROKONA_NEW_PASSWORD or typed at the prompt; later accounts are created in /admin -> Members)
#    other commands:                   dotnet run -- set-roles --email a@b.com --role Editor   |   dotnet run -- users
# 3. API
ASPNETCORE_URLS=http://localhost:5080 dotnet run
# 4. frontend, in a second terminal (proxies /api and /media to the API; API_PROXY overrides the target)
cd ../../../frontend && npm install && npm run dev
```
Production: serve the built React app and the API from the **same origin** (reverse proxy `/api` and `/media`) so the strict cookie works; Vercel-only static hosting cannot host this API.
Pages: `/login`, `/admin` (dashboard, content, submissions, members & roles, audit, `/admin/legacy` = the previous browser-only tools, now behind login), `/contribute`, `/track[/CODE]`.

## Tests

`dotnet test backend/NetrokonaCms.slnx` -> 27 tests (integration tests over real HTTP with WebApplicationFactory and a temporary SQLite database, plus account/role service tests): auth/authorization/CSRF, lockout and non-enumeration, accounts without roles cannot sign in, immediate revocation on deactivation and password reset, rate limits, submission -> pending -> approve -> publish, image privacy before publication, needs-correction/resubmit, rejection rules, stale versions, duplicates, corrections with audit diff, upload attacks, markup rejection, content CRUD/permissions/concurrency, staff account management (create, duplicates, weak passwords, roles, last-SuperAdmin guard, password reset), role seeding, and "accounts live in the one database".

## Known limitations

- **MySQL was not exercised here** (no MySQL server in the build environment). The MySQL provider (Pomelo 8.0.2) and the migrations (`NetrokonaCms.Api/Data/Migrations`) are generated and compile, but all tests ran on SQLite. Run `dotnet ef database update` against a real MySQL 8 and re-run the suite with `Database:Provider=MySql` before go-live.
- Email delivery (notifying contributors, account confirmation) is not implemented; contributors use the tracking page.
- Public text search uses simple `LIKE`; use MySQL FULLTEXT if content grows large.
- Rate-limit counters and the access cache are in-process; use a distributed store if you run several instances.
- Uploaded files are on local disk; mount shared storage or add an object-storage implementation for multiple instances.

## Migrating from the two-database setup

If you already ran the earlier version (separate `shared_identity` database):

1. Deploy this version and run `dotnet run -- migrate`. The `AddStaffAccounts` migration only **adds** the five account
   tables; existing content, submissions, comments and audit rows are untouched.
2. Run [`scripts/import-shared-identity.sql`](scripts/import-shared-identity.sql) once on the MySQL server. It copies the
   Netrokona members with the **same ids and password hashes**, their roles and customised role permissions, so existing
   `CreatedBy` / `ReviewedBy` / audit references and everyone's passwords keep working.
3. Remove `ConnectionStrings:SharedIdentity` and `Auth:Sso:*` from your configuration. When you are satisfied, the old
   database can be dropped (`DROP DATABASE shared_identity;`).
