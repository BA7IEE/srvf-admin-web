import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import ts from "typescript";
import * as vue from "vue";
import { compileScript, parse } from "vue/compiler-sfc";
import * as scope from "../src/views/srvf/org-hr/role-bindings/utils/role-binding-view.ts";

const requireActual = createRequire(import.meta.url);
const file = relative =>
  readFileSync(new URL(relative, import.meta.url), "utf8");
const hookSource = file("../src/views/srvf/org-hr/role-bindings/utils/hook.ts");
const pageSource = file("../src/views/srvf/org-hr/role-bindings/index.vue");
const { descriptor, errors } = parse(pageSource, { filename: "index.vue" });
assert.deepEqual(errors, []);
const compile = input =>
  ts.transpileModule(input, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true
    }
  }).outputText;
const hookCode = compile(hookSource);
const pageCode = compile(
  compileScript(descriptor, { id: "role-test", inlineTemplate: true }).content
);

const renderer = vue.createRenderer({
  createElement: type => ({ type, children: [], props: {} }),
  createText: text => ({ type: "#text", text }),
  createComment: text => ({ type: "#comment", text }),
  setText: (node, text) => {
    node.text = text;
  },
  setElementText: (node, text) => {
    node.children = [{ type: "#text", text }];
  },
  parentNode: node => node.parent,
  nextSibling: () => null,
  insert: (node, parent, anchor) => {
    node.parent = parent;
    const i = parent.children.indexOf(anchor);
    if (i < 0) parent.children.push(node);
    else parent.children.splice(i, 0, node);
  },
  remove: node => {
    const a = node.parent?.children;
    const i = a?.indexOf(node) ?? -1;
    if (i >= 0) a.splice(i, 1);
  },
  patchProp: (node, key, prev, next) => {
    node.props[key] = next;
  }
});
const Button = {
  props: { disabled: Boolean },
  setup:
    (props, { slots, attrs }) =>
    () =>
      vue.h("button", { ...attrs, disabled: props.disabled }, slots.default?.())
};
const Tooltip = {
  setup:
    (_, { slots }) =>
    () =>
      vue.h("div", slots.default?.())
};
function flatten(node) {
  return [node, ...(node.children ?? []).flatMap(flatten)];
}
function text(node) {
  return flatten(node)
    .map(n => n.text ?? "")
    .join("");
}
const tick = async () => {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    await vue.nextTick();
  }
};

