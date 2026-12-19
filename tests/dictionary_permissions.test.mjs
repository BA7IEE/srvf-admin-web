import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createPinia, defineStore } from "pinia";
import ts from "typescript";
import { fetchAllPages } from "../src/srvf-kit/composables/fetchAllPages.ts";

const code = ts.transpileModule(
  readFileSync(
    new URL("../src/store/modules/srvfDict.ts", import.meta.url),
    "utf8"
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }
).outputText;

for (const initial of [[], ["dict.read.type"], ["dict.read.item"]]) {
  test(
    "不具备完整字典权限时不请求，不会影响后续有权读取 " +
      (initial[0] ?? "无权限"),
    async () => {
      const calls = [];
      const perms = new Set(initial);
      const imports = {
        pinia: { defineStore },
        "../utils": { store: createPinia() },
        "@/utils/auth": {
          hasPerms: name => perms.has(name),
          recentSessionEpoch: { value: 1 },
          isCurrentSessionEpoch: v => v === 1
        },
        "@/api/srvf-authz": {
          getMyGlobalPermissions: async () => ({
            code: 0,
            data: { permissions: Array.from(perms) }
          })
        },
        "@/api/srvf-dict": {
          async getDictTypes() {
            calls.push("types");
            return { code: 0, data: { items: [{ id: "t", code: "grade" }] } };
          },
          async getDictItems({ typeId }) {
            calls.push(typeId);
            return {
              code: 0,
              data: {
                total: 2,
                items: [
                  { code: "active", label: "现用", status: "ACTIVE" },
                  { code: "old", label: "曾用", status: "INACTIVE" }
                ]
              }
            };
          }
        },
        "@/srvf-kit/composables/fetchAllPages": {
          fetchAllPages
        }
      };
      const exports = {};
      new Function("require", "exports", code)(key => imports[key], exports);
      const dict = exports.useSrvfDictStoreHook();
      await dict.ensureTypes(["grade", "grade"]);
      assert.deepEqual(calls, []);
      assert.equal(dict.byType.grade, undefined);
      assert.equal(dict.label("grade", "active"), "active");
      perms.add("dict.read.type");
      perms.add("dict.read.item");
      await dict.ensureTypes(["grade", "grade"]);
      await dict.ensureType("grade");
      assert.deepEqual(calls, ["types", "t"]);
      assert.equal(dict.label("grade", "old"), "曾用");
      assert.deepEqual(dict.options("grade"), [
        { value: "active", label: "现用" }
      ]);
    }
  );
}

function isolatedDict(readPermissions, readItems) {
  const calls = [];
  const epoch = { value: 1 };
  const imports = {
    pinia: { defineStore },
    "../utils": { store: createPinia() },
    "@/utils/auth": {
      hasPerms: () => true,
      recentSessionEpoch: epoch,
      isCurrentSessionEpoch: value => epoch.value === value
    },
    "@/api/srvf-authz": {
      async getMyGlobalPermissions() {
        calls.push("permissions");
        return { code: 0, data: { permissions: await readPermissions() } };
      }
    },
    "@/api/srvf-dict": {
      async getDictTypes() {
        calls.push("types");
        return {
          code: 0,
          data: { items: [{ code: "member_grade", id: "t" }] }
        };
      },
      async getDictItems() {
        calls.push("items");
        const label = await readItems();
        return {
          code: 0,
          data: { items: [{ code: "g", status: "ACTIVE", label }], total: 1 }
        };
      }
    },
    "@/srvf-kit/composables/fetchAllPages": { fetchAllPages }
  };
  const exports = {};
  new Function("require", "exports", code)(key => imports[key], exports);
  return {
    dict: exports.useSrvfDictStoreHook(),
    canRead: exports.canReadDictionary,
    calls,
    epoch
  };
}

