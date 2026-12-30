import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import * as vue from "vue";
import { displayTime } from "../src/views/srvf/activities-domain/activities/simple/state.ts";
import { createAdminClient } from "../.generated/admin/client.ts";
import * as errors from "../src/api/srvf-error.ts";

const source = name =>
  readFileSync(new URL("../src/" + name, import.meta.url), "utf8");
const domain = "views/srvf/activities-domain/";
function compile(path) {
  const output = ts.transpileModule(source(path), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;
  const execute = new Function("require", "exports", output);
  return modules => {
    const result = {};
    execute(key => {
      assert.ok(key in modules, key);
      return modules[key];
    }, result);
    return result;
  };
}
const transport = compile("api/srvf-registration-client.ts");
const api = compile("api/srvf-registration.ts");
const hook = compile(domain + "registrations/utils/hook.ts");

// 运行真实生成客户端、报名接口和页面 hook。仅替换传输、会话、下载和无关 UI。
function mount(t, canRead = true) {
  const requests = [],
    files = [],
    messages = [];
  const route = vue.reactive({
    name: "SrvfActivityCockpit",
    params: { id: "event-a" }
  });
  const token = {
    accessToken: "synthetic",
    sessionGeneration: "first",
    expires: Date.now() + 60_000
  };
  const epoch = vue.ref(1);
  let unmount;
  const modules = {
    vue: { ...vue, onBeforeUnmount: fn => (unmount = fn) },
    "vue-router": { useRoute: () => route },
    "@/views/srvf/activities-domain/activities/simple/state": { displayTime },
    "element-plus": {},
    "@pureadmin/utils": { downloadByData: (...args) => files.push(args) },
    "@/utils/message": { message: (...args) => messages.push(args) },
    "@/utils/auth": {
      hasPerms: code => canRead && code === "activity-registration.read.record",
      recentSessionEpoch: epoch,
      isCurrentSessionEpoch: value => value === epoch.value,
      getToken: () => token
    },
    "@/components/ReDialog": {},
    "../form.vue": {},
    "@/srvf-kit/utils/member-label": {},
    "@/store/modules/srvfDict": {
      useSrvfDictStoreHook: () => ({ ensureTypes() {} })
    },
    "@/api/srvf-activity-position": {},
    "@/api/srvf-activity": {},
    "@/api/srvf-error": errors,
    "../../.generated/admin/client": { createAdminClient },
    "@/utils/http": {
      http: {
        request(method, path, options) {
          const { promise, resolve, reject } = Promise.withResolvers();
          requests.push({ method, path, options, resolve, reject });
          return promise;
        }
      }
    }
  };
  modules["./srvf-registration-client"] = transport(modules);
  modules["@/api/srvf-registration"] = api(modules);
  const scope = vue.effectScope();
  const state = scope.run(() => hook(modules).useRegistrations("event-a"));
  t.after(() => {
    unmount();
    scope.stop();
  });
  const load = async response => {
    const call = state.onSearch();
    requests.at(-1).resolve(response);
    await call;
  };
  return {
    state,
    requests,
    files,
    messages,
    epoch,
    route,
    token,
    load,
    unmount
  };
}

const listPath = "/api/admin/v1/activities/event-a/registrations";
const page = (canExport, id = "event-a") => ({
  code: 0,
  data: {
    page: 1,
    pageSize: 10,
    total: 1,
    items: [{ activityId: id, id: "registration", statusCode: "pass" }],
    ...(canExport === undefined ? {} : { canExport })
  }
});
const csv = () =>
  new Blob(["\uFEFFregistration_id,member_id,member_no,real_name\n"], {
    type: "text/csv; charset=utf-8"
  });
const denied = status => ({
  response: { status, data: { message: "服务端原文" } }
});

test("活动详情的通过名单与全部入口共用当前活动的导出许可，保留原查看入口", () => {
  const template = source(domain + "activities/cockpit.vue");
  assert.match(template, /<template v-if="regCanRead">/);
  const buttons = [
    ...template.matchAll(
      /<el-button\s+([^>]*@click="regHandleExport\('(pass|all)'\)"[^>]*)>/g
    )
  ];
  assert.deepEqual(
    buttons.map(button => button[2]),
    ["pass", "all"]
  );
  for (const [, attrs] of buttons) {
    assert.match(attrs, /v-if="regCanExport"/);
    assert.match(attrs, /:disabled="!!regExporting"/);
  }
});

test("只有查看权仍可读，旧列表缺字段、假值和非布尔提示均拒绝下载", async t => {
  const { state, load, requests, files } = mount(t);
  for (const flag of [undefined, false, "true", 1, null]) {
    await load(page(flag));
    assert.equal(state.dataList.value.length, 1);
    assert.equal(state.pagination.total, 1);
    assert.equal(state.canExport.value, false);
    await state.handleExport("pass");
    await state.handleExport("all");
  }
  assert.equal(requests.length, 5);
  assert.ok(requests.every(r => r.path === listPath));
  assert.equal(files.length, 0);
});

test("没有原查看权时不请求列表或文件，未获得列表许可不能抢先导出", async t => {
  const noAccess = mount(t, false);
  await noAccess.state.onSearch();
  await noAccess.state.handleExport("all");
  assert.equal(noAccess.requests.length, 0);
  const { state, requests } = mount(t);
  const pending = state.onSearch();
  await state.handleExport("pass");
  assert.equal(requests.length, 1);
  requests[0].resolve(page(true, "another-activity"));
  await pending;
  assert.equal(state.canExport.value, false);
  assert.equal(state.dataList.value.length, 0);
});

test("当前活动真实提示为真即可按原查询导出两种范围，不依赖全局导出码，下载中不重复发起", async t => {
  const { state, load, requests, files, messages } = mount(t);
  await load(page(true));
  assert.equal(state.canExport.value, true);
  for (const scope of ["pass", "all"]) {
    const count = requests.length;
    const call = state.handleExport(scope);
    assert.equal(state.exporting.value, scope);
    await state.handleExport("all");
    assert.equal(requests.length, count + 1);
    const { method, path, options, resolve } = requests.at(-1);
    assert.equal(method, "get");
    assert.equal(path, listPath + "/export");
    assert.deepEqual(options.params, { scope });
    assert.equal(options.responseType, "blob");
    assert.equal(options.signal.aborted, false);
    const file = csv();
    resolve(file);
    await call;
    assert.equal(state.exporting.value, undefined);
    assert.deepEqual(files.at(-1), [
      file,
      "registrations-event-a-" + scope + ".csv"
    ]);
    assert.equal(messages.at(-1)[1].type, "success");
  }
  assert.equal(files.length, 2);
});

test("刷新立即撤下导出提示，迟到的旧列表、失败回执和错误码不能恢复旧许可", async t => {
  const { state, requests, load } = mount(t);
  await load(page(true));
  const first = state.onSearch();
  assert.equal(state.canExport.value, false);
  await load(page(false));
  requests[1].resolve(page(true));
  await first;
  assert.equal(state.canExport.value, false);
  await load({ ...page(true), code: 30100 });
  assert.equal(state.canExport.value, false);
  await load(page(true));
  const failure = state.onSearch();
  requests.at(-1).reject(denied(500));
  await failure;
  assert.equal(state.canExport.value, false);
  assert.equal(state.dataList.value.length, 1);
  const revoked = state.onSearch();
  requests.at(-1).reject(denied(403));
  await revoked;
  assert.equal(state.dataList.value.length, 0);
  assert.equal(state.pagination.total, 0);
});

test("列表或文件慢返时换账号、切活动、离开或卸载都不能回填旧授权或触发下载", async t => {
  for (const invalidate of [
    m => m.epoch.value++,
    m => (m.route.params.id = "event-b"),
    m => (m.route.name = "SrvfOther"),
    m => m.unmount()
  ]) {
    for (const phase of ["list", "file"]) {
      const m = mount(t);
      if (phase === "file") await m.load(page(true));
      const pending =
        phase === "list" ? m.state.onSearch() : m.state.handleExport("pass");
      const request = m.requests.at(-1);
      invalidate(m);
      if (phase === "file") assert.equal(request.options.signal.aborted, true);
      request.resolve(phase === "list" ? page(true) : csv());
      await pending;
      assert.equal(m.state.dataList.value.length, 0);
      assert.equal(m.state.canExport.value, false);
      assert.deepEqual(m.files, []);
      assert.deepEqual(m.messages, []);
    }
  }
});

test("旧下载被新列表取代后，旧 403 不撤销新许可，旧 CSV 不落盘", async t => {
  const { state, requests, load, files, messages } = mount(t);
  await load(page(true));
  for (const staleError of [true, false]) {
    const pending = state.handleExport("all");
    const old = requests.at(-1);
    await load(page(true));
    assert.equal(old.options.signal.aborted, true);
    const current = state.handleExport("pass");
    if (staleError) old.reject(denied(403));
    else old.resolve(csv());
    await pending;
    assert.equal(state.canExport.value, true);
    assert.equal(state.exporting.value, "pass");
    assert.deepEqual(files, []);
    assert.deepEqual(messages, []);
    await load(page(true));
    requests.at(-2).resolve(csv());
    await current;
  }
});

test("导出被拒后撤下两个入口，仍保留已合法读取的名单，不自动重试或泄漏正文", async t => {
  const { state, requests, load, files, messages } = mount(t);
  await load(page(true));
  const call = state.handleExport("all");
  requests.at(-1).reject(denied(403));
  await call;
  assert.equal(state.canExport.value, false);
  assert.equal(state.dataList.value.length, 1);
  await state.handleExport("pass");
  assert.equal(requests.length, 2);
  assert.equal(files.length, 0);
  assert.match(messages[0][0], /无权导出/);
  assert.doesNotMatch(messages[0][0], /服务端原文/);
  await load(page(true));
  assert.equal(state.canExport.value, true);
});

test("拒绝 JSON、伪装成 CSV 的错误页、空文件和错误类型，不把错误当作下载成功", async t => {
  const { state, requests, load, files, messages } = mount(t);
  const error = JSON.stringify({ code: 30100, message: "服务端原文" });
  for (const body of [
    JSON.parse(error),
    new Blob([error], { type: "application/json" }),
    new Blob(["\uFEFF" + error], { type: "text/csv" }),
    new Blob(["<html>"], { type: "text/csv" }),
    new Blob([], { type: "text/csv" }),
    new Blob(["registration_id,..."], { type: "application/octet-stream" })
  ]) {
    await load(page(true));
    const pending = state.handleExport("pass");
    requests.at(-1).resolve(body);
    await pending;
    assert.equal(state.canExport.value, false);
    assert.equal(messages.at(-1)[1].type, "error");
    assert.doesNotMatch(messages.at(-1)[0], /服务端原文/);
  }
  assert.equal(files.length, 0);
});

test("原许可到期自动清除，取消在途下载，续签后刷新列表才重新开放", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const { state, requests, load, files, token } = mount(t);
  await load(page(true));
  const pending = state.handleExport("pass");
  token.expires += 60_000;
  t.mock.timers.tick(60_001);
  assert.equal(state.canExport.value, false);
  assert.equal(requests.at(-1).options.signal.aborted, true);
  requests.at(-1).resolve(csv());
  await pending;
  assert.equal(files.length, 0);
  await load(page(true));
  assert.equal(state.canExport.value, true);
});