function fixture(
  row,
  {
    permissions = [
      "role-binding.read.record",
      "role-binding.update.record",
      "role-binding.delete.record"
    ],
    globalPermissions = permissions,
    pending = false
  } = {}
) {
  const dialogs = [],
    messages = [],
    writes = [];
  const epoch = vue.ref(1);
  const treeRequest = () =>
    pending ? new Promise(() => {}) : Promise.reject(new Error("403"));
  const fakeList = options => {
    const dataList = vue.ref([]);
    const pagination = vue.reactive({ currentPage: 1, pageSize: 10, total: 0 });
    const onSearch = async () => {
      const res = await options.fetch({ page: 1, pageSize: 10 });
      dataList.value = res.data.items;
      options.onLoaded?.(res.data.items, () => true);
    };
    return {
      dataList,
      pagination,
      onSearch,
      loading: vue.ref(false),
      loadFailed: vue.ref(false),
      retryFailedLoad() {},
      onFilterChange() {},
      handleSizeChange() {},
      handleCurrentChange() {}
    };
  };
  const ListPage = {
    props: ["dataList"],
    setup:
      (props, { slots }) =>
      () =>
        vue.h(
          "main",
          props.dataList?.length
            ? [
                slots.buttons?.(),
                slots.scopeType?.({ row: props.dataList[0] }),
                slots.operation?.({ row: props.dataList[0], size: "default" })
              ]
            : []
        )
  };
  const auth = {
    hasPerms: code => permissions.includes(code),
    recentSessionEpoch: epoch,
    isCurrentSessionEpoch: value => value === epoch.value
  };
  const bindingApi = {
    getRoleBindingsPage: async () => ({
      code: 0,
      data: { items: [row], page: 1, pageSize: 10, total: 1 }
    }),
    updateRoleBinding: async (id, body) => {
      writes.push(["update", id, body]);
    },
    deleteRoleBinding: async id => {
      writes.push(["delete", id]);
    },
    createRoleBinding: async () => {},
    previewRoleBinding: async () => {},
    PRINCIPAL_TYPE_LABEL: { USER: "用户" },
    SCOPE_TYPE_LABEL: { ACTIVITY: "活动" },
    BINDING_STATUS_LABEL: {},
    BINDING_STATUS_TAG: {},
    ROLE_BINDING_EFFECTIVE_META: {},
    roleBindingEffectiveState: () => "active",
    roleBindingBizErrorMessage: () => "失败"
  };
  const modules = {
    vue,
    dayjs: requireActual("dayjs"),
    "vue-router": { useRoute: () => ({ query: {} }) },
    "element-plus": {
      ElMessageBox: {
        prompt: message => {
          messages.push(message);
          return Promise.resolve({ value: "备注" });
        },
        confirm: message => {
          messages.push(message);
          return Promise.resolve();
        }
      }
    },
    "@pureadmin/utils": { deviceDetection: () => false },
    "@/utils/message": { message() {} },
    "@/utils/auth": auth,
    "@/store/modules/user": { useUserStoreHook: () => ({ roles: ["USER"] }) },
    "@/views/srvf/menu-access": { globalAllowed: code => globalPermissions.includes(code) },
    "@/components/ReDialog": {
      addDialog(options) {
        dialogs.push(options);
      },
      dialogStore: vue.ref([])
    },
    "@/srvf-kit": {
      useSrvfList: fakeList,
      SrvfListPage: ListPage,
      SrvfStatusTag: {}
    },
    "@/srvf-kit/utils/member-label": { formatVisibleMember: x => x.label },
    "@/api/srvf-role": { getRoleOptions: async () => {} },
    "@/api/srvf-user": { getUserOptions: async () => {} },
    "@/api/srvf-position-assignment": {
      getPositionAssignments: async () => {}
    },
    "@/api/srvf-organization": {
      getOrgOptions: async () => {},
      getOrgTreeOptions: treeRequest
    },
    "@/api/srvf-activity": {
      getActivities: async () => ({
        code: 0,
        data: { items: [], total: 0, pageSize: 100 }
      }),
      getActivityOptions: async () => {}
    },
    "@/api/srvf-role-binding": bindingApi,
    "./role-binding-view": scope,
    "../form.vue": { default: {} },
    "@/components/ReIcon/src/hooks": { useRenderIcon: () => undefined },
    "@/components/ReDrawer": { addDrawer() {} },
    "./authz-explain-drawer.vue": { default: {} },
    "~icons/ep/edit-pen": { default: {} },
    "~icons/ri/add-circle-line": { default: {} },
    "~icons/ep/delete": { default: {} },
    "~icons/ri/compass-3-line": { default: {} }
  };
  function run(code) {
    const exports = {};
    new Function("require", "exports", code)(name => {
      assert.ok(name in modules, name);
      return modules[name];
    }, exports);
    return exports;
  }
  for (const name of ["create-binding", "scope-labels"]) {
    modules["./" + name] = run(
      compile(
        file("../src/views/srvf/org-hr/role-bindings/utils/" + name + ".ts")
      )
    );
  }
  modules["./utils/hook"] = run(hookCode);
  const component = run(pageCode).default;
  const root = { type: "root", children: [] };
  const app = renderer.createApp(component);
  app.component("el-button", Button);
  app.component("el-tooltip", Tooltip);
  app.component("el-tag", Tooltip);
  for (const name of [
    "el-alert",
    "el-input",
    "el-option",
    "el-select",
    "el-checkbox"
  ])
    app.component(name, Tooltip);
  app.mount(root);
  const button = name =>
    flatten(root).find(n => n.type === "button" && text(n).trim() === name);
  return {
    root,
    button,
    messages,
    writes,
    app,
    dialogs,
    bindingBody: modules["./create-binding"].bindingBody
  };
}

const row = {
  id: "binding-1",
  principalType: "USER",
  principal: { type: "USER", username: "sample" },
  role: { displayName: "角色" },
  roleId: "role-1",
  scopeType: "ORGANIZATION",
  scopeOrgId: "full-organization-id",
  scopeInactive: false,
  status: "ACTIVE"
};

function verifyScopeDetails(message) {
  const [description, details] = message.children;
  assert.match(description.children, /组织名称暂不可用/);
  assert.doesNotMatch(description.children, /full-organization-id|binding-1/);
  assert.equal(details.type, "details");
  assert.ok(!details.props?.open);
  assert.equal(details.children[0].children, "技术详情（仅排查用）");
  assert.ok(details.children.some(node => node.children === "组织标识：full-organization-id"));
}
test("组件：组织名称不可读时保留操作权限，完整编号只在折叠详情", async () => {
  const f = fixture(row);
  await tick();
  assert.match(
    text(f.root),
    /组织名称暂不可用/
  );
  for (const name of ["备注", "暂停", "收回"])
    assert.equal(f.button(name).props.disabled, false);
  assert.match(text(f.root), /展开技术详情核对组织编号/);
  f.button("备注").props.onClick();
  f.button("暂停").props.onClick();
  f.button("收回").props.onClick();
  await tick();
  assert.equal(f.messages.length, 3);
  for (const message of f.messages)
    verifyScopeDetails(message);
  assert.deepEqual(
    f.writes.map(x => x[0]),
    ["update", "update", "delete"]
  );
  f.app.unmount();
});

