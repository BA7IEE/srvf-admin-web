const templates = new Map([
  ["verify-code", "短信验证码"],
  ["birthday-greeting", "生日祝福"],
  ["notification", "队内通知"]
]);
export function smsTemplateName(key: string) {
  return templates.get(key) ?? "其他短信";
}
export function smsProviderName(provider: string) {
  return provider === "TENCENT_SMS"
    ? "腾讯云短信"
    : provider === "DEV_STUB"
      ? "模拟发送"
      : "其他发送方式";
}
