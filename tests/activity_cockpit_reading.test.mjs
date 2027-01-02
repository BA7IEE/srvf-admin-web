import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(
  new URL(
    "../src/views/srvf/activities-domain/activities/cockpit.vue",
    import.meta.url
  ),
  "utf8"
);

// 只取本页的入口选择、跳转与返回逻辑。路由、焦点和请求均用替身。
function cockpit(overrides = {}) {
  const start = source.indexOf("const nextTab = computed");
  const end = source.indexOf("function countedLabel", start);
  assert.ok(start >= 0 && end > start);
  const code = ts.transpile(source.slice(start, end), {
    target: ts.ScriptTarget.ES2022,
    moduleDetection: ts.ModuleDetectionKind.Legacy
  });
  const calls = [];
  const tab = {
    focus: () => calls.push("focus"),
    scrollIntoView: () => calls.push("scroll")
  };
  const activeTab = { value: "registrations" };
  const context = {
    computed: read => ({
      get value() {
        return read();
      }
    }),
    detail: { value: { statusCode: "published", phase: "upcoming" } },
    regCanRead: false,
    regCanApprove: false,
    regCanReject: false,
    recCanRead: false,
    ciCanRead: { value: false },
    activeTab,
    selectRegistrationFilter: filter => calls.push(filter),
    nextTick: async () => calls.push("tick"),
    pageRoot: {
      value: {
        querySelector(selector) {
          assert.match(selector, /\.cockpit-tabs.*aria-selected="true"/);
          return tab;
        }
      }
    },
    router: { options: { history: { state: {} } } },
    route: { query: {} },
    activityListState: () => ({}),
    recentSessionEpoch: { value: 1 },
    onBeforeRouteLeave: () => {},
    useEventListener: () => {},
    onBeforeUnmount: () => {},
    ...overrides
  };
  const api = runInNewContext(
    code +
      "\n;({ nextTab, openNextTab, returnToList, footer: typeof returnFromFooter === 'function' ? returnFromFooter : returnToList })",
    context
  );
  return { ...api, activeTab, calls };
}

test("已在报名页也定位到页签，只有可审核者自动选待审", async () => {
  for (const regCanApprove of [false, true]) {
    const page = cockpit({ regCanRead: true, regCanApprove });
    await page.openNextTab();
    assert.equal(page.activeTab.value, "registrations");
    const expected = ["tick", "focus", "scroll"];
    if (regCanApprove) expected.unshift("pending");
    assert.deepEqual(page.calls, expected);
  }
});

test("按阶段进入打卡或核对，无对应权限不跳转", async () => {
  for (const [statusCode, phase, grant, name] of [
    ["published", "ongoing", { ciCanRead: { value: true } }, "checkins"],
    ["published", "ended", { ciCanRead: { value: true } }, "checkins"],
    ["completed", "ended", { recCanRead: true }, "reconciliation"]
  ]) {
    const detail = { value: { statusCode, phase } };
    const denied = cockpit({ detail });
    assert.equal(denied.nextTab.value, null);
    await denied.openNextTab();
    assert.deepEqual(denied.calls, []);
    const allowed = cockpit({ detail, ...grant });
    await allowed.openNextTab();
    assert.equal(allowed.activeTab.value, name);
    assert.deepEqual(allowed.calls, ["tick", "focus", "scroll"]);
  }
});

test("页首和页尾沿用列表筛选与账号内的返回位置", () => {
  const query = { view: "formal", page: "2" };
  const state = { srvfActivityList: { focus: "synthetic-row" } };
  let destination;
  const page = cockpit({
    route: { query },
    router: {
      options: { history: { state: {} } },
      push: value => (destination = value)
    },
    activityListPath: "/activities",
    activityListQuery: input => input,
    activityListState: input => (input === query ? state : {})
  });
  page.returnToList();
  assert.equal(destination.path, "/activities");
  assert.equal(destination.query, query);
  assert.equal(destination.state, state);
  assert.match(source, /@back="returnToList"/);
  assert.match(source, /@click="returnFromFooter"/);
});

test("已结束与已完结分开，结算在长地点之前且仍按权限提供链接", () => {
  assert.match(source, /phaseLabels\[detail.phase\]/);
  assert.match(source, /statusText\(detail.statusCode\)/);
  const start = source.indexOf('class="settlement-progress"');
  const end = source.indexOf('class="formal-overview"');
  assert.ok(start >= 0 && end > start);
  const progress = source.slice(start, end);
  assert.match(progress, /closeout\?\.label/);
  assert.match(progress, /<RouterLink\s+v-if="canReadSettlement\(\)"/);
  assert.match(source, /table-layout="fixed"/);
});

test("详情只有整场数据时不提示存在多个场次", () => {
  const overview = source.slice(
    source.indexOf('class="formal-overview"'),
    source.indexOf('class="activity-progress"')
  );
  assert.match(overview, /整场时间（北京时间）/);
  assert.doesNotMatch(overview, /多场|逐场/);
});

