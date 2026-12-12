import test from "node:test";
import assert from "node:assert/strict";
import {
  principalSearch,
  collectOrganizationNames,
  organizationScopeLabel,
  organizationScopeActionBlockReason
} from "../src/views/srvf/org-hr/role-bindings/utils/role-binding-view.ts";

test("主体搜索使用后端主体查询字段并剔除空白", () => {
  assert.deepEqual(principalSearch("  23074  "), { principalQ: "23074" });
  assert.deepEqual(principalSearch("   "), {});
});

test("组织名称未知时阻止操作，名称可读时恢复；非组织范围不受影响", () => {
  const names = new Map([
    ["visible", "一队"],
    ["inactive", "已停用组织"]
  ]);
  assert.match(
    organizationScopeActionBlockReason("ORGANIZATION", "visible", true, names),
    /读取中.*不可操作/
  );
  for (const scope of ["ORGANIZATION", "ORGANIZATION_TREE"]) {
    for (const missing of [null, "", "deleted", "not-authorized"]) {
      assert.match(
        organizationScopeActionBlockReason(scope, missing, false, names),
        /无法确认组织范围.*不可操作/
      );
    }
    assert.equal(
      organizationScopeActionBlockReason(scope, "visible", false, names),
      null
    );
    assert.equal(
      organizationScopeActionBlockReason(scope, "inactive", false, names),
      null
    );
  }
  for (const scope of ["GLOBAL", "ACTIVITY", "RESOURCE"]) {
    assert.equal(
      organizationScopeActionBlockReason(scope, null, false, names),
      null
    );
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
    "指定组织：组织119"
  );
  assert.equal(
    organizationScopeLabel("ORGANIZATION_TREE", "root", false, names),
    "组织+下级：总队"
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
    "指定组织：组织名称不可用"
  );
  assert.equal(
    organizationScopeLabel("ORGANIZATION", null, false, names),
    "指定组织：未提供组织"
  );
  assert.equal(organizationScopeLabel("ACTIVITY", "org-1", false, names), null);
});
