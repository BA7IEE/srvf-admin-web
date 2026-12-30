import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import * as vue from "vue";
import { displayTime } from "../src/views/srvf/activities-domain/activities/simple/state.ts";
import ts from "typescript";
import { createAdminClient } from "../.generated/admin/client.ts";
import { forEachVisible } from "../src/srvf-kit/utils/page-reads.ts";
import * as state from "../src/views/srvf/workbench/settlement-review/state.ts";

const read = path =>
  readFileSync(new URL("../" + path, import.meta.url), "utf8");
const sfc = read("src/views/srvf/workbench/settlement-review/index.vue");
function execute(source, imports) {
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

// 运行原组件 setup、API 适配器及生成客户端，只替换网络边界。
function mount(stage, outcome, receiptOverrides = {}) {
  const calls = [];
  const row = {
    settlementVersionId: "v1",
    activityId: "event",
    version: 1,
    reviewStage: stage,
    statusCode: "submitted",
    submittedBy: { id: "organizer" }
  };
  const detail = {
    isCurrentUserFirstReviewer: false,
    version: {
      id: "v1",
      statusCode: "submitted",
      evidenceSealId: "sealed-v1",
      evidenceRevision: 1,
      populationRevision: 2,
      workflowRevision: 3,
      contentHash: "hash-v1"
    }
  };
  const http = {
    async request(method, path, { data }) {
      calls.push({ method, path, data });
      if (method === "get") {
        if (path.endsWith("/review-detail")) return { code: 0, data: detail };
        return { code: 0, data: { items: [], total: 0 } };
      }
      if (calls.length === 1) {
        if (outcome === "bad-receipt")
          return { code: 0, data: { settlementVersionId: "other" } };
        if (outcome === "offline") throw new Error("offline");
        throw { response: { status: 503 } };
      }
      const action = path.endsWith("-return") ? "return" : "approve";
      return {
        code: 0,
        data: {
          replayed: outcome === "already-approved",
          activityId: "event",
          settlementVersion: data.contributionChanges ? 2 : 1,
          runStatusAfter:
            outcome !== "already-approved" && stage === "first"
              ? "pending_final_review"
              : "approved",
          settlementVersionId: data.contributionChanges ? "v2" : "v1",
          stageCode: stage,
          actionCode: action,
          versionStatusAfter:
            outcome === "already-approved"
              ? "approved"
              : action === "return"
                ? "returned"
                : stage === "first"
                  ? "submitted"
                  : "approved",
          ...receiptOverrides
        }
      };
    }
  };
  const client = execute(read("src/api/srvf-settlement-review.ts"), {
    "@/utils/http": { http },
    "../../.generated/admin/client": { createAdminClient }
  });
  const setup = sfc.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1];
  const exposed =
    "reviewerId,selected,detail,drawerOpen,dialogOpen,note,pending,decisionError,startDecision,decide,receipt,rows,editContribution,edits,invalidEdits,openDetail";
  const vm = execute(setup + "\nexport {" + exposed + "};", {
    vue: { ...vue, onMounted: () => {}, onBeforeUnmount: () => {} },
    "vue-router": { useRoute: () => ({ query: {} }) },
    "@/utils/message": { message: () => {} },
    "../utils/todos": { useApprovalTodos: () => ({ refresh: () => {} }) },
    "@/srvf-kit/utils/page-reads": { forEachVisible },
    "@/views/srvf/activities-domain/activities/simple/state": { displayTime },
    "@/api/srvf-error": { bizErrorMessage: (_e, f) => f },
    "@/api/srvf-settlement-review": client,
    "@/utils/auth": { hasPerms: () => true },
    "@/api/user": {},
    "./state": state
  });
  vm.reviewerId.value = "reviewer";
  vm.selected.value = row;
  vm.detail.value = detail;
  vm.rows.value = [row];
  vm.drawerOpen.value = true;
  return { vm, calls };
}