test("窄屏岗位内容避开回顶按钮，编辑和删除保留触控尺寸", () => {
  const narrow = source.slice(source.lastIndexOf("@media (width <= 760px)"));
  const fields = narrow.match(/\.formal-detail \.job-fields\s*\{([^}]+)\}/);
  assert.ok(fields, "窄屏岗位名与操作需要共用右侧留白");
  const inset = Number(fields[1].match(/padding-right:\s*(\d+)px/)?.[1]);
  // 页面边距 8px、卡片内边距 16px。忽略单元格自带留白，保留 6px 间隔。
  assert.ok(8 + 16 + inset >= 10 + 40 + 6);
  assert.match(narrow, /\.job-section :deep\(\.el-button\)/);
  assert.match(narrow, /min-width: 44px/);
  assert.match(narrow, /min-height: 44px/);
});

function footerCase(navigate = () => {}, failObserve = false) {
  const state = {
    srvfActivityList: {
      view: "formal",
      focus: "event-10",
      account: "fixture",
      page: "2",
      q: "冬季",
      position: "1",
      scrollTop: "14"
    }
  };
  const parent = {};
  const scroller = Object.assign(new EventTarget(), {
    scrollTop: 1655,
    isConnected: true
  });
  const root = {
    parentElement: parent,
    isConnected: true,
    closest: () => scroller
  };
  const body = {};
  const document = { body, activeElement: body };
  const from = { fullPath: "/activities/event-10?page=2" };
  const target = { path: "/activities", fullPath: "/activities", query: {} };
  const history = {
    state: { position: 8, back: target.fullPath, current: from.fullPath }
  };
  const currentRoute = { value: from };
  let leave = () => {};
  const mounted = new AbortController();
  const epoch = { value: 1 };
  let unmount = () => {};
  let callback;
  let observing = false;
  let signal;
  let pushes = 0;
  const page = cockpit({
    activityId: "event-10",
    activityListPath: "/activities",
    route: { query: { view: "formal" } },
    activityListQuery: query => query,
    activityListState: () => state,
    recentSessionEpoch: epoch,
    pageRoot: { value: root },
    onBeforeRouteLeave: fn => (leave = fn),
    useEventListener: (element, events, listener) => {
      for (const name of events)
        scroller.addEventListener(name, listener, { signal: mounted.signal });
    },
    onBeforeUnmount: fn => {
      unmount = () => {
        fn();
        mounted.abort();
      };
    },
    document,
    router: {
      options: { history },
      currentRoute,
      async push(target) {
        pushes++;
        const failure = await navigate(target);
        if (failure) return failure;
        currentRoute.value = target;
        unmount();
      }
    },
    AbortController: class extends AbortController {
      constructor() {
        super();
        signal = this.signal;
      }
    },
    MutationObserver: class {
      constructor(fn) {
        callback = fn;
      }
      observe(node, options) {
        assert.equal(node, parent);
        assert.equal(options.childList, true);
        assert.ok(!options.subtree);
        if (failObserve) throw Error("无法观察");
        observing = true;
      }
      disconnect() {
        observing = false;
      }
    }
  });
  return {
    page,
    state,
    root,
    document,
    currentRoute,
    epoch,
    scroller,
    pushes: () => pushes,
    back(change = () => {}) {
      history.state = {
        position: 7,
        current: target.fullPath,
        forward: from.fullPath
      };
      state.srvfActivityList = { ...state.srvfActivityList };
      change(history.state, state.srvfActivityList, target);
      leave(target, from);
      return () => {
        currentRoute.value = target;
        unmount();
      };
    },
    unmount: () => unmount(),
    remove() {
      root.parentElement = null;
      root.isConnected = false;
      if (observing) callback();
    },
    checkReleased() {
      assert.equal(observing, false);
      assert.ok(!signal || signal.aborted);
    }
  };
}

test("页尾返回在详情移除时清掉残留，不改原列表 14px 偏移", async () => {
  const ctx = footerCase();
  const first = ctx.page.footer();
  assert.equal(ctx.scroller.scrollTop, 1655);
  await first;
  assert.equal(ctx.scroller.scrollTop, 1655);
  ctx.scroller.scrollTop = 87;
  ctx.remove();
  assert.equal(ctx.scroller.scrollTop, 0);
  assert.equal(ctx.state.srvfActivityList.scrollTop, "14");
  ctx.checkReleased();
  ctx.scroller.scrollTop = 14;
  ctx.remove();
  assert.equal(ctx.scroller.scrollTop, 14);
});

test("重复页尾返回只导航一次，移除后解除监听", async () => {
  const ctx = footerCase();
  await Promise.all([ctx.page.footer(), ctx.page.footer()]);
  assert.equal(ctx.pushes(), 1);
  ctx.remove();
  ctx.checkReleased();
});

test("滚动、触摸、指针、键盘及新焦点接手即退出", async () => {
  for (const type of [
    "scroll",
    "touchstart",
    "touchmove",
    "wheel",
    "pointerdown",
    "keydown",
    "focusin"
  ]) {
    const ctx = footerCase();
    await ctx.page.footer();
    ctx.scroller.dispatchEvent(new Event(type));
    ctx.checkReleased();
    ctx.remove();
    assert.equal(ctx.scroller.scrollTop, 1655, type);
  }
});

