import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createPinia, defineStore } from "pinia";
import ts from "typescript";

function load(path, imports) {
  const code = ts.transpileModule(
    readFileSync(new URL(path, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    }
  ).outputText;
  const exports = {};
  new Function("require", "exports", code)(key => imports[key], exports);
  return exports;
}

const typePermission = "dict.read.type";
const options = (label = "现用") => ({
  code: 0,
  data: [
    { code: "old", label: "曾用", status: "INACTIVE", sortOrder: 1 },
    { code: "current", label, status: "ACTIVE", sortOrder: 2 },
    { code: "next", label: "后续", status: "ACTIVE", sortOrder: 3 }
  ]
});

function fixture({
  permissions = [],
  global = () => [],
  read = () => options()
} = {}) {
  const calls = [];
  const epoch = { value: 1 };
  const session = { accessToken: "fixture" };
  const api = load("../src/api/srvf-dict.ts", {
    "@/utils/http": {
      http: {
        async request(method, path) {
          calls.push([method, path]);
          return read(path);
        }
      }
    }
  });
  const exports = load("../src/store/modules/srvfDict.ts", {
    pinia: { defineStore },
    "../utils": { store: createPinia() },
    "@/utils/auth": {
      getToken: () => session,
      hasPerms: name => permissions.includes(name),
      recentSessionEpoch: epoch,
      isCurrentSessionEpoch: value => epoch.value === value
    },
    "@/api/srvf-authz": {
      async getMyGlobalPermissions() {
        calls.push("permissions");
        return { code: 0, data: { permissions: await global() } };
      }
    },
    "@/api/srvf-dict": api
  });
  return {
    dict: exports.useSrvfDictStoreHook(),
    canReadTypes: exports.canReadDictionaryTypes,
    calls,
    epoch,
    session
  };
}

test("已登录且无字典权限时按类型去重，停用项只回显，启用项按服务端顺序显示", async () => {
  const { dict, calls } = fixture();
  await dict.ensureTypes(["member_grade", "node_type", "member_grade"]);
  await dict.ensureType("member_grade");
  assert.deepEqual(calls, [
    ["get", "/api/system/v1/dict-options/member_grade"],
    ["get", "/api/system/v1/dict-options/node_type"]
  ]);
  assert.equal(dict.label("member_grade", "old"), "曾用");
  assert.equal(dict.label("member_grade", "unknown"), "unknown");
  assert.equal(dict.label("member_grade", null), "—");
  assert.deepEqual(dict.options("member_grade"), [
    { value: "current", label: "现用" },
    { value: "next", label: "后续" }
  ]);
});

test("仅有部分字典管理权限也能加载完整选项，不额外查询全局授权", async () => {
  const data = Array.from({ length: 105 }, (_, i) => ({
    code: "type-" + i,
    label: "类别" + i,
    status: i === 103 ? "INACTIVE" : "ACTIVE",
    sortOrder: i
  }));
  for (const permissions of [[typePermission], ["dict.read.item"]]) {
    const { dict, calls } = fixture({
      permissions,
      read: () => ({ code: 0, data })
    });
    await dict.ensureTypes(["node_type", "node_type"]);
    assert.deepEqual(calls, [["get", "/api/system/v1/dict-options/node_type"]]);
    assert.equal(dict.label("node_type", "type-103"), "类别103");
    assert.equal(dict.options("node_type").length, 104);
    assert.equal(dict.options("node_type").at(-1).value, "type-104");
  }
});

test("未登录不发请求，登录后将类型编码为单个路径参数", async () => {
  const { dict, calls, epoch, session } = fixture();
  session.accessToken = "";
  await dict.ensureType("a/b");
  assert.deepEqual(calls, []);
  session.accessToken = "new-session";
  epoch.value++;
  await dict.ensureType("a/b");
  assert.deepEqual(calls, [["get", "/api/system/v1/dict-options/a%2Fb"]]);
});

test("访问凭证到期且仍能续签时，字典请求交由现有 HTTP 层处理", async () => {
  const { dict, calls, session } = fixture();
  delete session.accessToken;
  session.refreshToken = "refresh-fixture";
  assert.equal(await dict.ensureType("node_type"), "ready");
  assert.deepEqual(calls, [["get", "/api/system/v1/dict-options/node_type"]]);
  assert.equal(dict.options("node_type").length, 2);
});

test("只剩停用项也能回显，空列表不会重复请求", async () => {
  const { dict, calls } = fixture({
    read: path => ({
      code: 0,
      data: path.endsWith("empty") ? [] : options().data.slice(0, 1)
    })
  });
  assert.equal(await dict.ensureType("node_type"), "empty");
  assert.equal(dict.label("node_type", "old"), "曾用");
  assert.deepEqual(dict.options("node_type"), []);
  await dict.ensureTypes(["empty", "node_type"]);
  await dict.ensureType("empty");
  assert.equal(calls.length, 2);
});

test("未知类型、无权限和网络失败有明确状态，不缓存失败也不回退到管理接口", async () => {
  const failures = [
    { response: { status: 404, data: { code: 12001 } } },
    { response: { status: 403, data: { code: 30100 } } },
    new Error("offline")
  ];
  const { dict, calls } = fixture({
    read: () => {
      if (failures.length) throw failures.shift();
      return options();
    }
  });
  for (const state of ["empty", "forbidden", "failed"]) {
    assert.equal(await dict.ensureType("node_type"), state);
    assert.equal(dict.label("node_type", "old"), "old");
    assert.deepEqual(dict.options("node_type"), []);
  }
  assert.equal(await dict.ensureType("node_type"), "ready");
  assert.equal(dict.label("node_type", "current"), "现用");
  assert.deepEqual(
    calls,
    Array(4).fill(["get", "/api/system/v1/dict-options/node_type"])
  );
});

test("换账号时清空旧标签；迟到的回执不覆盖新数据，也不移除新请求", async () => {
  const slow = Promise.withResolvers();
  const current = Promise.withResolvers();
  let n = 0;
  const { dict, calls, epoch } = fixture({
    read: () => (++n === 1 ? slow.promise : current.promise)
  });
  const first = dict.ensureType("member_grade");
  epoch.value++;
  const second = dict.ensureType("member_grade");
  slow.resolve(options("以前"));
  await first;
  assert.deepEqual(dict.options("member_grade"), []);
  const duplicate = dict.ensureType("member_grade");
  current.resolve(options("现在"));
  await Promise.all([second, duplicate]);
  assert.equal(calls.length, 2);
  assert.equal(dict.label("member_grade", "current"), "现在");
  epoch.value++;
  assert.equal(dict.label("member_grade", "current"), "current");
  assert.deepEqual(dict.options("member_grade"), []);
});

test("工作台选项管理仍要求全局类型读权限，组织内授权不能代替", async () => {
  const none = fixture();
  assert.equal(await none.canReadTypes(), false);
  assert.deepEqual(none.calls, []);
  const scoped = fixture({ permissions: [typePermission] });
  assert.equal(await scoped.canReadTypes(), false);
  const full = fixture({
    permissions: [typePermission],
    global: () => [typePermission]
  });
  assert.deepEqual(
    await Promise.all([full.canReadTypes(), full.canReadTypes()]),
    [true, true]
  );
  assert.deepEqual(full.calls, ["permissions"]);
});

test("全局授权查询失败可以重试，换账号时丢弃旧回执", async () => {
  const slow = Promise.withResolvers();
  let attempt = 0;
  const { canReadTypes, epoch } = fixture({
    permissions: [typePermission],
    global: () => {
      if (++attempt === 1) throw new Error("offline");
      return slow.promise;
    }
  });
  await assert.rejects(canReadTypes(), /offline/);
  const old = canReadTypes();
  epoch.value++;
  slow.resolve([typePermission]);
  assert.equal(await old, false);
});

for (const [domain, type] of [
  ["members-domain/members", "member_grade"],
  ["base-data/organizations", "node_type"]
]) {
  test(domain + " 下拉复用只读选项，不查管理接口", () => {
    const hook = readFileSync(
      new URL(`../src/views/srvf/${domain}/utils/hook.ts`, import.meta.url),
      "utf8"
    );
    assert.doesNotMatch(
      hook,
      /getDictTypes|getDictItems|dict\.read\.(type|item)/
    );
    assert.ok(hook.includes(`dict.ensureType("${type}")`));
    assert.ok(hook.includes(`dict.options("${type}")`));
  });
}