test("计时器尚未调度也要检查过期或新会话，文件迟到及重新点击都不放行", async t => {
  for (const replace of [
    token => (token.expires = Date.now() - 1),
    token => (token.sessionGeneration = "second")
  ]) {
    const { state, load, token, requests, files } = mount(t);
    await load(page(true));
    const pending = state.handleExport("pass");
    replace(token);
    requests.at(-1).resolve(csv());
    await pending;
    await state.handleExport("all");
    assert.equal(state.canExport.value, false);
    assert.equal(requests.length, 2);
    assert.equal(files.length, 0);
  }
});

test("按活动在服务端筛选待审核与候补，切换清空过期选择并回到第一页", async t => {
  const { state, requests, load } = mount(t);
  await load(page(true));
  state.pagination.currentPage = 3;
  state.selectedRows.value = [{ id: "old", statusCode: "pending" }];
  const first = state.selectRegistrationFilter("pending");
  assert.equal(state.selectedRows.value.length, 0);
  assert.equal(state.canExport.value, false);
  assert.equal(requests.at(-1).path, listPath);
  assert.deepEqual(requests.at(-1).options.params, {
    page: 1,
    pageSize: 10,
    statusCode: "pending"
  });
  const older = requests.at(-1);
  const next = state.selectRegistrationFilter("waitlisted");
  assert.equal(requests.at(-1).options.params.statusCode, "waitlisted");
  const fresh = page(false);
  fresh.data.items[0].statusCode = "waitlisted";
  requests.at(-1).resolve(fresh);
  await next;
  older.resolve(page(true));
  await first;
  assert.equal(state.dataList.value[0].statusCode, "waitlisted");
  assert.equal(state.canExport.value, false);
  const all = state.selectRegistrationFilter("");
  assert.equal(requests.at(-1).options.params.statusCode, undefined);
  requests.at(-1).resolve(page(false));
  await all;
});