test("切号、改道、焦点已落位或页面失联均不清滚动", async () => {
  for (const change of [
    ctx => ctx.epoch.value++,
    ctx => (ctx.state.srvfActivityList.account = "other"),
    ctx => (ctx.currentRoute.value = { path: "/elsewhere" }),
    ctx => (ctx.document.activeElement = {}),
    ctx => (ctx.scroller.isConnected = false)
  ]) {
    const ctx = footerCase();
    await ctx.page.footer();
    change(ctx);
    ctx.remove();
    assert.equal(ctx.scroller.scrollTop, 1655);
    ctx.checkReleased();
  }
});

test("离开取消、异常和页首或无来源卸载不清详情位置", async () => {
  const cancelled = footerCase(() => ({ type: "aborted" }));
  await cancelled.page.footer();
  cancelled.checkReleased();
  const rejected = footerCase(() => Promise.reject(Error("中止")));
  await assert.rejects(rejected.page.footer(), /中止/);
  rejected.checkReleased();
  const header = footerCase();
  await header.page.returnToList();
  const back = footerCase();
  back.unmount();
  for (const ctx of [cancelled, rejected, header, back]) {
    ctx.remove();
    ctx.checkReleased();
    assert.equal(ctx.scroller.scrollTop, 1655);
  }
});

test("中途接手、改道、同步移除与观察失败不残留监听", async () => {
  const early = footerCase();
  const pending = early.page.footer();
  early.scroller.dispatchEvent(new Event("wheel"));
  await pending;
  const redirect = footerCase(target => {
    target.redirectedFrom = { path: "/elsewhere" };
  });
  await redirect.page.footer();
  const immediate = footerCase(() => immediate.remove());
  await immediate.page.footer();
  const broken = footerCase(undefined, true);
  await assert.rejects(broken.page.footer(), /无法观察/);
  for (const ctx of [early, redirect, immediate, broken]) {
    ctx.checkReleased();
    ctx.remove();
    assert.equal(ctx.scroller.scrollTop, 1655);
  }
});

test("紧邻后退只在旧页移除时清掉 87px 残留，保留原行位置", () => {
  const ctx = footerCase();
  ctx.scroller.scrollTop = 991;
  const finish = ctx.back();
  finish();
  assert.equal(ctx.scroller.scrollTop, 991);
  ctx.scroller.scrollTop = 87;
  ctx.remove();
  assert.equal(ctx.scroller.scrollTop, 0);
  assert.equal(ctx.state.srvfActivityList.scrollTop, "14");
  assert.equal(ctx.pushes(), 0);
  ctx.checkReleased();
});

test("前进、跨项、来源不明、条件变化或改道均不清残留", () => {
  for (const change of [
    entry => (entry.position = 9),
    entry => (entry.position = 6),
    entry => delete entry.position,
    entry => delete entry.forward,
    entry => (entry.forward = "/elsewhere"),
    entry => (entry.current = "/elsewhere"),
    (_, saved) => (saved.account = "other"),
    (_, saved) => (saved.focus = "event-11"),
    (_, saved) => (saved.q = "其他"),
    (_, saved) => (saved.page = "3"),
    (_, saved) => (saved.scrollTop = "15"),
    (_, saved) => (saved.position = "2"),
    (_, saved, target) => (target.redirectedFrom = {}),
    (_, saved, target) => (target.fullPath = "/activities?other")
  ]) {
    const ctx = footerCase();
    ctx.back(change)();
    ctx.remove();
    assert.equal(ctx.scroller.scrollTop, 1655);
    ctx.checkReleased();
  }
});

test("后退确认前及退场中均让位给用户，切号和中止不清位置", () => {
  for (const type of [
    "wheel",
    "touchstart",
    "touchmove",
    "keydown",
    "pointerdown",
    "focusin",
    "scroll"
  ]) {
    for (const early of [true, false]) {
      const ctx = footerCase();
      const finish = ctx.back();
      if (!early) finish();
      ctx.scroller.dispatchEvent(new Event(type));
      if (early) finish();
      ctx.remove();
      assert.equal(ctx.scroller.scrollTop, 1655, type);
      ctx.checkReleased();
    }
  }
  for (const act of [
    ctx => ctx.epoch.value++,
    ctx => (ctx.document.activeElement = {}),
    ctx => (ctx.currentRoute.value = { path: "/elsewhere" })
  ]) {
    const ctx = footerCase();
    ctx.back()();
    act(ctx);
    ctx.remove();
    assert.equal(ctx.scroller.scrollTop, 1655);
    ctx.checkReleased();
  }
  const cancelled = footerCase();
  cancelled.back();
  cancelled.unmount();
  cancelled.remove();
  assert.equal(cancelled.scroller.scrollTop, 1655);
  cancelled.checkReleased();
});