const both = ["dict.read.type", "dict.read.item"];
for (const granted of [[], [both[0]], [both[1]]]) {
  test(
    "组织或任职授权不能代替全局字典权限 " + (granted[0] ?? "两项都缺"),
    async () => {
      const { dict, calls } = isolatedDict(
        () => granted,
        () => "不应读取"
      );
      await Promise.all([
        dict.ensureType("member_grade"),
        dict.ensureType("join_source"),
        dict.ensureType("member_grade")
      ]);
      assert.deepEqual(calls, ["permissions"]);
      assert.equal(dict.label("member_grade", "g"), "g");
      assert.deepEqual(dict.options("member_grade"), []);
      assert.equal(dict.byType.member_grade, undefined);
    }
  );
}
test("全局权限查询和字典加载失败后，下次仍能重试", async () => {
  let fail = true;
  let itemFail = true;
  const { dict, calls } = isolatedDict(
    () => {
      if (fail) throw new Error("offline");
      return both;
    },
    () => {
      if (itemFail) throw new Error("retry");
      return "现用";
    }
  );
  await dict.ensureType("member_grade");
  assert.deepEqual(calls, ["permissions"]);
  fail = false;
  await dict.ensureType("member_grade");
  assert.deepEqual(dict.options("member_grade"), []);
  itemFail = false;
  await dict.ensureType("member_grade");
  assert.equal(dict.label("member_grade", "g"), "现用");
});
test("换账号后不沿用字典或授权，旧请求迟到也不能回填", async () => {
  let release;
  let allowed = both;
  let reads = 0;
  const { dict, calls, epoch } = isolatedDict(
    () => allowed,
    async () => {
      if (++reads === 1) {
        const slow = Promise.withResolvers();
        release = slow.resolve;
        return slow.promise;
      }
      return "当前账号";
    }
  );
  const old = dict.ensureType("member_grade");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof release, "function");
  epoch.value++;
  const current = dict.ensureType("member_grade");
  await new Promise(resolve => setImmediate(resolve));
  release("上一账号");
  await current;
  await old;
  assert.equal(dict.label("member_grade", "g"), "当前账号");
  epoch.value++;
  allowed = [];
  assert.equal(dict.label("member_grade", "g"), "g");
  assert.deepEqual(dict.options("member_grade"), []);
  await dict.ensureType("member_grade");
  assert.equal(calls.filter(v => v === "items").length, 2);
  assert.equal(calls.at(-1), "permissions");
});
test("队员等级筛选和表单复用已判权的字典入口", () => {
  const hook = readFileSync(
    new URL(
      "../src/views/srvf/members-domain/members/utils/hook.ts",
      import.meta.url
    ),
    "utf8"
  );
  assert.doesNotMatch(hook, /getDictTypes|getDictItems/);
  assert.match(hook, /dict\.ensureType\("member_grade"\)/);
  assert.match(hook, /dict\.options\("member_grade"\)/);
});

test("工作台只需要全局类型权限，不能用组织内的同名权限", async () => {
  const scoped = isolatedDict(
    () => [],
    () => ""
  );
  assert.equal(await scoped.canRead("type"), false);
  const types = isolatedDict(
    () => ["dict.read.type"],
    () => ""
  );
  assert.deepEqual(
    await Promise.all([types.canRead("type"), types.canRead("options")]),
    [true, false]
  );
  assert.deepEqual(types.calls, ["permissions"]);
  const full = isolatedDict(
    () => both,
    () => ""
  );
  assert.equal(await full.canRead("options"), true);
});
test("换账号后，旧的全局授权回执不触发字典请求", async () => {
  const slow = Promise.withResolvers();
  const { epoch, dict, calls } = isolatedDict(
    () => slow.promise,
    () => "旧值"
  );
  const old = dict.ensureType("member_grade");
  epoch.value++;
  slow.resolve(both);
  await old;
  assert.deepEqual(calls, ["permissions"]);
  assert.deepEqual(dict.options("member_grade"), []);
});
