import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { computed, ref, watch } from "vue";
import { parse } from "vue/compiler-sfc";

const read = name =>
  readFileSync(
    new URL(
      "../src/views/srvf/members-domain/members/" + name + ".vue",
      import.meta.url
    ),
    "utf8"
  );
function setup(name, keys, props, api) {
  const code = parse(read(name)).descriptor.scriptSetup.content;
  const body = ts.transpileModule(code + "\nexport {" + keys + "};", {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;
  const epoch = ref(1);
  const events = [];
  const noop = () => {};
  let fetch;
  const imports = {
    vue: {
      ref,
      computed,
      watch,
      onMounted: noop,
      onBeforeUnmount: noop,
      onActivated: noop,
      onDeactivated: noop
    },
    "@/api/srvf-group-roster": { groupRoster: api },
    "@/api/srvf-error": { bizErrorMessage: (_, msg) => msg },
    "@/utils/auth": { recentSessionEpoch: epoch },
    "@/srvf-kit": {
      useSrvfList: opts => {
        assert.equal(opts.clearRowsOnLoad, true);
        fetch = opts.fetch;
        return { pagination: { total: 7 }, loadFailed: ref(true) };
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
    () => props,
    () =>
      (...args) =>
        events.push(args),
    new EventTarget(),
    new EventTarget()
  );
  return { state, events, fetch, epoch };
}
const a = { groupId: "a", departmentName: "甲部", groupName: "通信组" };
const b = { ...a, groupId: "b" };
const mount = options =>
  setup(
    "MemberGroupRoster",
    "start,stop,refresh,current,choices,show,denied,error",
    { canReadMembers: false },
    { options }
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
  assert.equal(state.current.value.groupId, "b");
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
  state.denied("b");
  assert.equal(state.current.value.groupId, "a");
  state.denied("a");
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
    "columns,label,tablePage",
    { group: a, groups: [a, b] },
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
  assert.notEqual(state.label(a), state.label(b));
  await assert.rejects(fetch({ keyword: "0012" }));
  assert.deepEqual(events, [["denied", "a"]]);
  assert.doesNotMatch(read("GroupRosterTable"), /详情|编辑|导出|审批|任命/);
});
