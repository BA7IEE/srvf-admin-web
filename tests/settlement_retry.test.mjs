import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import * as vue from "vue";
import ts from "typescript";
import { createAdminClient } from "../.generated/admin/client.ts";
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
function mount(stage, outcome) {
  const calls = [];
  const row = {
    settlementVersionId: "v1",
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
          settlementVersionId: "v1",
          stageCode: stage,
          actionCode: action,
          versionStatusAfter:
            action === "return"
              ? "returned"
              : stage === "first"
                ? "submitted"
                : "approved"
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
    "reviewerId,selected,detail,drawerOpen,dialogOpen,note,pending,decisionError,startDecision,decide,receipt,rows";
  const vm = execute(setup + "\nexport {" + exposed + "};", {
    vue: { ...vue, onMounted: () => {} },
    "element-plus": {},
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
        assert.deepEqual(
          calls.map(call => call.method),
          ["post", "get"]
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
test("提示清楚区分只读刷新和重试审核", () => {
  assert.doesNotMatch(sfc, /查询本次(操作)?回执/);
  assert.match(sfc, /关闭并刷新列表/);
  assert.match(sfc, /重试退回/);
  assert.match(sfc, /重试通过/);
});
