import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate as settle } from "node:timers/promises";
import { test } from "node:test";
import ts from "typescript";
import * as vue from "vue";

const SOURCE = new URL(
  "../src/views/srvf/base-data/dictionaries/",
  import.meta.url
);

function load(path, imports = {}) {
  const source = readFileSync(new URL(path, SOURCE), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;
  const exports = {};
  new Function("require", "exports", js)(name => {
    assert.ok(imports[name], name);
    return imports[name];
  }, exports);
  return exports;
}

const types = ["a", "b"].map(id => ({
  id,
  code: "activity_" + id,
  label: "活动分类 " + id,
  status: "ACTIVE",
  sortOrder: 0
}));
function item(typeId) {
  return {
    typeId,
    id: typeId + "1",
    code: "same",
    label: "培训",
    status: "ACTIVE",
    sortOrder: 1,
    parentId: null,
    children: []
  };
}
function deferred() {
  let resolve;
  const promise = new Promise(done => {
    resolve = done;
  });
  return { promise, resolve };
}
const ok = data => ({ code: 0, data });

async function setup() {
  const epoch = vue.ref(1);
  const denied = vue.reactive(new Set());
  const calls = [];
  const rows = { a: [item("a")], b: [item("b")] };
  const api = {
    getDictTypes: async () => ok({ items: types, total: 2 }),
    getDictItemTree: async ({ typeId }) => ok(structuredClone(rows[typeId])),
    updateDictItem: async (id, body) => {
      calls.push([id, body]);
      return ok({ ...Object.assign(rows[id[0]][0], body) });
    },
    updateDictItemStatus: (id, status) => api.updateDictItem(id, { status })
  };
  const { useDictTypes } = load("./utils/hook.ts", {
    vue,
    "@/api/srvf-dict": api,
    "@/srvf-kit": load("../../../../srvf-kit/composables/fetchAllPages.ts"),
    "@/utils/auth": {
      recentSessionEpoch: epoch,
      isCurrentSessionEpoch: value => value === epoch.value,
      hasPerms: key => !denied.has(key)
    },
    "@/api/srvf-error": { bizErrorMessage: (_, fallback) => fallback },
    "@/utils/message": { message() {} },
    "element-plus": { ElMessageBox: { confirm: async () => true } },
    "@pureadmin/utils": { deviceDetection: () => false },
    "@/components/ReDialog": { addDialog: () => calls.push("dialog") },
    "../type-form.vue": {},
    "../item-form.vue": {}
  });
  const scope = vue.effectScope();
  const page = scope.run(useDictTypes);
  await page.fetchTypes();
  const [a, b] = page.filteredTypeList.value;
  page.selectType(a);
  await settle();
  return { page, api, calls, rows, denied, a, b, scope, epoch };
}

test("同名项从 A 切到 B 读取失败，不能沿用 A 编辑或停用，重读只见 B", async () => {
  const { page, api, calls, b } = await setup();
  const old = page.itemTree.value[0];
  const read = api.getDictItemTree;
  api.getDictItemTree = async () => {
    throw Error("offline");
  };
  page.selectType(b);
  await settle();
  assert.deepEqual(page.itemTree.value, []);
  page.openItemDialog("编辑", old);
  page.handleToggleItemStatus(old);
  await settle();
  assert.equal(page.dialog.value, null);
  assert.deepEqual(calls, []);
  api.getDictItemTree = read;
  await page.fetchItems();
  assert.equal(page.itemTree.value[0].id, "b1");
});

test("A 刷新迟回不能覆盖 B", async () => {
  const { page, api, b } = await setup();
  const { promise, resolve } = deferred();
  const read = api.getDictItemTree;
  api.getDictItemTree = () => promise;
  const late = page.fetchItems();
  api.getDictItemTree = read;
  page.selectType(b);
  await settle();
  resolve(ok([item("a")]));
  await late;
  assert.equal(page.itemTree.value[0].id, "b1");
});

test("B 失败后即使旧行触发编辑或停用也不能打开 A 表单或发出 A 请求", async () => {
  const { page, api, calls, b } = await setup();
  const old = page.itemTree.value[0];
  api.getDictItemTree = async () => ({ code: 1 });
  page.selectType(b);
  await settle();
  page.openItemDialog("编辑", old);
  page.handleToggleItemStatus(old);
  await settle();
  assert.deepEqual(calls, []);
  assert.equal(page.dialog?.value ?? null, null);
});

test("B 树混入 A 子项或返回失败码时整批不可办", async () => {
  const { page, api, b } = await setup();
  api.getDictItemTree = async () =>
    ok([{ ...item("b"), children: [item("a")] }]);
  page.selectType(b);
  await settle();
  assert.deepEqual(page.itemTree.value, []);
  assert.ok(page.itemError.value);
  api.getDictItemTree = async () => ({ code: 1, data: [item("b")] });
  await page.fetchItems();
  assert.ok(page.itemError.value);
  assert.deepEqual(page.itemTree.value, []);
});

test("确认前换分类再返回、撤权再恢复，旧操作都不能提交", async () => {
  const { page, calls, denied, a, b } = await setup();
  page.handleToggleItemStatus(page.itemTree.value[0]);
  const first = page.dialog.value;
  page.selectType(b);
  page.selectType(a);
  await settle();
  await page.submit(first);
  page.openItemDialog("编辑", page.itemTree.value[0]);
  const second = page.dialog.value;
  denied.add("dict.update.item");
  denied.clear();
  await page.submit(second);
  assert.deepEqual(calls, []);
});

test("同类修改连点仅发一次，读回新值再停用", async () => {
  const { page, calls } = await setup();
  page.openItemDialog("编辑", page.itemTree.value[0]);
  const draft = page.dialog.value;
  draft.model.label = "实训";
  await Promise.all([page.submit(draft), page.submit(draft)]);
  assert.deepEqual(calls, [["a1", { label: "实训", sortOrder: 1 }]]);
  assert.equal(page.itemTree.value[0].label, "实训");
  assert.equal(page.receipt.value?.ok, true);
  page.handleToggleItemStatus(page.itemTree.value[0]);
  await page.submit(page.dialog.value);
  assert.deepEqual(calls[1], ["a1", { status: "INACTIVE" }]);
  assert.equal(page.itemTree.value[0].status, "INACTIVE");
  assert.equal(page.receipt.value?.ok, true);
});

test("写入回执错行或读回仍是原值均不能报成功，重读不重发", async () => {
  for (const id of ["a", "b"]) {
    const { page, api, calls } = await setup();
    api.updateDictItemStatus = async (target, status) => {
      calls.push(target);
      return ok({ ...item(id), status });
    };
    page.handleToggleItemStatus(page.itemTree.value[0]);
    await page.submit(page.dialog.value);
    assert.equal(page.receipt.value?.ok, false);
    await page.fetchItems();
    assert.deepEqual(calls, ["a1"]);
  }
});

test("失去条目读取权限后迟回不出行，无权看不到旧表单", async () => {
  const { page, api, denied } = await setup();
  const { promise, resolve } = deferred();
  api.getDictItemTree = () => promise;
  const reading = page.fetchItems();
  denied.add("dict.read.item");
  resolve(ok([item("a")]));
  await reading;
  assert.deepEqual(page.itemTree.value, []);
  assert.equal(page.dialog.value, null);
});

test("提交前同一行已被修改，保留最新值且不写", async () => {
  const { page, rows, calls } = await setup();
  page.openItemDialog("编辑", page.itemTree.value[0]);
  page.dialog.value.model.label = "本地";
  rows.a[0].label = "他人已改";
  await page.submit(page.dialog.value);
  assert.deepEqual(calls, []);
  assert.equal(page.itemTree.value[0].label, "他人已改");
});

test("会话替换或提交前失权，核对迟回不能触发写入", async () => {
  for (const changeSession of [true, false]) {
    const { page, api, calls, denied, epoch } = await setup();
    const wait = deferred();
    api.getDictItemTree = () => wait.promise;
    page.handleToggleItemStatus(page.itemTree.value[0]);
    const sending = page.submit(page.dialog.value);
    await settle();
    if (changeSession) epoch.value++;
    else denied.add("dict.update.item");
    wait.resolve(ok([item("a")]));
    await sending;
    assert.deepEqual(calls, []);
    assert.equal(page.receipt.value, null);
    if (changeSession) assert.deepEqual(page.itemTree.value, []);
  }
});

test("写请求在途退出页面，旧结果不回填", async () => {
  const { page, api, calls } = await setup();
  const wait = deferred();
  api.updateDictItemStatus = id => {
    calls.push(id);
    return wait.promise;
  };
  page.handleToggleItemStatus(page.itemTree.value[0]);
  const sending = page.submit(page.dialog.value);
  await settle();
  page.leave();
  wait.resolve(ok({ ...item("a"), status: "INACTIVE" }));
  await sending;
  assert.deepEqual(calls, ["a1"]);
  assert.equal(page.receipt.value, null);
  assert.deepEqual(page.itemTree.value, []);
});

test("断网丢回执只重读，不自动重发", async () => {
  const { page, api, calls, rows } = await setup();
  api.updateDictItemStatus = async (id, status) => {
    calls.push(id);
    rows.a[0].status = status;
    throw Error("offline");
  };
  page.handleToggleItemStatus(page.itemTree.value[0]);
  await page.submit(page.dialog.value);
  assert.equal(page.receipt.value?.ok, false);
  assert.equal(page.itemTree.value[0].status, "INACTIVE");
  await page.fetchItems();
  assert.deepEqual(calls, ["a1"]);
});

test("新建子项核对所属分类及父级，读取失败不能沿用上次候选", async () => {
  const { page, api, rows, calls } = await setup();
  api.createDictItem = async body => {
    calls.push(body);
    const created = { ...item("a"), ...body, id: "a2" };
    rows.a[0].children.push(created);
    return ok(created);
  };
  page.openItemDialog("新建");
  Object.assign(page.dialog.value.model, {
    code: "child",
    label: "子项",
    parentId: "a1"
  });
  await page.submit(page.dialog.value);
  assert.deepEqual(calls, [
    { typeId: "a", code: "child", label: "子项", parentId: "a1", sortOrder: 0 }
  ]);
  assert.equal(page.receipt.value?.ok, true);
  api.getDictItemTree = async () => ({ code: 1 });
  await page.fetchItems();
  page.openItemDialog("新建");
  assert.equal(page.dialog.value, null);
});

test("分类第二页失败不保留半份列表，重试按编号找回目标", async () => {
  const { page, api } = await setup();
  const read = api.getDictTypes;
  api.getDictTypes = async ({ page }) =>
    page === 1 ? ok({ items: [types[0]], total: 2 }) : { code: 2 };
  await page.fetchTypes();
  assert.ok(page.typeError.value);
  assert.deepEqual(page.filteredTypeList.value, []);
  assert.equal(page.selectedType.value, null);
  api.getDictTypes = read;
  await page.fetchTypes();
  page.typeKeyword.value = "ACTIVITY_A";
  assert.equal(page.filteredTypeList.value.length, 1);
  assert.equal(page.selectedType.value.id, "a");
});

test("只读身份不打开写入窗口，单独删除权仍能删除并核对空树", async () => {
  const { page, api, calls, denied, rows } = await setup();
  const old = page.itemTree.value[0];
  denied.add("dict.update.item");
  denied.add("dict.delete.item");
  page.openItemDialog("编辑", old);
  page.handleToggleItemStatus(old);
  page.handleDeleteItem(old);
  assert.equal(page.dialog.value, null);
  denied.delete("dict.delete.item");
  api.deleteDictItem = async id => {
    calls.push(id);
    rows.a = [];
    return ok(null);
  };
  page.handleDeleteItem(old);
  await page.submit(page.dialog.value);
  assert.deepEqual(calls, ["a1"]);
  assert.equal(page.receipt.value?.ok, true);
  assert.deepEqual(page.itemTree.value, []);
});

test("分类改名沿用原编号与选中项，读回刷新条目", async () => {
  const { page, api, calls, a } = await setup();
  const data = structuredClone(types);
  api.getDictTypes = async () => ok({ items: structuredClone(data), total: 2 });
  api.updateDictType = async (id, fields) => {
    calls.push([id, fields]);
    return ok(Object.assign(data[0], fields));
  };
  page.openTypeDialog("编辑", a);
  page.dialog.value.model.label = "分类新名称";
  await page.submit(page.dialog.value);
  assert.deepEqual(calls, [["a", { label: "分类新名称", sortOrder: 0 }]]);
  assert.equal(page.selectedType.value.label, "分类新名称");
  assert.equal(page.itemTree.value[0].id, "a1");
  assert.equal(page.receipt.value?.ok, true);
});

test("A 的旧失败不能解除 B 的加载，B 正确同名行只提交一次且不改 A", async () => {
  const { page, api, calls, rows, b } = await setup();
  const read = api.getDictItemTree;
  const aWait = deferred();
  const bWait = deferred();
  api.getDictItemTree = ({ typeId }) =>
    typeId === "a" ? aWait.promise : bWait.promise;
  const late = page.fetchItems();
  page.selectType(b);
  aWait.resolve({ code: 1 });
  await late;
  assert.equal(page.itemLoading.value, true);
  assert.equal(page.itemError.value, "");
  bWait.resolve(ok([item("b")]));
  await settle();
  api.getDictItemTree = read;
  page.handleToggleItemStatus(page.itemTree.value[0]);
  const op = page.dialog.value;
  await Promise.all([page.submit(op), page.submit(op)]);
  assert.deepEqual(calls, [["b1", { status: "INACTIVE" }]]);
  assert.equal(rows.a[0].status, "ACTIVE");
  assert.equal(page.itemTree.value[0].status, "INACTIVE");
  assert.equal(page.receipt.value?.ok, true);
});
