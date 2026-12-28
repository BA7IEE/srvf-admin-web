// 比 Vue Router 先执行。只在内存交接一次，路由、存储和业务回跳均不接触授权参数。
const marker = "#/login#wecom?";
const pendingKey = "srvf-admin-wecom-started";

type WecomReturn =
  | { kind: "exchange"; code: string; state: string }
  | { kind: "cancelled" | "expired" };

export function wecomClient(agent: string) {
  return /\bwxwork\b/i.test(agent) ? "srvf-admin-wecom" : "srvf-admin-web";
}

export function wecomDestination(
  url: string,
  client: ReturnType<typeof wecomClient>
) {
  const target = new URL(url);
  const allowed =
    client === "srvf-admin-web"
      ? "https://login.work.weixin.qq.com/wwlogin/sso/login"
      : "https://open.weixin.qq.com/connect/oauth2/authorize";
  if (
    target.username ||
    target.password ||
    target.origin + target.pathname !== allowed
  ) {
    throw new Error("企业微信入口无效");
  }
  // 授权参数由服务端签发，按原文跳转。
  return url;
}

export function beginWecomLogin() {
  // 只记录当前页签的发起时间，服务端另行校验 state 和 HttpOnly 浏览器凭据。
  sessionStorage.setItem(pendingKey, String(Date.now()));
}

function readReturn(): WecomReturn | undefined {
  if (typeof window === "undefined" || !window.location.hash.startsWith(marker))
    return;
  const raw = window.location.hash.slice(marker.length);
  try {
    window.history.replaceState(null, "", "/#/login");
  } catch {
    window.location.replace("/#/login");
    return;
  }

  let started: number;
  try {
    started = Number(sessionStorage.getItem(pendingKey));
    sessionStorage.removeItem(pendingKey);
  } catch {
    return { kind: "expired" };
  }
  const age = Date.now() - started;
  if (!Number.isFinite(started) || age < 0 || age > 300_000)
    return { kind: "expired" };
  if (!raw || raw.length > 1700) return { kind: "cancelled" };
  const params = new URLSearchParams(raw);
  const code = params.get("code");
  const state = params.get("state");
  if (
    Array.from(params.keys()).length !== 2 ||
    !state ||
    !/^[a-f0-9]{64}$/i.test(state) ||
    !code ||
    /[\s\u0000-\u001f\u007f]/.test(code) ||
    new TextEncoder().encode(code).length > 512
  )
    return { kind: "cancelled" };
  return { kind: "exchange", code, state };
}

let pending: WecomReturn | undefined;

export function prepareWecomReturn(): boolean {
  pending = readReturn();
  if (window.location.hash.startsWith(marker)) return false;
  // 若同一浏览器的另一页签已经登录，不在之后退出时消费旧回调。
  if (pending && /(?:^|;\s*)multiple-tabs=/.test(document.cookie))
    pending = undefined;
  return true;
}

export function takeWecomReturn() {
  const result = pending;
  pending = undefined;
  return result;
}
