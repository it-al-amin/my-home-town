using NetrokonaCms.Api.Services;

namespace NetrokonaCms.Api.Security;

/// <summary>The permissions and built-in roles of the Netrokona admin. Created at startup if missing
/// (see Initializer); admins can change the permissions of every role except SuperAdmin.</summary>
public static class NetrokonaApp
{
    public static class P
    {
        public const string ContentView = "content.view";
        public const string ContentCreate = "content.create";
        public const string ContentEdit = "content.edit";
        public const string ContentDelete = "content.delete";
        public const string ContentPublish = "content.publish";
        public const string SubmissionsView = "submissions.view";
        public const string SubmissionsReview = "submissions.review";
        public const string SubmissionsApprove = "submissions.approve";
        public const string MediaManage = "media.manage";
        public const string AuditView = "audit.view";
        public const string MembersManage = "members.manage";
        public const string RolesManage = "roles.manage";
    }

    public static readonly (string Key, string Description)[] Permissions =
    {
        (P.ContentView, "See all content including drafts"),
        (P.ContentCreate, "Create content"),
        (P.ContentEdit, "Edit content"),
        (P.ContentDelete, "Delete content"),
        (P.ContentPublish, "Publish, unpublish and archive content"),
        (P.SubmissionsView, "See public submissions"),
        (P.SubmissionsReview, "Move submissions through review (under review, needs correction)"),
        (P.SubmissionsApprove, "Approve or reject submissions"),
        (P.MediaManage, "Upload and manage media"),
        (P.AuditView, "View the audit log"),
        (P.MembersManage, "Create staff accounts, (de)activate them and manage their roles"),
        (P.RolesManage, "Edit the permissions of roles"),
    };

    public static readonly RoleDefinition[] Roles =
    {
        new("SuperAdmin", "Full control", new[]
        {
            P.ContentView, P.ContentCreate, P.ContentEdit, P.ContentDelete, P.ContentPublish, P.SubmissionsView,
            P.SubmissionsReview, P.SubmissionsApprove, P.MediaManage, P.AuditView, P.MembersManage, P.RolesManage,
        }),
        new("Admin", "Manage content and moderation", new[]
        {
            P.ContentView, P.ContentCreate, P.ContentEdit, P.ContentDelete, P.ContentPublish, P.SubmissionsView,
            P.SubmissionsReview, P.SubmissionsApprove, P.MediaManage, P.AuditView,
        }),
        new("Editor", "Write and edit content", new[]
        {
            P.ContentView, P.ContentCreate, P.ContentEdit, P.MediaManage, P.SubmissionsView,
        }),
        new("Moderator", "Review public submissions", new[]
        {
            P.ContentView, P.SubmissionsView, P.SubmissionsReview, P.SubmissionsApprove,
        }),
    };
}