test("组件：无对应操作权限不显示按钮；缺 ID、读取中则禁止操作", async () => {
  const noPermission = fixture(row, {
    permissions: ["role-binding.read.record"]
  });
  await tick();
  assert.equal(noPermission.button("备注"), undefined);
  assert.equal(noPermission.button("收回"), undefined);
  noPermission.app.unmount();
  for (const [item, options] of [
    [{ ...row, scopeOrgId: null }, {}],
    [row, { pending: true }]
  ]) {
    const f = fixture(item, options);
    await tick();
    for (const name of ["备注", "暂停", "收回"])
      assert.equal(f.button(name).props.disabled, true);
    for (const name of ["备注", "暂停", "收回"]) f.button(name).props.onClick();
    await tick();
    assert.equal(f.messages.length, 0);
    assert.equal(f.writes.length, 0);
    f.app.unmount();
  }
});

test("组件：已失效组织仍可按原权限收回，但暂停状态不能恢复", async () => {
  const f = fixture({ ...row, scopeInactive: true, status: "SUSPENDED" });
  await tick();
  assert.equal(f.button("恢复").props.disabled, true);
  assert.equal(f.button("收回").props.disabled, false);
  f.button("收回").props.onClick();
  await tick();
  verifyScopeDetails(f.messages[0]);
  assert.deepEqual(
    f.writes.map(x => x[0]),
    ["delete"]
  );
  f.app.unmount();
});

test("已启用的绑定不等于当前生效，任期外与失效组织分别提示", () => {
  const binding = {};
  const code = compile(file("../src/api/srvf-role-binding.ts"));
  new Function("exports", "require", code)(binding, name => {
    if (name === "@/api/srvf-error") return { bizErrorMessage: () => "授权失败" };
    assert.equal(name, "@/utils/http");
    return {};
  });
  const now = new Date("2026-12-12T04:00:00Z");
  const active = { status: "ACTIVE", startedAt: null, endedAt: null };
  assert.equal(binding.BINDING_STATUS_LABEL.ACTIVE, "已启用");
  assert.equal(binding.roleBindingEffectiveState(active, now), "effective");
  for (const [change, label] of [
    [{ startedAt: "2026-12-13" }, "未生效"],
    [{ endedAt: "2026-12-11" }, "已过期"],
    [{ scopeInactive: true }, "范围已失效"]
  ]) {
    const state = binding.roleBindingEffectiveState(
      { ...active, ...change },
      now
    );
    assert.equal(binding.ROLE_BINDING_EFFECTIVE_META[state].text, label);
  }
});

test("从权限与职务发起授权时，始终绑定已核对的对象，并剔除切换范围前的隐藏值", async () => {
  const f = fixture(row);
  try {
    await tick();
    const stale = {
      principalType: "USER",
      principalId: "old",
      roleId: "r",
      scopeType: "ORGANIZATION",
      scopeOrgId: "o",
      scopeActivityId: "stale",
      scopeResourceType: "old-type",
      scopeResourceId: "old-resource"
    };
    const target = { type: "MEMBER", id: "m", label: "合成测试队员" };
    assert.deepEqual(f.bindingBody(stale, target), {
      principalType: "MEMBER",
      principalId: "m",
      roleId: "r",
      scopeType: "ORGANIZATION",
      scopeOrgId: "o"
    });
    assert.deepEqual(
      f.bindingBody(
        { ...stale, scopeType: "ACTIVITY", scopeActivityId: "a" },
        { ...target, type: "POSITION_ASSIGNMENT", id: "position" }
      ),
      {
        principalType: "POSITION_ASSIGNMENT",
        principalId: "position",
        roleId: "r",
        scopeType: "ACTIVITY",
        scopeActivityId: "a"
      }
    );
    assert.deepEqual(
      f.bindingBody({ ...stale, scopeType: "GLOBAL", principalType: "SYSTEM" }),
      { principalType: "SYSTEM", roleId: "r", scopeType: "GLOBAL" }
    );
    assert.deepEqual(f.writes, []);
  } finally {
    f.app.unmount();
  }
});

test("新建绑定不预填会推迟生效的日期，留空由服务端按创建时刻起算", async () => {
  const f = fixture(row, {
    permissions: ["role-binding.read.record", "role-binding.create.record"]
  });
  try {
    await tick();
    await f.button("新增授权").props.onClick();
    await tick();
    assert.equal(f.dialogs.length, 1);
    const form = f.dialogs[0].props.formInline;
    assert.equal(form.startedAt, "");
    assert.equal(form.endedAt, "");
    assert.deepEqual(f.writes, []);
  } finally {
    f.app.unmount();
  }
});

test("范围授权不等于全局角色绑定写权", async () => {
  const f = fixture(row, {
    permissions: ["role-binding.read.record","role-binding.create.record","role-binding.update.record","role-binding.delete.record"],
    globalPermissions: ["role-binding.read.record"]
  });
  try {
    await tick();
    for (const label of ["新增授权", "备注", "收回"]) assert.equal(Boolean(f.button(label)), false, label);
    assert.deepEqual(f.writes, []);
  } finally {
    f.app.unmount();
  }
});