for (const stage of ["first", "final"]) {
  for (const decision of ["approve", "return"]) {
    test(
      stage + " " + decision + " 未收到结果时允许关闭，只重读列表",
      async () => {
        const { vm, calls } = mount(stage, "offline");
        vm.startDecision(decision);
        vm.note.value = "原备注";
        await vm.decide();
        assert.ok(vm.pending.value);
        assert.match(vm.decisionError.value, /重试/);
        assert.match(
          vm.decisionError.value,
          decision === "approve" ? /通过/ : /退回/
        );
        vm.dialogOpen.value = false;
        await vue.nextTick();
        assert.equal(vm.dialogOpen.value, false);
        assert.equal(vm.drawerOpen.value, false);
        assert.equal(vm.selected.value, null);
        assert.equal(vm.pending.value, null);
        await vm.decide();
        // 等待当前页和另外五个状态的只读统计全部返回。
        await new Promise(resolve => setImmediate(resolve));
        assert.ok(
          calls
            .slice(1)
            .every(call => call.path === "/api/admin/v1/attendance-settlements")
        );
        assert.deepEqual(
          calls.map(call => call.method),
          ["post", ...Array(6).fill("get")]
        );
        assert.match(
          calls[0].path,
          new RegExp("/v1/" + stage + "-" + decision + "$")
        );
        assert.equal(vm.rows.value.length, 0);
        assert.equal(vm.receipt.value, null);
      }
    );
    test(
      stage + " " + decision + " 明确重试沿用原操作键，重复点击只发一次",
      async () => {
        const { vm, calls } = mount(stage, "503");
        vm.startDecision(decision);
        vm.note.value = "原备注";
        await vm.decide();
        assert.ok(vm.pending.value);
        assert.equal(vm.receipt.value, null);
        await Promise.all([vm.decide(), vm.decide()]);
        const writes = calls.filter(c => c.method === "post");
        assert.equal(writes.length, 2);
        assert.equal(writes[0].data.note, "原备注");
        assert.ok(writes[0].data.operationKey);
        assert.deepEqual(writes[1], writes[0]);
        assert.deepEqual(vm.receipt.value, { stage, decision });
        assert.equal(vm.dialogOpen.value, false);
        assert.equal(vm.pending.value, null);
      }
    );
  }
}
test("错误版本的回执不算成功，切换单据后不能重发旧操作", async () => {
  const { vm, calls } = mount("final", "bad-receipt");
  vm.startDecision("approve");
  await vm.decide();
  assert.ok(vm.pending.value);
  assert.equal(vm.receipt.value, null);
  vm.selected.value = { ...vm.selected.value, settlementVersionId: "v2" };
  await vm.decide();
  assert.equal(calls.length, 1);
});
// 只改变一个回执字段，其余与成功用例完全相同，避免靠缺字段误过。
for (const [label, overrides] of [
  ["其他单据", { settlementVersionId: "different" }],
  ["其他阶段", { stageCode: "first" }],
  ["其他决定", { actionCode: "return" }]
]) {
  test("终审通过重试收到" + label + "的成功回执时仍需核对", async () => {
    const { vm, calls } = mount("final", "offline", overrides);
    vm.startDecision("approve");
    await vm.decide();
    await vm.decide();
    assert.equal(calls.length, 2);
    assert.equal(calls[0].method, "post");
    assert.ok(calls[0].data.operationKey);
    assert.deepEqual(calls[1], calls[0]);
    assert.equal(vm.receipt.value, null);
    assert.equal(vm.selected.value.settlementVersionId, "v1");
    assert.ok(vm.pending.value);
    assert.match(vm.decisionError.value, /重试/);
  });
}

test("提示清楚区分只读刷新和重试审核", () => {
  assert.doesNotMatch(sfc, /查询本次(操作)?回执/);
  assert.match(sfc, /关闭并刷新列表/);
  assert.match(sfc, /重试退回/);
  assert.match(sfc, /重试通过/);
});

const person = {
  participationIdentityId: "person",
  resultCode: "present",
  member: { label: "队员甲" },
  session: { name: "上午" },
  submittedContributionPoints: "1.00",
  contributionResultState: "ready",
  nativeRecognizedContributionPoints: "1.00"
};
test("首审调整必须有效并说明理由，重试保持原内容，成功后打开新版本", async () => {
  const { vm, calls } = mount("first", "503");
  vm.editContribution(person);
  const edit = vm.edits.value.get("person");
  for (const points of ["1.00", "", "1.123", "-1", "1000", "1e2", "0"]) {
    edit.points = points;
    edit.reason = points === "0" ? "   " : "复核";
    vm.startDecision("approve");
    assert.equal(vm.dialogOpen.value, false);
  }
  edit.reason = " 核对纸质表 ";
  vm.editContribution({
    ...person,
    participationIdentityId: "afternoon",
    contributionResultState: "legacy"
  });
  Object.assign(vm.edits.value.get("afternoon"), {
    points: "0.75",
    reason: "下午场复核"
  });
  vm.startDecision("approve");
  assert.equal(vm.dialogOpen.value, true);
  await vm.decide();
  assert.deepEqual(calls[0].data.contributionChanges, [
    {
      participationIdentityId: "person",
      recognizedContributionPoints: 0,
      reason: "核对纸质表"
    },
    {
      participationIdentityId: "afternoon",
      recognizedContributionPoints: 0.75,
      reason: "下午场复核"
    }
  ]);
  edit.points = "2";
  await vm.decide();
  assert.deepEqual(calls[1], calls[0]);
  assert.equal(vm.selected.value.settlementVersionId, "v2");
  assert.equal(vm.edits.value.size, 0);
  assert.match(calls[2].path, /v2\/review-detail$/);
});
test("终审只对照原值、调整值与理由；缺席、待核算和退回均不发送改分", async () => {
  const final = mount("final", "503");
  final.vm.editContribution(person);
  assert.equal(final.vm.edits.value.size, 0);
  assert.match(
    sfc.replace(/\s+/g, " "),
    /原提交 {{ row.submittedContributionPoints }} → 一审 {{ row.firstReviewContributionPoints }}/
  );
  assert.match(
    sfc.replace(/\s+/g, " "),
    /一审修改理由 · {{ row.firstReviewAdjustmentReason }}/
  );
  const { vm, calls } = mount("first", "503");
  vm.editContribution({ ...person, resultCode: "absent" });
  vm.editContribution({ ...person, contributionResultState: "pending" });
  assert.equal(vm.edits.value.size, 0);
  vm.editContribution(person);
  vm.startDecision("return");
  vm.note.value = "请核实";
  await vm.decide();
  assert.equal("contributionChanges" in calls[0].data, false);
});
test("一审改分回执丢失，重试时终审已通过，刷新新版本而不重复审核", async () => {
  const { vm, calls } = mount("first", "already-approved");
  vm.editContribution(person);
  Object.assign(vm.edits.value.get("person"), {
    points: "1.25",
    reason: "复核"
  });
  vm.startDecision("approve");
  await vm.decide();
  await vm.decide();
  assert.deepEqual(calls[1], calls[0]);
  assert.equal(vm.pending.value, null);
  assert.equal(vm.selected.value.statusCode, "approved");
  assert.equal(vm.selected.value.reviewStage, null);
});
