import assert from "node:assert/strict";
import { test } from "node:test";
import {
  beginWecomLogin,
  prepareWecomReturn,
  takeWecomReturn,
  wecomClient,
  wecomDestination
} from "../src/views/login/utils/wecomReturn.ts";
import {
  codePattern,
  loginFeedback,
  phonePattern
} from "../src/views/login/utils/loginFeedback.ts";

const state = "f".repeat(64);
const callback = "#/login#wecom?code=callback%2Bvalue&state=" + state;

function tab(t, hash = callback) {
  const storage = new Map();
  const location = {
    hash,
    replace: url => {
      location.replaced = url;
    }
  };
  const history = {
    replaceState(value, _, url) {
      assert.equal(value, null);
      assert.equal(url, "/#/login");
      location.hash = url.slice(1);
    }
  };
  const globals = {
    document: { cookie: "" },
    window: { location, history },
    sessionStorage: {
      getItem: key => storage.get(key) ?? null,
      removeItem: key => storage.delete(key),
      setItem: (key, value) => storage.set(key, value)
    }
  };
  for (const [key, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else delete globalThis[key];
    });
  }
  t.after(takeWecomReturn);
  return { location, history, storage };
}

test("电脑浏览器走扫码，企微客户端走网页授权，按原文跳转", () => {
  const web = wecomClient("Mozilla/5.0 MicroMessenger/8.0");
  const app = wecomClient("MicroMessenger/8.0 wxwork/4.1.6");
  assert.equal(web, "srvf-admin-web");
  assert.equal(app, "srvf-admin-wecom");
  const desktop =
    "https://login.work.weixin.qq.com/wwlogin/sso/login?login_type=CorpApp&x=a%2Fb";
  const mobile =
    "https://open.weixin.qq.com/connect/oauth2/authorize?scope=snsapi_base#wechat_redirect";
  assert.equal(wecomDestination(desktop, web), desktop);
  assert.equal(wecomDestination(mobile, app), mobile);
  assert.throws(() => wecomDestination(mobile, web));
  assert.throws(() => wecomDestination(desktop, app));
  for (const target of [
    desktop.replace("https:", "http:"),
    desktop.replace(".com/", ".com.invalid/"),
    desktop.replace("https://", "https://other@"),
    desktop.replace("/sso/", "/other/"),
    "//login.work.weixin.qq.com/wwlogin/sso/login"
  ])
    assert.throws(() => wecomDestination(target, web));
});

test("回调先清空浏览器历史状态，再仅向登录页交付一次", t => {
  const { storage, location } = tab(t);
  beginWecomLogin();
  assert.match([...storage.values()].join(""), /^\d+$/);
  assert.equal(prepareWecomReturn(), true);
  assert.equal(location.hash, "#/login");
  assert.equal(storage.size, 0);
  assert.deepEqual(takeWecomReturn(), {
    kind: "exchange",
    state,
    code: "callback+value"
  });
  assert.equal(takeWecomReturn(), undefined);
});

test("授权取消、重复字段、控制字符、超长编码及意外字段不发起交换", t => {
  const { location } = tab(t);
  for (const value of [
    "#/login#wecom?",
    callback + "&code=other",
    callback + "&state=" + state,
    callback + "&next=invalid",
    callback + "&error=denied",
    callback.replace("callback", "%0A"),
    callback.replace("callback", "x".repeat(513)),
    callback.replace("callback", "码".repeat(180)),
    callback.slice(0, -1)
  ]) {
    beginWecomLogin();
    location.hash = value;
    assert.equal(prepareWecomReturn(), true);
    assert.deepEqual(takeWecomReturn(), { kind: "cancelled" });
    assert.equal(location.hash, "#/login");
  }
});

test("跨页签、超时、存储不可用和其他页已登录时不消费回调", t => {
  const { storage, location } = tab(t);
  assert.equal(prepareWecomReturn(), true);
  assert.deepEqual(takeWecomReturn(), { kind: "expired" });
  beginWecomLogin();
  storage.set([...storage.keys()][0], String(Date.now() - 301000));
  location.hash = callback;
  prepareWecomReturn();
  assert.deepEqual(takeWecomReturn(), { kind: "expired" });
  location.hash = callback;
  beginWecomLogin();
  document.cookie = "prefs=a; multiple-tabs=1";
  prepareWecomReturn();
  assert.equal(takeWecomReturn(), undefined);
  document.cookie = "";
  location.hash = callback;
  sessionStorage.getItem = () => {
    throw new Error();
  };
  assert.equal(prepareWecomReturn(), true);
  assert.deepEqual(takeWecomReturn(), { kind: "expired" });
  assert.equal(location.hash, "#/login");
});

test("浏览器历史不可写时返回干净的登录页，先不加载路由", t => {
  const { location, history } = tab(t);
  beginWecomLogin();
  history.replaceState = () => {
    throw new Error();
  };
  assert.equal(prepareWecomReturn(), false);
  assert.equal(location.replaced, "/#/login");
  assert.equal(takeWecomReturn(), undefined);
});

test("密码页和普通业务地址不走回调逻辑", t => {
  const { location } = tab(t);
  for (const original of [
    "#/login",
    "#/welcome",
    "#/srvf/activity?id=9",
    "#/login?redirect=%2Fwelcome"
  ]) {
    location.hash = original;
    assert.equal(prepareWecomReturn(), true);
    assert.equal(location.hash, original);
    assert.equal(takeWecomReturn(), undefined);
  }
});

test("手机号和验证码使用原有格式，校验保留验证码前导零", () => {
  assert.ok(phonePattern.test("13900000000"));
  assert.ok(codePattern.test("001122"));
  for (const value of [
    "",
    "+8613900000000",
    "12345678901",
    "1390000000a",
    "139000000000"
  ])
    assert.ok(!phonePattern.test(value));
  for (const value of ["", "12345", "1234567", "１２３４５６", "A23456"])
    assert.ok(!codePattern.test(value));
});

test("登录错误只显示通用文案与受控业务码提示", () => {
  const problem = code => ({ response: { data: { code, message: "hidden" } } });
  assert.match(loginFeedback("sms", problem(24010)), /验证码/);
  assert.match(loginFeedback("send", problem(24121)), /上限/);
  assert.match(loginFeedback("wecom", problem(36010)), /重新/);
  assert.match(loginFeedback("password", problem(10004)), /账号或密码/);
  for (const type of ["send", "sms", "password", "wecom"]) {
    assert.doesNotMatch(loginFeedback(type, problem(123456)), /hidden/);
    assert.match(loginFeedback(type, { response: { status: 429 } }), /频繁/);
  }
});
