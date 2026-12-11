import assert from "node:assert/strict";
import test from "node:test";
import { useCertificateWorkbenchStatistics } from "../src/views/srvf/members-domain/certificates-workbench/utils/statistics.ts";

function counts(verified) {
  return {
    pending: 0,
    verified,
    expired: 0,
    rejected: 0,
    expiringWithin60Days: 0,
    permanent: 0
  };
}

test("统计失败不显示假零，重试使用上次已提交的筛选", async () => {
  const appliedFilters = [];
  const model = useCertificateWorkbenchStatistics(async params => {
    appliedFilters.push(params);
    if (appliedFilters.length === 1) throw new Error("network disconnected");
    return { code: 0, data: counts(1) };
  });
  const filters = { q: "已查询" };

  const request = model.requestStats(filters);
  assert.equal(model.statsLoading.value, true);
  await request;
  assert.equal(model.stats.value, null);
  assert.equal(model.statsFailed.value, true);
  assert.equal(model.statsLoading.value, false);

  filters.q = "未提交的输入";
  await model.retryStats();
  assert.deepEqual(appliedFilters, [{ q: "已查询" }, { q: "已查询" }]);
  assert.deepEqual(model.stats.value, counts(1));
  assert.equal(model.statsFailed.value, false);
});

test("旧成功回包不能覆盖更新后的统计", async () => {
  let resolveOld;
  const old = new Promise(resolve => {
    resolveOld = resolve;
  });
  const model = useCertificateWorkbenchStatistics(params =>
    params.q === "旧条件" ? old : Promise.resolve({ code: 0, data: counts(1) })
  );

  const oldRequest = model.requestStats({ q: "旧条件" });
  await model.requestStats({ q: "新条件" });
  resolveOld({ code: 0, data: counts(0) });
  await oldRequest;

  assert.deepEqual(model.stats.value, counts(1));
  assert.equal(model.statsFailed.value, false);
  assert.equal(model.statsLoading.value, false);
});

test("旧失败回包不能结束当前加载或显示旧失败提示", async () => {
  let rejectOld;
  let resolveCurrent;
  const old = new Promise((_, reject) => {
    rejectOld = reject;
  });
  const current = new Promise(resolve => {
    resolveCurrent = resolve;
  });
  const model = useCertificateWorkbenchStatistics(params =>
    params.q === "旧条件" ? old : current
  );

  const oldRequest = model.requestStats({ q: "旧条件" });
  const currentRequest = model.requestStats({ q: "新条件" });
  rejectOld(new Error("old request failed"));
  await oldRequest;
  assert.equal(model.statsFailed.value, false);
  assert.equal(model.statsLoading.value, true);

  resolveCurrent({ code: 0, data: counts(1) });
  await currentRequest;
  assert.deepEqual(model.stats.value, counts(1));
  assert.equal(model.statsLoading.value, false);
});
