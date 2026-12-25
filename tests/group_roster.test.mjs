import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { createAdminClient } from "../.generated/admin/client.ts";
import { computed, reactive, ref, watch } from "vue";
import * as roster from "../src/views/srvf/members-domain/members/utils/roster.ts";
import { parse } from "vue/compiler-sfc";

const read = name =>
  readFileSync(
    new URL(
      "../src/views/srvf/members-domain/members/" + name + ".vue",
      import.meta.url
    ),
    "utf8"
  );
function setup(
  name,
  keys,
  props,
  api,
  supervised = { options: async () => ({ data: [] }) }
) {
  const code = parse(read(name)).descriptor.scriptSetup.content;
  const body = ts.transpileModule(code + "\nexport {" + keys + "};", {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;
  const epoch = ref(1);
  const events = [];
  const hooks = {};
  const doc = new EventTarget();
  const win = new EventTarget();
  const dataList = ref([{ memberNo: "0012" }, { memberNo: "0021" }]);
  const loading = ref(false);
  let fetch;
  const imports = {
    vue: {
      ref,
      computed,
      watch,
      onMounted: fn => (hooks.mounted = fn),
      onBeforeUnmount: fn => (hooks.unmount = fn),
      onActivated: fn => (hooks.activate = fn),
      onDeactivated: fn => (hooks.deactivate = fn)
    },
    "vue-router": {
      onBeforeRouteLeave: fn => (hooks.leave = fn),
      onBeforeRouteUpdate: fn => (hooks.changeRoute = fn)
    },
    "./utils/roster": roster,
    "@/api/srvf-group-roster": {
      groupRoster: api,
      supervisedRoster: supervised
    },
    "@/api/srvf-error": { bizErrorMessage: (_, msg) => msg },
    "@/utils/auth": {
      recentSessionEpoch: epoch,
      isCurrentSessionEpoch: version => version === epoch.value
    },
    "@/srvf-kit": {
      useSrvfList: opts => {
        assert.equal(opts.clearRowsOnLoad, true);
        fetch = opts.fetch;
        return {
          pagination: { total: 7 },
          loadFailed: ref(true),
          dataList,
          loading,
          onSearch: () => {}
        };
      }
    }
  };
  const state = {};
  new Function(
    "exports",
    "require",
    "defineProps",
    "defineEmits",
    "window",
    "document",
    body
  )(
    state,
    key => imports[key],
    () => reactive(props),
    () =>
      (...args) =>
        events.push(args),
    win,
    doc
  );
  return {
    state,
    events,
    fetch,
    epoch,
    hooks,
    win,
    doc,
    dataList,
    loading,
    props: reactive(props)
  };
}
const a = { groupId: "a", departmentName: "甲部", groupName: "通信组" };
const b = { ...a, groupId: "b" };
const scope = {
  organizationId: "a",
  organizationName: "甲部",
  includeDescendants: true
};
const [first, second, supervised] = roster.rosterChoices([a, b], [scope]);
const mount = (options, scopes, canReadMembers = false) =>
  setup(
    "MemberGroupRoster",
    "start,stop,refresh,current,choices,show,denied,error,notice,selected,contactEnabled,switchLabel,contactDenied,selectRoster,changeMode",
    { canReadMembers },
    { options },
    scopes && { options: scopes }
  );
const tick = () => new Promise(resolve => setImmediate(resolve));

test("名册进入、离开和重查任职时不接纳迟到的旧名单选项", async () => {
  let send;
  const { state, events } = mount(
    () =>
      new Promise(resolve => {
        send = resolve;
      })
  );
  state.start();
  const old = send;
  const next = state.refresh();
  send({ data: [b] });
  await next;
  old({ data: [a] });
  await tick();
  assert.equal(state.current.value.id, "b");
  assert.deepEqual(events, [["showMembers", false]]);
  const late = state.refresh();
  state.stop();
  send({ data: [a] });
  await late;
  assert.equal(state.current.value, undefined);
});
test("只有当前组失权才能撤下当前视图，重查空范围不展示组名", async () => {
  let groups = [a, b];
  const { state } = mount(async () => ({ data: groups }));
  state.start();
  await tick();
  state.denied(second.key);
  assert.equal(state.current.value.id, "a");
  state.denied(first.key);
  assert.equal(state.choices.value.length, 0);
  assert.match(state.error.value, /不可查看/);
  groups = [];
  await state.refresh();
  assert.equal(state.current.value, undefined);
  state.stop();
});
test("换会话时撤下所有选项，不沿用旧的组 ID", async () => {
  const { state, epoch } = mount(async () => ({ data: [a] }));
  state.start();
  await tick();
  epoch.value++;
  await tick();
  assert.equal(state.current.value, undefined);
  assert.equal(state.choices.value.length, 0);
});
test("只读表格只含五列，同名子组可区分，403清除旧总数并通知父页", async () => {
  const { state, fetch, events } = setup(
    "GroupRosterTable",
    "columns,tablePage",
    { group: first, groups: [first, second], contactEnabled: false },
    {
      list: async (id, query) => {
        assert.equal(id, "a");
        assert.deepEqual(query, { keyword: "0012" });
        throw { response: { status: 403 } };
      }
    }
  );
  assert.deepEqual(
    state.columns.map(c => c.prop),
    ["memberNo", "realName", "gradeLabel", "departmentName", "groupName"]
  );
  assert.equal(state.tablePage.value.total, 0);
  assert.notEqual(first.label, second.label);
  await assert.rejects(fetch({ keyword: "0012" }));
  assert.deepEqual(events, [["denied", first.key]]);
  assert.doesNotMatch(read("GroupRosterTable"), /详情|编辑|导出|审批|任命/);
});

const options = data => async () => ({ code: 0, data });
const reject = status => async () => {
  throw { response: { status, data: { message: "不应展示" } } };
};

test("本组与分管同时可用时，类型和 ID 共同区分名册，原有队员列表仍默认打开", async () => {
  const { state, events } = mount(
    options([a, b]),
    options([
      scope,
      { ...scope, organizationId: "c", includeDescendants: false }
    ]),
    true
  );
  state.start();
  await tick();
  assert.equal(state.show.value, false);
  assert.deepEqual(events, [["showMembers", true]]);
  assert.equal(state.switchLabel.value, "成员名册");
  assert.equal(state.choices.value.length, 4);
  assert.match(first.label, /甲部.*通信组/);
  assert.notEqual(first.key, supervised.key);
  assert.match(supervised.label, /分管.*甲部.*含下级/);
  assert.match(state.choices.value[3].label, /仅本部门/);
  state.selectRoster(supervised.key);
  await state.refresh();
  assert.deepEqual(state.current.value, supervised);
  state.stop();
});

test("只有分管也能进入，号码权限变化后重新核对，撤下已失去的分管范围", async () => {
  let scopes = [scope];
  const { state } = mount(options([]), async () => ({ data: scopes }));
  state.start();
  await tick();
  assert.equal(state.show.value, true);
  assert.equal(state.switchLabel.value, "分管名册");
  assert.deepEqual(state.current.value, supervised);
  scopes = [];
  state.contactDenied(first.key);
  assert.deepEqual(state.current.value, supervised);
  state.contactDenied(supervised.key);
  assert.equal(state.current.value, undefined);
  await tick();
  assert.equal(state.choices.value.length, 0);
  assert.equal(state.show.value, false);
  state.stop();
});

test("撤职重查后切到其他合法范围，清除上次查看失败提示，不接受旧范围的迟到通知", async () => {
  let groups = [a, b];
  const { state } = mount(async () => ({ data: groups }), options([scope]));
  state.start();
  await tick();
  groups = [b];
  state.contactDenied(first.key);
  await tick();
  assert.equal(state.current.value.key, second.key);
  assert.match(state.notice.value, /上次请求/);
  state.selectRoster(first.key);
  assert.equal(state.current.value.key, second.key);
  assert.match(state.notice.value, /上次请求/);
  state.selectRoster(supervised.key);
  assert.equal(state.current.value.key, supervised.key);
  assert.equal(state.notice.value, "");
  state.contactDenied(first.key);
  assert.equal(state.notice.value, "");
  state.stop();
});

test("切换名册或返回名单仅清除上次电话提示，仍提示另一名册暂时不可用", async () => {
  const { state } = mount(options([a, b]), reject(503), true);
  state.start();
  await tick();
  state.changeMode(true);
  state.contactDenied(first.key);
  await tick();
  assert.match(state.notice.value, /上次请求/);
  state.selectRoster(second.key);
  assert.match(state.notice.value, /部分名册/);
  state.contactDenied(second.key);
  await tick();
  state.changeMode(false);
  state.changeMode(true);
  assert.match(state.notice.value, /部分名册/);
  state.stop();
});

test("旧后端 404 仍保留原五字段本组名册，部分不可用保留另一名册，会话失效全部撤下", async () => {
  const legacy = mount(options([a]), reject(404)).state;
  legacy.start();
  await tick();
  assert.equal(legacy.current.value.key, first.key);
  assert.equal(legacy.contactEnabled.value, false);
  assert.equal(legacy.notice.value, "");
  legacy.stop();

  const partial = mount(reject(403), options([scope])).state;
  partial.start();
  await tick();
  assert.deepEqual(partial.current.value, supervised);
  assert.match(partial.notice.value, /部分名册/);
  partial.stop();

  const expired = mount(options([a]), reject(401)).state;
  expired.start();
  await tick();
  assert.equal(expired.current.value, undefined);
  assert.match(expired.error.value, /无法核对/);
  expired.stop();
});

function mountTable(group, contact, enabled = true) {
  const list = async () => ({ code: 0, data: { items: [] } });
  const table = setup(
    "GroupRosterTable",
    "columns,viewContact,contact,clearContact,select,refresh,keyword",
    { group, groups: [first, second, supervised], contactEnabled: enabled },
    { list, contact: (...args) => contact("group", ...args) },
    { list, contact: (...args) => contact("supervised", ...args) }
  );
  table.hooks.mounted();
  return table;
}

const visible = { code: 0, data: { mobile: "00000000000" } };

test("仅主动查看本页一人，保留编号前导零，号码不进入五字段列表或通知", async () => {
  for (const choice of [first, supervised]) {
    const calls = [];
    const { state, hooks, dataList, loading, events } = mountTable(
      choice,
      async (...args) => {
        calls.push(args);
        return visible;
      }
    );
    try {
      assert.equal(state.contact.value, undefined);
      assert.equal(state.columns.at(-1).slot, "contact");
      assert.equal(state.columns.filter(c => c.prop).length, 5);
      await state.viewContact("0019");
      loading.value = true;
      await state.viewContact("0012");
      loading.value = false;
      assert.equal(calls.length, 0);
      await state.viewContact("0012");
      assert.deepEqual(calls, [[choice.kind, choice.id, { memberNo: "0012" }]]);
      assert.deepEqual(state.contact.value, {
        memberNo: "0012",
        status: "visible",
        mobile: visible.data.mobile
      });
      assert.deepEqual(dataList.value, [
        { memberNo: "0012" },
        { memberNo: "0021" }
      ]);
      assert.deepEqual(events, []);
      state.clearContact();
      assert.equal(state.contact.value, undefined);
    } finally {
      hooks.unmount();
    }
  }
});

test("兼容窗口禁用电话时不发请求，号码不会进入链接、缓存、日志或剪贴板", async () => {
  const calls = [];
  const { state, hooks } = mountTable(
    first,
    (...args) => calls.push(args),
    false
  );
  await state.viewContact("0012");
  assert.deepEqual(calls, []);
  hooks.unmount();
  const utils = readFileSync(
    new URL(
      "../src/views/srvf/members-domain/members/utils/roster.ts",
      import.meta.url
    ),
    "utf8"
  );
  assert.doesNotMatch(
    utils + read("GroupRosterTable"),
    /console\.|tel:|clipboard|localStorage|sessionStorage|\.message\b|:href/
  );
});

test("同一人连点只请求一次，快速换人再切回后不接纳旧号码或迟到的拒绝", async () => {
  const pending = [];
  const { state, hooks, events } = mountTable(
    first,
    () => new Promise((resolve, reject) => pending.push({ resolve, reject }))
  );
  try {
    const old = state.viewContact("0012");
    await state.viewContact("0012");
    assert.equal(pending.length, 1);
    const other = state.viewContact("0021");
    const latest = state.viewContact("0012");
    assert.deepEqual(state.contact.value, {
      memberNo: "0012",
      status: "pending"
    });
    pending[2].resolve({ code: 0, data: { mobile: null } });
    await latest;
    pending[1].reject({ response: { status: 403 } });
    pending[0].resolve(visible);
    await Promise.all([other, old]);
    assert.deepEqual(state.contact.value, {
      memberNo: "0012",
      status: "empty"
    });
    assert.deepEqual(events, []);
  } finally {
    hooks.unmount();
  }
});

test("401、403、404 清除号码并请求重查，429、异常响应均不展示服务端原文或旧号码", async () => {
  for (const status of [401, 403, 404, 429, 500, 200]) {
    const { state, hooks, events } = mountTable(
      supervised,
      async (_, __, body) => {
        if (body.memberNo === "0012") return visible;
        if (status === 200) return { code: 0, data: {}, message: "不应展示" };
        return reject(status)();
      }
    );
    try {
      await state.viewContact("0012");
      const next = state.viewContact("0021");
      assert.equal(state.contact.value.mobile, undefined);
      await next;
      if ([401, 403, 404].includes(status)) {
        assert.equal(state.contact.value, undefined);
        assert.deepEqual(events, [["contactDenied", supervised.key]]);
      } else {
        assert.deepEqual(events, []);
        assert.deepEqual(state.contact.value, {
          memberNo: "0021",
          status: status === 429 ? "limited" : "failed"
        });
      }
    } finally {
      hooks.unmount();
    }
  }
});

test("查看满 30 秒自动隐藏，同时丢弃超时后才返回的号码", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  let resolve;
  const { state, hooks } = mountTable(first, async (_, __, body) =>
    body.memberNo === "0012" ? visible : new Promise(done => (resolve = done))
  );
  try {
    await state.viewContact("0012");
    t.mock.timers.tick(29_999);
    assert.equal(state.contact.value.status, "visible");
    t.mock.timers.tick(1);
    assert.equal(state.contact.value, undefined);
    const delayed = state.viewContact("0021");
    t.mock.timers.tick(30_001);
    resolve(visible);
    await delayed;
    assert.equal(state.contact.value, undefined);
  } finally {
    hooks.unmount();
  }
});

test("切范围、筛选、翻页、换会话、页面隐藏、失焦或离开时立即清除并忽略慢返", async () => {
  const operations = [
    t => t.state.clearContact(),
    t => t.state.select(supervised.key),
    t => t.state.refresh(),
    t => (t.props.group = supervised),
    t => (t.state.keyword.value = "新查询"),
    t => t.fetch({ page: 2 }),
    t => t.epoch.value++,
    t => t.hooks.changeRoute(),
    t => t.hooks.leave(),
    t => t.hooks.deactivate(),
    t => t.hooks.unmount(),
    t => t.win.dispatchEvent(new Event("blur")),
    t => t.win.dispatchEvent(new Event("pagehide")),
    t => {
      t.doc.hidden = true;
      t.doc.dispatchEvent(new Event("visibilitychange"));
    }
  ];
  for (const change of operations) {
    let resolve;
    const t = mountTable(first, () => new Promise(done => (resolve = done)));
    try {
      const pending = t.state.viewContact("0012");
      assert.equal(t.state.contact.value.status, "pending");
      change(t);
      assert.equal(t.state.contact.value, undefined, String(change));
      resolve(visible);
      await pending;
      assert.equal(t.state.contact.value, undefined, String(change));
    } finally {
      t.hooks.unmount();
    }
  }
});

test("真实生成客户端通过既有传输层按范围读列表，仅查电话时 POST 编号", async () => {
  const code = readFileSync(
    new URL("../src/api/srvf-group-roster.ts", import.meta.url),
    "utf8"
  );
  const body = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;
  const calls = [];
  const api = {};
  const imports = {
    "@/utils/http": { http: { request: async (...args) => calls.push(args) } },
    "../../.generated/admin/client": { createAdminClient }
  };
  new Function("exports", "require", body)(api, key => imports[key]);
  for (const [client, segment] of [
    [api.groupRoster, "group-rosters"],
    [api.supervisedRoster, "supervised-rosters"]
  ]) {
    const path = "/api/admin/v1/" + segment;
    const query = { keyword: "0012", page: 1, pageSize: 20 };
    const data = { memberNo: "0012" };
    await client.options();
    await client.list("a", query);
    await client.contact("a", data);
    assert.deepEqual(calls.splice(0), [
      ["get", path, { params: undefined }],
      ["get", path + "/a/members", { params: query }],
      ["post", path + "/a/contact", { data }]
    ]);
  }
});
