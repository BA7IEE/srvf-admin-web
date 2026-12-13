export const auditEvents = new Map([
  ["organization.create", "新建组织"],
  ["position-assignment.create", "职务任命"],
  ["supervision-assignment.create", "新增分管"],
  ["activity.publish", "活动管理操作"],
  ["activity-series.change", "活动系列变更"],
  ["registration.create", "提交活动报名"],
  ["registration.review", "活动报名管理操作"],
  ["attendance-sheet.read.other", "查看他人结算记录"],
  ["activity.time-settlement.command", "时长结算操作"],
  ["certificate.create", "新增证书"],
  ["certificate.update", "编辑证书"],
  ["certificate.delete", "删除证书"],
  ["certificate.verify", "核验证书"],
  ["certificate.reject", "驳回证书"],
  ["emergency-contact.write", "变更紧急联系人"],
  ["attachment.upload", "上传附件"],
  ["attachment.config.change", "附件配置变更"],
  ["auth.login", "密码登录"],
  ["auth.login.sms", "短信登录"],
  ["auth.login.wechat", "微信登录"],
  ["auth.logout", "退出登录"]
]);

export const auditResources = new Map([
  ["organization", "组织"],
  ["position_assignment", "任命记录"],
  ["supervision_assignment", "分管记录"],
  ["activity", "活动"],
  ["user", "用户账号"],
  ["refresh_token", "登录会话"],
  ["member", "队员"],
  ["attendance_settlement_version", "活动结算版本"],
  ["certificate", "证书"],
  ["emergency_contact", "紧急联系人"],
  ["attachment", "附件"],
  ["attachment_type_config", "附件类型配置"]
]);

export function auditSuggestions(
  options: ReadonlyMap<string, string>,
  input: string
) {
  const query = input.trim().toLowerCase();
  return Array.from(options, ([code, value]) => ({ code, value })).filter(
    ({ code, value }) => value.includes(query) || code.includes(query)
  );
}

export function auditFilterCode(
  options: ReadonlyMap<string, string>,
  input: string
) {
  const value = input.trim();
  for (const [code, label] of options) {
    if (label === value) return code;
  }
  return value || undefined;
}

export function eventLabel(code: string) {
  return auditEvents.get(code) ?? "未识别事件";
}

export function auditResourceLabel(code: string) {
  return auditResources.get(code) ?? code;
}

const auditActorRoles = new Map([
  ["SUPER_ADMIN", "超级管理员"],
  ["ADMIN", "管理员"],
  ["USER", "普通用户"]
]);

export function auditActorLabel(role: string | null) {
  return role ? (auditActorRoles.get(role) ?? "未识别角色") : "—";
}

const siteTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai",
  dateStyle: "short",
  timeStyle: "medium"
});

export function formatAuditTime(timestamp: string) {
  return siteTime.format(new Date(timestamp));
}
