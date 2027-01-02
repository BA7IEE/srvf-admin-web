import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import dayjs from "dayjs";
import ts from "typescript";
import * as vue from "vue";
import * as time from "../src/views/srvf/activities-domain/activities/simple/state.ts";

const page = readFileSync(
  new URL(
    "../src/views/srvf/activities-domain/participation/index.vue",
    import.meta.url
  ),
  "utf8"
);
const ok = data => ({ code: 0, data });
const rows = (...months) => ok({ months: months.map(month => ({ month })) });
const org = id => ({ id, label: "联合救援队".repeat(15), code: null });

function mount(missing = "") {
  const requests = [];
  const options = [];
  const denied = vue.ref(missing);
  const epoch = vue.ref(1);
  const queue = list => params =>
    new Promise((resolve, reject) => list.push({ params, resolve, reject }));
  const imports = {
    vue: { ...vue, onBeforeUnmount() {}, onMounted: callback => callback() },
    dayjs: { __esModule: true, default: dayjs },
    "@/api/srvf-error": { bizErrorMessage: (_, fallback) => fallback },
    "@/utils/auth": {
      hasPerms: key => denied.value !== key,
      recentSessionEpoch: epoch,
      isCurrentSessionEpoch: value => value === epoch.value
    },
    "@/store/modules/srvfDict": {
      useSrvfDictStoreHook: () => ({
        ensureType: async () => "ready",
        options: () => [{ value: "A", label: "培训" }]
      })
    },
    "@/api/srvf-meta": { getParticipationOverview: queue(requests) },
    "@/api/srvf-organization": { getOrgOptions: queue(options) },
    "../activities/simple/state": time
  };
  const script = page.split('<script setup lang="ts">')[1].split("</script>")[0];
  const js = ts.transpileModule(script, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const api = new Function(
    "require",
    "exports",
    "defineOptions",
    js + `\nif (typeof onSearch === "function") {
      return { search: onSearch, months, typeCode: activityTypeCode };
    }
    return { search, months, loading, failure, dirty, dateRange, typeCode,
      loadOrgs, onOrgEnter, candidates, keyword, choose, orgLabel, selected, descendants,
      activeMonth, move, buttons, reset, orgFailure, applied, canRead, reportDenied: denied };`
  )(name => imports[name], {}, () => {});
  return { ...api, requests, options, denied, epoch };
}

// 同一断言在改前及改后分别运行，排除旧页面 setup 不兼容造成的假红。
test("改前改后同案：迟到的初查不能覆盖已选类型", async () => {
  const p = mount();
  p.typeCode.value = "A";
  const latest = p.search();
  assert.equal(p.requests[1].params.activityTypeCode, "A");
  p.requests[1].resolve(rows("2026-12"));
  await latest;
  assert.deepEqual(p.months.value, [{ month: "2026-12" }]);
  p.requests[0].resolve(rows("2026-01"));
  await vue.nextTick();
  assert.deepEqual(p.months.value, [{ month: "2026-12" }]);
});

test("双权限缺一不发请求，组织读取单独控制", async () => {
  for (const key of ["attendance.read.sheet", "activity-registration.read.record"]) {
    const p = mount(key);
    await p.search();
    await p.loadOrgs();
    assert.equal(p.requests.length + p.options.length, 0);
  }
  const p = mount("org.read.node");
  await p.loadOrgs();
  assert.equal(p.options.length, 0);
  assert.equal(p.requests.length, 1);
});

test("同名长组织按完整编号核对，搜索迟回不能换掉目标", async () => {
  const p = mount();
  p.keyword.value = "旧";
  const old = p.loadOrgs();
  p.keyword.value = " 救援 ";
  const latest = p.loadOrgs();
  assert.deepEqual(p.options.at(-1).params, { q: "救援", status: "ACTIVE", limit: 100 });
  p.options.at(-1).resolve(ok({ items: [org("1"), org("2")] }));
  await latest;
  p.options[0].resolve(ok({ items: [] }));
  await old;
  assert.equal(p.candidates.value.length, 2);
  assert.notEqual(p.orgLabel(org("1")), p.orgLabel(org("2")));
  assert.ok(p.orgLabel(org("1")).includes(org("1").label));
  p.choose(p.candidates.value[1]);
  p.descendants.value = false;
  p.typeCode.value = "A";
  p.dateRange.value = ["2026-12-01", "2026-12-31"];
  const run = p.search();
  assert.deepEqual(p.requests.at(-1).params, {
    dateFrom: "2026-11-30T16:00:00.000Z",
    dateTo: "2026-12-31T15:59:59.999Z",
    organizationId: "2", includeDescendants: false, activityTypeCode: "A"
  });
  p.requests.at(-1).resolve(rows("2026-12"));
  await run;
  assert.ok(p.applied.value.includes(p.orgLabel(org("2"))));
  const retry = p.loadOrgs();
  p.options.at(-1).reject(new Error());
  await retry;
  assert.ok(p.orgFailure.value);
  assert.equal(p.selected.value.id, "2");
});

test("同条件连点去重，改条件后标明旧范围，迟回和失败不留下旧月报", async () => {
  const p = mount();
  await p.search();
  assert.equal(p.requests.length, 1);
  p.typeCode.value = "A";
  assert.equal(p.dirty.value, true);
  const run = p.search();
  p.requests[0].reject(new Error());
  await Promise.resolve();
  assert.equal(p.loading.value, true);
  p.requests[1].resolve(rows("2026-11"));
  await run;
  assert.equal(p.failure.value, "");
  const retry = p.search();
  p.requests[2].resolve({ code: 1 });
  await retry;
  assert.ok(p.failure.value);
  assert.deepEqual(p.months.value, []);
  const empty = p.reset();
  p.requests[3].resolve(rows());
  await empty;
  assert.equal(p.failure.value, "");
  assert.equal(p.typeCode.value, "");
  assert.match(page, /没有可见/);
});

test("逐月核对不重查，焦点随月份移动，刷新保留月份，失权清空并拒收迟回", async () => {
  const p = mount();
  p.requests[0].resolve(rows("2026-09", "2026-11"));
  await Promise.resolve();
  const focus = [];
  p.buttons.set("2026-11", { focus: () => focus.push("11") });
  await p.move(1);
  assert.equal(p.activeMonth.value, "2026-11");
  assert.deepEqual(focus, ["11"]);
  assert.equal(p.requests.length, 1);
  const reload = p.search();
  p.requests[1].resolve(rows("2026-09", "2026-11"));
  await reload;
  assert.equal(p.activeMonth.value, "2026-11");
  const late = p.search();
  p.denied.value = "attendance.read.sheet";
  assert.equal(p.canRead.value, false);
  assert.equal(p.applied.value, "");
  p.requests[2].resolve(rows("2026-10"));
  await late;
  assert.deepEqual(p.months.value, []);
  assert.match(page, /@keydown\.down\.prevent="move\(1\)"/);
  assert.match(page, /@keydown\.up\.prevent="move\(-1\)"/);
});

test("新查询先成功，旧查询后成功，已查范围和月份仍属于新查询", async () => {
  const p = mount();
  p.choose(org("2"));
  const latest = p.search();
  p.requests[1].resolve(rows("2026-12"));
  await latest;
  p.requests[0].resolve(rows("2026-03"));
  await vue.nextTick();
  assert.equal(p.activeMonth.value, "2026-12");
  assert.deepEqual(p.months.value, [{ month: "2026-12" }]);
  assert.ok(p.applied.value.includes(p.orgLabel(org("2"))));
  p.descendants.value = false;
  assert.equal(p.dirty.value, true);
  assert.match(p.applied.value, /含下级/);
  assert.equal(p.requests.length, 2);
});

test("组织权限撤销或换会话时清除组织和已查结果，迟回不能恢复或自动扩大查询", async () => {
  for (const revoke of ["org", "session"]) {
    const p = mount();
    p.choose(org("2"));
    const current = p.search();
    p.requests[1].resolve(rows("2026-10"));
    await current;
    assert.equal(p.activeMonth.value, "2026-10");
    const pending = p.loadOrgs();
    if (revoke === "org") p.denied.value = "org.read.node";
    else p.epoch.value++;
    assert.equal(p.canRead.value, revoke === "org");
    assert.equal(p.selected.value, undefined);
    assert.equal(p.activeMonth.value, "");
    assert.equal(p.applied.value, "");
    assert.deepEqual(p.months.value, []);
    p.options[0].resolve(ok({ items: [org("1")] }));
    p.requests[0].resolve(rows("2026-08"));
    await pending;
    assert.deepEqual(p.candidates.value, []);
    assert.deepEqual(p.months.value, []);
    assert.equal(p.requests.length, 2);
  }
});

test("拒绝访问与空结果分开，失败重试沿用原参数，月份消失时落到首行", async () => {
  const p = mount();
  p.requests[0].resolve(rows("2026-10"));
  await vue.nextTick();
  const failure = p.search();
  p.requests[1].reject({ response: { status: 403 } });
  await failure;
  assert.equal(p.reportDenied.value, true);
  assert.deepEqual(p.months.value, []);
  const retry = p.search();
  assert.deepEqual(p.requests[2].params, p.requests[1].params);
  p.requests[2].resolve(rows("2026-11", "2026-12"));
  await retry;
  assert.equal(p.reportDenied.value, false);
  assert.equal(p.activeMonth.value, "2026-11");
  await p.move(-1);
  assert.equal(p.activeMonth.value, "2026-11");
  await p.move(1);
  await p.move(1);
  assert.equal(p.activeMonth.value, "2026-12");
});

const reportRow = (month, index) => ({
  month,
  activityCount: index,
  completedActivityCount: index,
  participationCount: index * 10,
  totalServiceHours: `${index * 2}.00`,
  averageAttendanceRate: index / 10,
  noShowRate: index / 100,
  durationHistogram: {
    under2Hours: index,
    from2To4Hours: index + 1,
    from4To8Hours: index + 2,
    atLeast8Hours: index + 3
  }
});

async function flushReport() {
  await Promise.resolve();
  await Promise.resolve();
  await vue.nextTick();
}

test("同名不同编号切换与跨年换月：实际组织编号和年月、键盘及统计不串账", async () => {
  const p = mount();
  p.keyword.value = "救援";
  const orgRun = p.loadOrgs();
  assert.deepEqual(p.options.at(-1).params, {
    q: "救援",
    status: "ACTIVE",
    limit: 100
  });
  p.options.at(-1).resolve(ok({ items: [org("1"), org("2")] }));
  await orgRun;
  p.choose(p.candidates.value[0]);
  p.descendants.value = false;
  p.typeCode.value = "A";
  p.dateRange.value = ["2026-12-01", "2027-01-31"];
  const first = p.search();
  assert.deepEqual(p.requests[1].params, {
    dateFrom: "2026-11-30T16:00:00.000Z",
    dateTo: "2027-01-31T15:59:59.999Z",
    organizationId: "1",
    includeDescendants: false,
    activityTypeCode: "A"
  });
  assert.ok(p.applied.value.includes(p.orgLabel(org("1"))));
  assert.ok(!p.applied.value.includes(p.orgLabel(org("2"))));
  p.choose(p.candidates.value[1]);
  const second = p.search();
  assert.deepEqual(p.requests[2].params, {
    dateFrom: "2026-11-30T16:00:00.000Z",
    dateTo: "2027-01-31T15:59:59.999Z",
    organizationId: "2",
    includeDescendants: false,
    activityTypeCode: "A"
  });
  assert.ok(p.applied.value.includes(p.orgLabel(org("2"))));
  assert.ok(!p.applied.value.includes(p.orgLabel(org("1"))));
  const december = reportRow("2026-12", 2);
  const january = reportRow("2027-01", 5);
  p.requests[2].resolve(ok({ months: [december, january] }));
  await second;
  assert.equal(p.loading.value, false);
  assert.equal(p.failure.value, "");
  assert.equal(p.activeMonth.value, "2026-12");
  assert.deepEqual(p.months.value, [december, january]);
  p.requests[1].resolve(rows("2025-12"));
  p.requests[0].reject(new Error("旧查询拒绝"));
  await flushReport();
  assert.deepEqual(p.months.value, [december, january]);
  assert.equal(p.activeMonth.value, "2026-12");
  assert.equal(p.failure.value, "");
  assert.equal(p.loading.value, false);
  assert.ok(p.applied.value.includes(p.orgLabel(org("2"))));
  const focus = [];
  p.buttons.set("2026-12", { focus: () => focus.push("2026-12") });
  p.buttons.set("2027-01", { focus: () => focus.push("2027-01") });
  await p.move(1);
  assert.equal(p.activeMonth.value, "2027-01");
  assert.equal(
    p.months.value.find(m => m.month === p.activeMonth.value).activityCount,
    5
  );
  assert.deepEqual(focus, ["2027-01"]);
  await p.move(1);
  assert.equal(p.activeMonth.value, "2027-01");
  await p.move(-1);
  assert.equal(p.activeMonth.value, "2026-12");
  assert.equal(
    p.months.value.find(m => m.month === p.activeMonth.value).activityCount,
    2
  );
  assert.deepEqual(focus, ["2027-01", "2026-12"]);
  await p.move(-1);
  assert.equal(p.activeMonth.value, "2026-12");
  const control = mount();
  control.choose(org("2"));
  control.descendants.value = false;
  control.typeCode.value = "A";
  control.dateRange.value = ["2026-12-01", "2027-01-31"];
  const normal = control.search();
  control.requests.at(-1).resolve(ok({ months: [december, january] }));
  await normal;
  assert.equal(control.activeMonth.value, p.activeMonth.value);
  assert.deepEqual(control.months.value, p.months.value);
  assert.equal(control.applied.value, p.applied.value);
  assert.equal(control.failure.value, "");
  assert.equal(control.loading.value, false);
  control.requests[0].resolve(rows("2026-01"));
  await flushReport();
  assert.deepEqual(control.months.value, [december, january]);
});

test("跨年换月失败后同参重试，旧成功迟到不覆盖且正常返回对照一致", async () => {
  const p = mount();
  p.dateRange.value = ["2026-12-01", "2027-01-31"];
  assert.equal(p.dirty.value, true);
  const first = p.search();
  assert.deepEqual(p.requests[1].params, {
    dateFrom: "2026-11-30T16:00:00.000Z",
    dateTo: "2027-01-31T15:59:59.999Z"
  });
  p.requests[1].reject(new Error("网络失败"));
  await first;
  assert.equal(p.loading.value, false);
  assert.equal(p.reportDenied.value, false);
  assert.equal(p.failure.value, "查询参与月报失败");
  assert.deepEqual(p.months.value, []);
  assert.ok(p.applied.value.includes("2026-12-01 至 2027-01-31"));
  p.requests[0].resolve(rows("2026-12"));
  await flushReport();
  assert.deepEqual(p.months.value, []);
  assert.equal(p.failure.value, "查询参与月报失败");
  assert.equal(p.loading.value, false);
  const retry = p.search();
  assert.deepEqual(p.requests[2].params, p.requests[1].params);
  const january = reportRow("2027-01", 3);
  p.requests[2].resolve(ok({ months: [january] }));
  await retry;
  assert.equal(p.failure.value, "");
  assert.equal(p.reportDenied.value, false);
  assert.equal(p.activeMonth.value, "2027-01");
  assert.deepEqual(p.months.value, [january]);
  assert.equal(p.loading.value, false);
  const control = mount();
  control.dateRange.value = ["2026-12-01", "2027-01-31"];
  const normal = control.search();
  control.requests[1].resolve(ok({ months: [january] }));
  await normal;
  assert.equal(control.failure.value, "");
  assert.equal(control.activeMonth.value, p.activeMonth.value);
  assert.deepEqual(control.months.value, p.months.value);
  assert.equal(control.applied.value, p.applied.value);
  control.requests[0].resolve(rows("2026-02"));
  await flushReport();
  assert.deepEqual(control.months.value, [january]);
});

test("旧拒绝新结果后迟到，未查/零数据/失败/拒绝/失权分明且失权清空旧数", async () => {
  const p = mount();
  p.typeCode.value = "A";
  const first = p.search();
  const october = reportRow("2026-10", 1);
  p.requests[1].resolve(ok({ months: [october] }));
  await first;
  assert.equal(p.activeMonth.value, "2026-10");
  p.requests[0].reject(new Error("旧初始查询拒绝"));
  await flushReport();
  assert.equal(p.failure.value, "");
  assert.equal(p.loading.value, false);
  assert.deepEqual(p.months.value, [october]);
  assert.ok(p.applied.value.includes("培训"));
  const beforeDirty = p.applied.value;
  p.dateRange.value = ["2027-01-01", "2027-01-31"];
  assert.equal(p.dirty.value, true);
  assert.equal(p.applied.value, beforeDirty);
  assert.deepEqual(p.months.value, [october]);
  assert.match(page, /筛选已更改，查询后生效/);
  const failed = p.search();
  assert.equal(p.loading.value, true);
  assert.deepEqual(p.months.value, []);
  assert.ok(p.applied.value.includes("2027-01-01 至 2027-01-31"));
  p.requests[2].reject(new Error("新查询失败"));
  await failed;
  assert.equal(p.failure.value, "查询参与月报失败");
  assert.equal(p.reportDenied.value, false);
  assert.deepEqual(p.months.value, []);
  assert.equal(p.loading.value, false);
  const deniedRun = p.search();
  assert.deepEqual(p.requests[3].params, p.requests[2].params);
  p.requests[3].reject({ response: { status: 403 } });
  await deniedRun;
  assert.equal(p.reportDenied.value, true);
  assert.deepEqual(p.months.value, []);
  assert.match(page, /SrvfPermEmpty v-else-if="denied"/);
  const zero = p.search();
  assert.deepEqual(p.requests[4].params, p.requests[2].params);
  p.requests[4].resolve(ok({ months: [] }));
  await zero;
  assert.equal(p.failure.value, "");
  assert.equal(p.reportDenied.value, false);
  assert.deepEqual(p.months.value, []);
  assert.equal(p.activeMonth.value, "");
  assert.match(page, /当前条件下没有可见的活动/);
  const pending = p.search();
  assert.equal(p.loading.value, true);
  p.denied.value = "attendance.read.sheet";
  assert.equal(p.canRead.value, false);
  assert.equal(p.applied.value, "");
  assert.equal(p.activeMonth.value, "");
  assert.deepEqual(p.months.value, []);
  assert.equal(p.failure.value, "");
  assert.equal(p.loading.value, false);
  assert.match(page, /SrvfPermEmpty v-if="!canRead"/);
  p.requests[5].resolve(ok({ months: [reportRow("2026-12", 9)] }));
  await pending;
  await flushReport();
  assert.deepEqual(p.months.value, []);
  assert.equal(p.applied.value, "");
  assert.equal(p.loading.value, false);
  p.denied.value = "";
  await flushReport();
  assert.equal(p.canRead.value, true);
  assert.equal(p.requests.length, 7);
  const december = reportRow("2026-12", 4);
  p.requests.at(-1).resolve(ok({ months: [december] }));
  await flushReport();
  assert.equal(p.loading.value, false);
  assert.equal(p.failure.value, "");
  assert.equal(p.reportDenied.value, false);
  assert.equal(p.activeMonth.value, "2026-12");
  assert.deepEqual(p.months.value, [december]);
  assert.ok(p.applied.value.includes("全部可见组织"));
});

test("组织读取权限丢失后月报失权可见并清空旧数", async () => {
  const p = mount();
  p.choose(org("2"));
  const october = reportRow("2026-10", 1);
  p.requests[0].resolve(ok({ months: [october] }));
  await flushReport();
  assert.equal(p.activeMonth.value, "2026-10");
  assert.deepEqual(p.months.value, [october]);
  p.denied.value = "org.read.node";
  assert.equal(p.canRead.value, true);
  assert.equal(p.failure.value, "组织权限已变化，请核对范围后重新查询");
  assert.equal(p.selected.value, undefined);
  assert.equal(p.applied.value, "");
  assert.equal(p.activeMonth.value, "");
  assert.deepEqual(p.months.value, []);
  assert.equal(p.loading.value, false);
  assert.match(page, /组织权限已变化，请核对范围后重新查询/);
});

test("同名组织切换中旧403/30100在新成功前后迟到不污染新结果与权限", async () => {
  const errors = [
    { response: { status: 403 } },
    { response: { data: { code: 30100 } } }
  ];
  for (const error of errors) {
    for (const timing of ["before", "after"]) {
      const p = mount();
      p.requests[0].resolve(rows("2026-01"));
      await flushReport();
      p.choose(org("1"));
      p.descendants.value = false;
      p.typeCode.value = "A";
      p.dateRange.value = ["2026-12-01", "2027-01-31"];
      p.search();
      assert.equal(p.requests.length, 2);
      assert.equal(p.requests[1].params.organizationId, "1");
      p.choose(org("2"));
      const newRun = p.search();
      assert.equal(p.requests.length, 3);
      assert.deepEqual(p.requests[2].params, {
        dateFrom: "2026-11-30T16:00:00.000Z",
        dateTo: "2027-01-31T15:59:59.999Z",
        organizationId: "2",
        includeDescendants: false,
        activityTypeCode: "A"
      });
      const january = reportRow("2027-01", 7);
      if (timing === "before") {
        p.requests[1].reject(error);
        await flushReport();
        assert.equal(p.loading.value, true);
        assert.equal(p.reportDenied.value, false);
        assert.equal(p.failure.value, "");
        assert.deepEqual(p.months.value, []);
        p.requests[2].resolve(ok({ months: [january] }));
        await newRun;
      } else {
        p.requests[2].resolve(ok({ months: [january] }));
        await newRun;
        assert.deepEqual(p.months.value, [january]);
        p.requests[1].reject(error);
        await flushReport();
      }
      assert.equal(p.requests.length, 3);
      assert.equal(p.loading.value, false);
      assert.equal(p.reportDenied.value, false);
      assert.equal(p.failure.value, "");
      assert.equal(p.canRead.value, true);
      assert.equal(p.selected.value.id, "2");
      assert.equal(p.activeMonth.value, "2027-01");
      assert.deepEqual(p.months.value, [january]);
      assert.ok(p.applied.value.includes(p.orgLabel(org("2"))));
      assert.ok(!p.applied.value.includes(p.orgLabel(org("1"))));
    }
  }
});

test("已提交组织非空月报撤组织权清空且迟回不恢复，请求次数不变", async () => {
  const p = mount();
  p.choose(org("1"));
  const stale = p.search();
  assert.equal(p.requests.length, 2);
  assert.equal(p.requests[1].params.organizationId, "1");
  p.choose(org("2"));
  p.descendants.value = false;
  p.typeCode.value = "A";
  p.dateRange.value = ["2026-12-01", "2026-12-31"];
  const run = p.search();
  assert.equal(p.requests.length, 3);
  assert.deepEqual(p.requests[2].params, {
    dateFrom: "2026-11-30T16:00:00.000Z",
    dateTo: "2026-12-31T15:59:59.999Z",
    organizationId: "2",
    includeDescendants: false,
    activityTypeCode: "A"
  });
  const december = reportRow("2026-12", 6);
  p.requests[2].resolve(ok({ months: [december] }));
  await run;
  assert.equal(p.activeMonth.value, "2026-12");
  assert.deepEqual(p.months.value, [december]);
  assert.ok(p.applied.value.includes(p.orgLabel(org("2"))));
  assert.equal(p.selected.value.id, "2");
  assert.equal(p.loading.value, false);
  const beforeRevoke = p.requests.length;
  p.denied.value = "org.read.node";
  assert.equal(p.canRead.value, true);
  assert.equal(p.failure.value, "组织权限已变化，请核对范围后重新查询");
  assert.equal(p.selected.value, undefined);
  assert.equal(p.applied.value, "");
  assert.equal(p.activeMonth.value, "");
  assert.deepEqual(p.months.value, []);
  assert.equal(p.loading.value, false);
  assert.equal(p.reportDenied.value, false);
  assert.equal(p.requests.length, beforeRevoke);
  p.requests[1].resolve(ok({ months: [reportRow("2026-11", 4)] }));
  p.requests[0].resolve(ok({ months: [reportRow("2026-02", 3)] }));
  await stale;
  await flushReport();
  assert.equal(p.requests.length, beforeRevoke);
  assert.deepEqual(p.months.value, []);
  assert.equal(p.applied.value, "");
  assert.equal(p.activeMonth.value, "");
  assert.equal(p.failure.value, "组织权限已变化，请核对范围后重新查询");
  assert.equal(p.loading.value, false);
  assert.equal(p.reportDenied.value, false);
});

test("中文输入法候选回车不触发组织查询，普通回车只触发一次并可恢复", async () => {
  const p = mount();
  p.keyword.value = " 救援 ";
  const before = p.options.length;
  for (const event of [
    { key: "Enter", repeat: false, isComposing: true, keyCode: 13, defaultPrevented: false },
    { key: "Enter", repeat: false, isComposing: false, keyCode: 229, defaultPrevented: false },
    { key: "Enter", repeat: false, isComposing: false, keyCode: 13, defaultPrevented: true },
    { key: "Process", repeat: false, isComposing: false, keyCode: 229, defaultPrevented: false }
  ]) {
    p.onOrgEnter(event);
  }
  await flushReport();
  assert.equal(p.options.length, before);
  assert.equal(p.candidates.value.length, 0);
  assert.equal(p.orgFailure.value, "");
  p.onOrgEnter({
    key: "Enter",
    repeat: false,
    isComposing: false,
    keyCode: 13,
    defaultPrevented: false
  });
  assert.equal(p.options.length, before + 1);
  assert.deepEqual(p.options.at(-1).params, {
    q: "救援",
    status: "ACTIVE",
    limit: 100
  });
  p.onOrgEnter({
    key: "Enter",
    repeat: false,
    isComposing: false,
    keyCode: 13,
    defaultPrevented: false
  });
  assert.equal(p.options.length, before + 1);
  p.options.at(-1).resolve(ok({ items: [org("1")] }));
  await flushReport();
  assert.equal(p.candidates.value.length, 1);
  p.onOrgEnter({
    key: "Enter",
    repeat: true,
    isComposing: false,
    keyCode: 13,
    defaultPrevented: false
  });
  assert.equal(p.options.length, before + 1);
  assert.match(page, /@keydown\.enter="onOrgEnter"/);
  assert.doesNotMatch(page, /@keyup\.enter="loadOrgs"/);
});
