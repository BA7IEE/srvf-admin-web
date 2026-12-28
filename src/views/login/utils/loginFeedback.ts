export const phonePattern = /^1[3-9]\d{9}$/;
export const codePattern = /^\d{6}$/;

type LoginStage = "password" | "sms" | "send" | "wecom";

const fallback = {
  password: "登录失败，请稍后再试",
  sms: "短信登录失败，请稍后再试",
  send: "验证码请求未确认，请稍后重试",
  wecom: "企业微信登录未完成，请重新发起或使用其他方式登录"
};

const messages: Record<number, string> = {
  10004: "账号或密码错误，请核对后重试",
  24010: "验证码有误或已过期，请重新获取",
  24030: "短信服务暂不可用，请使用其他方式登录",
  24031: "短信发送失败，请稍后重试",
  24120: "验证码请求过于频繁，请稍后再试",
  24121: "今日验证码请求已达上限，请使用其他方式登录",
  36010: "企业微信授权已失效，请重新发起登录",
  36030: "企业微信登录暂未启用，请使用其他方式登录",
  36031: "企业微信服务暂不可用，请稍后重试",
  42900: "请求过于频繁，请稍后再试"
};

// 只对已知的业务码展示本地文案，不渲染回调或服务响应原文。
export function loginFeedback(stage: LoginStage, reason: unknown): string {
  const response = (
    reason as { response?: { status?: number; data?: { code?: number } } }
  )?.response;
  const code = response?.data?.code;
  if (typeof code === "number" && messages[code]) return messages[code];
  if (response?.status === 429) return messages[42900];
  if (response?.status === 503) return "服务暂时不可用，请稍后再试";
  return fallback[stage];
}
