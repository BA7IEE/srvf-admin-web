import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createPinia, defineStore } from "pinia";
import ts from "typescript";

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
        "@/utils/auth": { hasPerms: name => perms.has(name) },
        "@/api/srvf-dict": {
          async getDictTypes() {
            calls.push("types");
            return { code: 0, data: { items: [{ id: "t", code: "grade" }] } };
          },
          async getDictItems({ typeId }) {
            calls.push(typeId);
            return {
              items: [
                { code: "active", label: "现用", status: "ACTIVE" },
                { code: "old", label: "曾用", status: "INACTIVE" }
              ]
            };
          }
        },
        "@/srvf-kit/composables/fetchAllPages": {
          fetchAllPages: next => next(1, 100)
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
