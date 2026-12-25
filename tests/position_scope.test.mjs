import assert from "node:assert/strict";
import { test } from "node:test";
import {
  establishmentLabel,
  positionOptionsFor,
  positionScopeOptions,
  positionScopePatch
} from "../src/views/srvf/base-data/positions/scope.ts";

test("建制使用原始登记值，同名小组在选择时同时显示上级、组码与建制", () => {
  assert.deepEqual(
    ["formal", "provisional", null, undefined, "ACTIVE"].map(
      establishmentLabel
    ),
    ["正式", "筹建", "未登记", "待核对", "待核对"]
  );
  const groups = ["一部", "二部"].map((name, i) => ({
    id: name,
    name,
    status: "ACTIVE",
    children: [
      {
        id: String(i),
        code: "G" + i,
        name: "保障组",
        nodeTypeCode: "group",
        establishmentStatusCode: i ? "provisional" : "formal",
        status: i ? "INACTIVE" : "ACTIVE",
        children: []
      }
    ]
  }));
  assert.deepEqual(
    positionScopeOptions(groups).filter(row => /^\d/.test(row.id)),
    [
      { id: "0", label: "一部 / 保障组（G0） · 正式", disabled: false },
      { id: "1", label: "二部 / 保障组（G1） · 筹建", disabled: true }
    ]
  );
});

test("只展示通用职务和当前组织可选职务，缺少候选契约时不推断范围", () => {
  const items = [null, "SEC-id", "APD-id", undefined].map(
    applicableOrganizationId => ({ applicableOrganizationId })
  );
  assert.deepEqual(positionOptionsFor(items, ""), []);
  assert.deepEqual(positionOptionsFor(items, "SEC-id"), items.slice(0, 2));
  assert.deepEqual(positionOptionsFor(items, "APD-id"), [items[0], items[2]]);
});

test("范围未变不附送，显式变更或清空须同时提交核对时的值", () => {
  assert.deepEqual(positionScopePatch(undefined, "SEC-id"), {});
  assert.deepEqual(positionScopePatch(null, ""), {});
  assert.deepEqual(positionScopePatch("SEC-id", "SEC-id"), {});
  assert.deepEqual(positionScopePatch("SEC-id", undefined), {
    applicableOrganizationId: null,
    expectedApplicableOrganizationId: "SEC-id"
  });
  assert.deepEqual(positionScopePatch(null, "SEC-id"), {
    applicableOrganizationId: "SEC-id",
    expectedApplicableOrganizationId: null
  });
});
