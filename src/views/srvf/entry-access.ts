// 每次组装静态菜单时再读本次登录的权限。范围与写入仍由业务页和服务端核对。
const settings = [
  "rbac.role.read",
  "role-binding.read.record",
  "position.read.definition",
  "position-rule.read.record",
  "contribution.read.rule",
  "certificate-standard.read.record",
  "dict.read.type",
  "rbac.permission.read",
  "notification.read.record",
  "attachment-config.read.type",
  "attachment-config.read.mime",
  "attachment-config.read.size-limit",
  "attachment.view.member.other",
  "attachment.view.member.self",
  "attachment.view.certificate.other",
  "attachment.view.certificate.self",
  "attachment.view.activity",
  "storage-setting.read.singleton",
  "sms-setting.read.singleton",
  "wechat-setting.read.singleton",
  "realname-setting.read.singleton",
  "audit-log.read.entry",
  "sms-send-log.read.list"
];

const reads: Record<string, string[]> = {
  "/srvf/settings-center": settings,
  "/srvf/content-domain/contents": ["content.read.record"],
  "/srvf/notification-domain/notifications": ["notification.read.record"],
  "/srvf/base-data/organizations": ["org.read.node"],
  "/srvf/org-hr/memberships": ["membership.list.record"],
  "/srvf/org-hr/position-assignments": ["position-assignment.read.record"],
  "/srvf/org-hr/supervision-assignments": [
    "supervision-assignment.read.record"
  ],
  "/srvf/members-domain/members": [
    "member.read.record",
    "member.read.group-roster"
  ],
  "/srvf/members-domain/team-insurance": ["team-insurance-policy.read.record"],
  "/srvf/members-domain/insurance-review": ["member-insurance.read.other"],
  "/srvf/members-domain/certificates": ["certificate.read.record"],
  "/srvf/recruitment-domain/overview": [
    "recruitment-application.read.record",
    "team-join-application.read.record"
  ],
  "/srvf/recruitment-domain/cycles": ["recruitment-cycle.read.record"],
  "/srvf/recruitment-domain/team-join": ["team-join-cycle.read.record"]
};

export function entryAllowed(
  path: string,
  permissions: string[],
  roles: string[],
  global: string[]
) {
  const codes = [
    "/srvf/members-domain/members",
    "/srvf/members-domain/certificates"
  ].includes(path)
    ? permissions
    : global;
  if (
    path === "/srvf/settings-center" &&
    roles.some(role => ["SUPER_ADMIN", "ADMIN"].includes(role)) &&
    codes.includes("user.read.account")
  )
    return true;
  return reads[path]?.some(code => codes.includes(code)) ?? true;
}
