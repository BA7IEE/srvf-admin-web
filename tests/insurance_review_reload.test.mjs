import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import * as vue from "vue";
import dayjs from "dayjs";
const source = readFileSync(
  new URL(
    "../src/views/srvf/members-domain/insurances/utils/hook.ts",
    import.meta.url
  ),
  "utf8"
);
const js = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true
  }
}).outputText;
function mount({ review = true, conflict = false } = {}) {
  const reads = [],
    writes = [];
  const lookup = {
    vue,
    dayjs,
    "element-plus": { ElMessageBox: { confirm: async () => true } },
    "@/utils/auth": {
      hasPerms: k =>
        k === "member-insurance.read.other" ||
        (k === "member-insurance.review.record" && review)
    },
    "@/utils/message": { message: () => {} },
    "@/api/srvf-member-insurance": {
      getMemberInsuranceOverview: id =>
        new Promise((resolve, reject) => reads.push({ id, resolve, reject })),
      reviewMemberInsurance: async (...args) => {
        writes.push(args);
        if (conflict) throw { response: { data: { code: 26011 } } };
      },
      memberInsuranceBizErrorMessage: (_, msg) => msg
    }
  };
  const exp = {};
  new Function("exports", "require", js)(exp, k => {
    assert.ok(lookup[k], k);
    return lookup[k];
  });
  const api = exp.useMemberInsurances("member");
  return { api, reads, writes };
}
function load(req, reviewStatusCode = "pending", version = 1) {
  assert.equal(req.id, "member");
  req.resolve({
    code: 0,
    data: {
      summary: { confirmedActiveSelfPurchasedCount: 0 },
      selfPurchased: [{ id: "own", version, reviewStatusCode }],
      teamProvided: []
    }
  });
}
for (const conflict of [false, true])
  test(
    conflict
      ? "旧审查遇到冲突，刷新断网只许重读"
      : "审核成功但刷新断网，只重读不重放",
    async () => {
      const { api, reads, writes } = mount({ conflict });
      const first = api.onSearch();
      load(reads[0]);
      await first;
      const old = api.selfPurchased.value[0];
      const result = api.handleReview(old, "rejected");
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(reads.length, 2);
      reads[1].reject(new Error("offline"));
      await result;
      assert.equal(api.selfPurchased.value.length, 0);
      assert.equal(api.summary.value, null);
      assert.equal(api.loadFailed.value, true);
      assert.equal(api.loading.value, false);
      assert.equal(api.canReviewRow(old), false);
      const fresh = api.onSearch();
      load(reads[2], conflict ? "pending" : "rejected", 2);
      await fresh;
      assert.equal(api.loadFailed.value, false);
      assert.equal(api.selfPurchased.value[0].version, 2);
      assert.equal(api.canReviewRow(api.selfPurchased.value[0]), conflict);
      await api.handleReview(old, "verified");
      assert.deepEqual(writes, [
        ["member", "own", { decision: "rejected", expectedVersion: 1 }]
      ]);
    }
  );
test("旧的成功响应不会覆盖后来一次断网状态", async () => {
  const { api, reads } = mount();
  const first = api.onSearch(),
    last = api.onSearch();
  reads[1].reject(new Error("offline"));
  await last;
  load(reads[0]);
  await first;
  assert.equal(api.loadFailed.value, true);
  assert.equal(api.selfPurchased.value.length, 0);
});
test("保险只读角色可以看，不能审核", async () => {
  const { api, reads, writes } = mount({ review: false });
  const first = api.onSearch();
  load(reads[0]);
  await first;
  assert.equal(api.selfPurchased.value.length, 1);
  await api.handleReview(api.selfPurchased.value[0], "verified");
  assert.equal(writes.length, 0);
});
