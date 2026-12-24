import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as vue from "vue";
import * as errors from "../src/api/srvf-error.ts";

function compile(file) {
  const js = ts.transpileModule(
    readFileSync(new URL(file, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    }
  ).outputText;
  return new Function("require", "exports", js);
}
const api = compile("../src/api/srvf-notification.ts");
const hook = compile(
  "../src/views/srvf/notification-domain/notifications/utils/hook.ts"
);
const row = {
  id: "drill",
  statusCode: "published",
  channels: ["in-app", "sms"]
};
const ok = (confirmed, extra = {}) => ({
  code: 0,
  data: {
    confirmed,
    recipientCount: 5,
    sent: 0,
    failed: 0,
    skipped: 0,
    ...extra
  }
});
const submitted = "短信发送请求已提交，系统将在后台处理，请勿重复提交";

function setup({
  preview = () => ok(false),
  submit = () => ok(true),
  globalLogs = () => ({
    code: 0,
    data: { permissions: ["sms-send-log.read.list"] }
  }),
  confirm = () => "confirm"
} = {}) {
  const calls = [],
    dialogs = [],
    messages = [];
  const permissions = new Set([
    "notification.read.record",
    "notification.send.sms"
  ]);
  const epoch = vue.ref(0);
  const modules = {
    vue,
    "@/api/srvf-error": errors,
    "@/api/srvf-authz": { getMyGlobalPermissions: async () => globalLogs() },
    "@/api/srvf-notification": {},
    "@/utils/auth": {
      hasPerms: code => permissions.has(code),
      recentSessionEpoch: epoch,
      isCurrentSessionEpoch: value => value === epoch.value
    },
    "@/utils/http": {
      http: {
        async request(method, url, { data }) {
          assert.equal(method, "post");
          assert.equal(url, "/api/admin/v1/notifications/drill/send-sms");
          assert.deepEqual(Object.keys(data), ["confirmed"]);
          calls.push(data.confirmed);
          return data.confirmed ? submit() : preview();
        }
      }
    },
    "@/srvf-kit": { useSrvfList: () => ({ onSearch() {} }) },
    "@/utils/message": {
      message: (text, { type }) => messages.push({ text, type })
    },
    "element-plus": {
      ElMessageBox: {
        async confirm(...args) {
          dialogs.push(args);
          return confirm();
        }
      }
    }
  };
  const lookup = name => modules[name];
  api(lookup, modules["@/api/srvf-notification"]);
  const exports = {};
  hook(lookup, exports);
  const ctx = exports.useNotifications();
  return {
    ...ctx,
    calls,
    dialogs,
    messages,
    permissions,
    epoch,
    send: () => ctx.openSendSms(row)
  };
}

test("预览、计费确认、提交期间连点只产生一次确认请求，全零不当成已发送", async () => {
  const preview = Promise.withResolvers(),
    dialog = Promise.withResolvers(),
    result = Promise.withResolvers();
  const seen = Promise.withResolvers(),
    sent = Promise.withResolvers();
  const ctx = setup({
    preview: () => preview.promise,
    confirm() {
      seen.resolve();
      return dialog.promise;
    },
    submit() {
      sent.resolve();
      return result.promise;
    }
  });
  const first = ctx.send();
  const second = ctx.send();
  assert.deepEqual(ctx.calls, [false]);
  preview.resolve(ok(false));
  await seen.promise;
  assert.match(ctx.dialogs[0][0], /预计 5 条计费/);
  assert.match(ctx.dialogs[0][0], /预览未发送/);
  await ctx.send();
  dialog.resolve("confirm");
  await sent.promise;
  await ctx.send();
  result.resolve(ok(true));
  await Promise.all([first, second]);
  assert.deepEqual(ctx.calls, [false, true]);
  assert.equal(ctx.dialogs.length, 1);
  assert.deepEqual(ctx.messages, [{ text: submitted, type: "success" }]);
  assert.equal(ctx.smsBusy.value, false);
});

test("旧回执只展示阶段统计，查看短信日志需额外权限", async () => {
  const ctx = setup({
    submit: () => ok(true, { sent: 3, failed: 1, skipped: 1 })
  });
  ctx.permissions.add("sms-send-log.read.list");
  await ctx.send();
  const [{ text }] = ctx.messages;
  assert.ok(text.startsWith(submitted));
  assert.match(text, /已提交通道 3 条.*1 条.*跳过 1 条/);
  assert.match(text, /短信日志/);
  assert.doesNotMatch(text, /短信已发送|送达 5|成功 5/);
});

test("仅有部门权限或无法核实全局权限时，不引导查看短信日志，也不影响确认", async () => {
  for (const globalLogs of [
    () => ({ code: 0, data: { permissions: [] } }),
    () => Promise.reject(new Error("unavailable")),
    () => new Promise(() => {})
  ]) {
    const ctx = setup({ globalLogs });
    ctx.permissions.add("sms-send-log.read.list");
    await ctx.send();
    assert.deepEqual(ctx.messages, [{ text: submitted, type: "success" }]);
    assert.deepEqual(ctx.calls, [false, true]);
  }
});

test("零人、异常预览和取消均不发送，关闭后可以重新预览", async () => {
  for (const data of [
    ok(false, { recipientCount: 0 }),
    ok(true),
    ok(false, { recipientCount: null }),
    { code: 31013 },
    null
  ]) {
    const ctx = setup({ preview: () => data });
    await ctx.send();
    assert.deepEqual(ctx.calls, [false]);
    assert.equal(ctx.dialogs.length, 0);
    assert.notEqual(ctx.messages[0].type, "success");
    assert.equal(ctx.smsBusy.value, false);
  }
  const ctx = setup({ confirm: () => Promise.reject("cancel") });
  await ctx.send();
  await ctx.send();
  assert.deepEqual(ctx.calls, [false, false]);
  assert.equal(ctx.messages.length, 0);
});

test("无权、未发布或未开启短信不发请求，确认期间换账号不再提交", async () => {
  const ctx = setup({
    confirm: () => {
      ctx.epoch.value++;
      return "confirm";
    }
  });
  await ctx.openSendSms({ ...row, statusCode: "draft" });
  await ctx.openSendSms({ ...row, channels: ["in-app"] });
  ctx.permissions.delete("notification.send.sms");
  await ctx.send();
  assert.deepEqual(ctx.calls, []);
  ctx.permissions.add("notification.send.sms");
  await ctx.send();
  assert.deepEqual(ctx.calls, [false]);
});

test("明确拒绝保持具体原因，不把通道配置错误当作超时", async () => {
  for (const [status, code, expected] of [
    [503, 24030, /短信服务.*未配置或未启用/],
    [403, 30100, /暂无此操作权限/],
    [200, 31013, /请先发布通知并启用短信发送/]
  ]) {
    const ctx = setup({
      submit() {
        const data = { code, message: "内部错误细节", data: null };
        if (status === 200) return data;
        throw { response: { status, data } };
      }
    });
    await ctx.send();
    assert.deepEqual(ctx.calls, [false, true]);
    assert.equal(ctx.messages[0].type, "error");
    assert.match(ctx.messages[0].text, expected);
  }
});

test("跨次发布被拒时说明本次未提交，同次处理中不误报失败", async () => {
  const warning = "上次发布的短信仍在处理中，本次未提交，请稍后重新预览并确认";
  const rejected = setup({
    submit: () =>
      Promise.reject({
        response: { status: 400, data: { code: 31013, message: warning } }
      })
  });
  await rejected.send();
  assert.deepEqual(rejected.messages, [{ type: "error", text: warning }]);
  assert.deepEqual(rejected.calls, [false, true]);
  const busy = setup({ submit: () => ok(true, { failed: 5 }) });
  await busy.send();
  assert.ok(busy.messages[0].text.startsWith(submitted));
  assert.doesNotMatch(busy.messages[0].text, /失败|重试|重新预览/);
});

test("断网、超时、网关故障或缺失确认时提示先核对，不重发", async () => {
  for (const submit of [
    () => Promise.reject(new Error("network")),
    () => Promise.reject({ response: { status: 408 } }),
    () => Promise.reject({ response: { status: 503, data: { code: 50300 } } }),
    () => ({ code: 50000 }),
    () => ({ code: 0, data: null }),
    () => ok(false),
    () => null
  ]) {
    const ctx = setup({ submit });
    await ctx.send();
    assert.deepEqual(ctx.calls, [false, true]);
    const [{ text, type }] = ctx.messages;
    assert.equal(type, "warning");
    assert.match(text, /无法确认.*请勿重复提交/);
    assert.doesNotMatch(text, /短信日志|已提交|失败|重试/);
  }
});
