import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const api =
  "data:text/javascript," +
  encodeURIComponent(`
export const bizErrorMessage = (_,message)=>message, hasPerms=()=>true, message=()=>{},
 ElMessageBox = {}, downloadByData=()=>{}, MANUAL_THRESHOLD_CODES=['patrol1','patrol2','training'],
 THRESHOLD_LABEL={}, EXPORT_FILTER_LABEL={}, PROMOTE_SKIP_REASON_LABEL={}, getPromotePrecheck=()=>{},
 promoteRecruitmentCycle=()=>{}, exportApplications=()=>{};
export let getCycleStats;
export let batchMarkThreshold;
export function configure(stats,mark) {getCycleStats=stats;batchMarkThreshold=mark}
`);
const hook = registerHooks({
  resolve(specifier, ctx, next) {
    if (
      ctx.parentURL?.endsWith("/cycles/utils/tools-hook.ts") &&
      (specifier.startsWith("@/") ||
        ["element-plus", "@pureadmin/utils"].includes(specifier))
    ) {
      return { url: api, shortCircuit: true };
    }
    return next(specifier, ctx);
  }
});
const { useRecruitmentTools } =
  await import("../src/views/srvf/recruitment-domain/cycles/utils/tools-hook.ts");
const { configure } = await import(api);
hook.deregister();

test("混合批次保留逐行结果并通知名单与统计刷新，提交失败不沿用上次回执", async () => {
  let changes = 0;
  const model = useRecruitmentTools("cycle-1", () => {
    changes++;
  });
  const result = {
    total: 2,
    marked: 1,
    unmatched: 1,
    failed: 0,
    autoAdvanced: 0
  };
  let seen;
  configure(null, async body => {
    seen = body;
    return { code: 0, data: result };
  });
  model.openBatchMark();
  model.batchMarkRawText.value = "T20260001\nT20269876";
  await model.submitBatchMark();
  assert.equal(seen.cycleId, "cycle-1");
  assert.deepEqual(seen.matches, [
    { tempNo: "T20260001" },
    { tempNo: "T20269876" }
  ]);
  assert.deepEqual(model.batchMarkResult.value, result);
  assert.equal(changes, 1);
  configure(null, async () => {
    throw new Error("disconnected");
  });
  await model.submitBatchMark();
  assert.equal(changes, 1);
  assert.equal(model.batchMarkResult.value, null);
  assert.equal(model.batchMarkSubmitting.value, false);
});

test("统计先发后到时以最新结果为准，晚到失败也不会清除成功结果", async () => {
  const model = useRecruitmentTools("cycle-2", () => {});
  for (const failure of [false, true]) {
    const pending = Promise.withResolvers();
    configure(() => pending.promise, null);
    const first = model.loadStats();
    configure(async () => ({ code: 0, data: { promoted: 2 } }), null);
    await model.loadStats();
    assert.equal(model.statsLoading.value, false);
    failure
      ? pending.reject(new Error("late"))
      : pending.resolve({ code: 0, data: { promoted: 1 } });
    await first;
    assert.equal(model.stats.value.promoted, 2);
  }
});

test("轮次统计断线后不保留旧待办数，重新读取可以恢复", async () => {
  const model = useRecruitmentTools("cycle-3", () => {});
  configure(async () => ({ code: 0, data: { promoted: 3 } }), null);
  await model.loadStats();
  assert.equal(model.stats.value.promoted, 3);
  configure(async () => {
    throw new Error("lost");
  }, null);
  await model.loadStats();
  assert.equal(model.stats.value, null);
  assert.equal(model.statsLoading.value, false);
  configure(async () => ({ code: 0, data: { promoted: 4 } }), null);
  await model.loadStats();
  assert.equal(model.stats.value.promoted, 4);
});
