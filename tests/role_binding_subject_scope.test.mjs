import test from "node:test";
import assert from "node:assert/strict";
import {
  principalSearch,
  collectOrganizationNames,
  organizationScopeLabel,
  organizationScopeActionBlockReason,
  organizationScopeNotice,
  organizationOptionLabel
} from "../src/views/srvf/org-hr/role-bindings/utils/role-binding-view.ts";

test("主体搜索使用后端主体查询字段并剔除空白", () => {
  assert.deepEqual(principalSearch("  23074  "), { principalQ: "23074" });
  assert.deepEqual(principalSearch("   "), {});
});

test("仅组织标识缺失或名称读取中阻止操作，名称不可读时提示核对标识", () => {
  const names = new Map([
    ["visible", "一队"],
    ["inactive", "已停用组织"]
  ]);
  assert.match(
    organizationScopeActionBlockReason("ORGANIZATION", "visible", true),
    /读取中.*不可操作/
  );
  for (const scope of ["ORGANIZATION", "ORGANIZATION_TREE"]) {
    for (const missing of [null, "", " "]) {
      assert.match(
        organizationScopeActionBlockReason(scope, missing, false),
        /缺少组织标识.*不可操作/
      );
    }
    for (const unknown of ["deleted", "not-authorized"]) {
      assert.equal(
        organizationScopeActionBlockReason(scope, unknown, false),
        null
      );
      assert.match(
        organizationScopeNotice(scope, unknown, false, names),
        /核对完整组织标识/
      );
    }
    assert.equal(
      organizationScopeActionBlockReason(scope, "visible", false),
      null
    );
    assert.equal(
      organizationScopeActionBlockReason(scope, "inactive", false),
      null
    );
  }
  for (const scope of ["GLOBAL", "ACTIVITY", "RESOURCE"]) {
    assert.equal(organizationScopeActionBlockReason(scope, null, false), null);
  }
});

test("组织范围显示真实树内名称，不受前 100 个选项限制", () => {
  const children = Array.from({ length: 120 }, (_, i) => ({
    id: `org-${i}`,
    label: `组织${i}`,
    children: []
  }));
  const names = collectOrganizationNames([
    { id: "root", label: "总队", children }
  ]);
  assert.equal(
    organizationScopeLabel("ORGANIZATION", "org-119", false, names),
    "指定组织：总队 / 组织119（组织标识：org-119）"
  );
  assert.equal(
    organizationScopeLabel("ORGANIZATION_TREE", "root", false, names),
    "组织+下级：总队（组织标识：root）"
  );
});

test("组织不可读取或无名称时明确提示，不冒用其他组织", () => {
  const names = new Map();
  assert.equal(
    organizationScopeLabel("ORGANIZATION", "unknown", true, names),
    "指定组织：正在读取组织名称"
  );
  assert.equal(
    organizationScopeLabel("ORGANIZATION", "unknown", false, names),
    "指定组织：组织名称不可用（组织标识：unknown）"
  );
  assert.equal(
    organizationScopeLabel("ORGANIZATION", null, false, names),
    "指定组织：未提供组织"
  );
  assert.equal(organizationScopeLabel("ACTIVITY", "org-1", false, names), null);
});

test("同名组织保留完整层级和不可混淆的组织标识", () => {
  const names = collectOrganizationNames([
    {
      id: "root",
      label: "总队",
      children: [
        { id: "a", label: "一队", children: [] },
        { id: "b", label: "一队", children: [] }
      ]
    }
  ]);
  assert.equal(
    organizationScopeLabel("ORGANIZATION", "a", false, names),
    "指定组织：总队 / 一队（组织标识：a）"
  );
  assert.equal(
    organizationScopeLabel("ORGANIZATION", "b", false, names),
    "指定组织：总队 / 一队（组织标识：b）"
  );
});

test("组织选择项按真实层级和唯一标识区分同名，缺树时不猜层级", () => {
  const names = new Map([
    ["a", "总队 / 合成队"],
    ["b", "总队 / 合成队"]
  ]);
  assert.equal(
    organizationOptionLabel("a", "合成队", names),
    "总队 / 合成队（组织标识：a）"
  );
  assert.equal(
    organizationOptionLabel("b", "合成队", names),
    "总队 / 合成队（组织标识：b）"
  );
  assert.equal(
    organizationOptionLabel("c", "合成队", names),
    "合成队（组织标识：c）"
  );
});
