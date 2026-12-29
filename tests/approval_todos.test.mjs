import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import * as vue from "vue";
import ts from "typescript";
import { settlementReadPermission } from "../src/views/srvf/workbench/settlement-review/state.ts";

// 执行实际队列权限筛选和 Vue 监听，把计时器、会话及网络换成可控的测试输入。
function mount(t, globalRead = true) {
  const user = vue.reactive({
    username: "A",
    roles: [],
    permissions: [
      "activity-registration.read.record",
      "activity-review.read.request",
      settlementReadPermission
    ]
  });
  const epoch = vue.ref(1);
  const visibility = vue.ref("visible");
  const calls = [];
  function read(api, query) {
    const { resolve, reject, promise } = Promise.withResolvers();
    calls.push({ api, query, resolve, reject });
    return promise;
  }
  function execute(name) {
    const input = readFileSync(
      new URL(
        "../src/views/srvf/workbench/utils/" + name + ".ts",
        import.meta.url
      ),
      "utf8"
    );
    const output = ts.transpileModule(input, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    }).outputText;
    const exports = {};
    new Function("require", "exports", output)(key => {
      assert.ok(key in modules, key);
      return modules[key];
    }, exports);
    return exports;
  }
  let poll;
  const modules = {
    vue,
    "../../menu-access": {
      ensureGlobalAccess: async () => {},
      globalAllowed: code => globalRead && user.permissions.includes(code)
    },
    "@vueuse/core": {
      createSharedComposable: setup => setup,
      useDocumentVisibility: () => visibility,
      useIntervalFn: (cb, delay) => {
        assert.equal(delay, 60000);
        poll = cb;
      }
    },
    "@/api/srvf-approval": {
      getAllRegistrations: q => read("registrations", q)
    },
    "@/api/srvf-activity-publish-review": {
      getPendingPublishReviews: (page, pageSize) =>
        read("publish", { page, pageSize })
    },
    "@/api/srvf-settlement-review": {
      settlementReviewClient: {
        AdminAttendanceSettlementsControllerList: q => read("settlements", q)
      }
    },
    "@/api/srvf-meta": { getDashboardSummary: () => read("summary") },
    "@/utils/auth": {
      hasPerms: code => user.permissions.includes(code),
      recentSessionEpoch: epoch,
      isCurrentSessionEpoch: value => value === epoch.value
    },
    "@/store/modules/user": { useUserStoreHook: () => user },
    "../settlement-review/state": { settlementReadPermission }
  };
  modules["./queues"] = execute("queues");
  const scope = vue.effectScope();
  t.after(() => scope.stop());
  const todos = scope.run(() => execute("todos").useApprovalTodos());
  return { user, epoch, visibility, calls, poll, todos };
}

const total = value => ({ code: 0, data: { total: value } });
const summary = count => ({
  code: 0,
  data: { activities: { pendingCompletion: count } }
});

test("队列各取一条读取总数，正在读取时复用请求，单项失败不冒充零", async t => {
  const { todos, calls } = mount(t);
  const round = todos.refresh();
  assert.equal(todos.refresh(), round);
  await vue.nextTick();
  assert.deepEqual(
    calls.map(({ api, query }) => [api, query]),
    [
      ["summary", undefined],
      ["registrations", { page: 1, pageSize: 1, statusCode: "pending" }],
      ["publish", { page: 1, pageSize: 1 }],
      ["settlements", { page: 1, pageSize: 1, statusCode: "submitted" }]
    ]
  );
  const [dashboard, registration, publish, settlement] = calls;
  registration.resolve(total(0));
  publish.reject(Error("断开"));
  settlement.resolve(total(7));
  await round;
  assert.deepEqual(todos.counts.value, { registrations: 0, settlements: 7 });
  assert.equal(todos.readingQueues.value, false);
  assert.equal(todos.summaryLoading.value, true);
  dashboard.resolve(summary(4));
  await vue.nextTick();
  assert.equal(todos.summary.value.activities.pendingCompletion, 4);
});

test("审核后强制刷新，较早的响应不能回填已经处理过的数量", async t => {
  const { todos, calls } = mount(t);
  const older = todos.refresh();
  await vue.nextTick();
  const first = calls.splice(0);
  const latest = todos.refresh(true);
  await vue.nextTick();
  calls[0].resolve(summary(0));
  for (const r of calls.slice(1)) r.resolve(total(0));
  await latest;
  first[0].resolve(summary(100));
  for (const r of first.slice(1)) r.resolve(total(100));
  await older;
  assert.deepEqual(todos.counts.value, {
    registrations: 0,
    publish: 0,
    settlements: 0
  });
  assert.equal(todos.summary.value.activities.pendingCompletion, 0);
});

test("会话切换立即清空数量和摘要，后续只读取新账号可见的队列，隐藏窗口停止轮询", async t => {
  const { todos, calls, user, epoch, poll, visibility } = mount(t);
  const earlier = todos.refresh();
  await vue.nextTick();
  const first = calls.splice(0);
  first[1].resolve(total(10));
  first[0].resolve(summary(4));
  await vue.nextTick();
  assert.equal(todos.counts.value.registrations, 10);
  user.username = "";
  epoch.value++;
  user.permissions = [settlementReadPermission];
  assert.deepEqual(todos.counts.value, {});
  assert.equal(todos.summary.value, null);
  assert.equal(calls.length, 0);
  user.username = "B";
  await vue.nextTick();
  assert.deepEqual(
    calls.map(r => r.api),
    ["summary", "settlements"]
  );
  const latest = todos.refresh();
  calls[0].reject(Error("摘要不可用"));
  calls[1].resolve(total(3));
  await latest;
  first[2].resolve(total(11));
  first[3].resolve(total(12));
  await earlier;
  assert.deepEqual(todos.counts.value, { settlements: 3 });
  assert.ok(todos.summaryError.value);
  visibility.value = "hidden";
  await vue.nextTick();
  poll();
  assert.equal(calls.length, 2);
  visibility.value = "visible";
  await vue.nextTick();
  assert.equal(calls.length, 4);
  calls[2].resolve(summary(1));
  calls[3].resolve(total(-1));
  await todos.refresh();
  assert.deepEqual(todos.counts.value, {});
});

test("仅有组织范围考勤读权不请求结算，保留其余审批队列", async t => {
  const { calls, todos } = mount(t, false);
  await vue.nextTick();
  assert.deepEqual(
    calls.map(r => r.api),
    ["summary", "registrations", "publish"]
  );
  assert.deepEqual(
    todos.queues.value.map(q => q.task),
    ["registrations", "publish"]
  );
});
