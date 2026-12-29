import test from "node:test";
import assert from "node:assert/strict";
import { readEvidence } from "../src/views/srvf/activities-domain/activities/checkins/review.ts";
const now = "2026-12-28T16:00:00.000Z";
function response(page, total = 101) {
  return {
    code: 0,
    data: {
      page,
      total,
      pageSize: 100,
      items: Array.from({ length: total }, (_, i) => ({
        id: String(i),
        member: { id: "same" },
        activityId: "a",
        checkInAt: now,
        checkOutAt: i === 100 ? null : now,
        outOfRange: i === 0,
        geoVerified: i !== 100
      })).slice((page - 1) * 100, page * 100)
    }
  };
}
const run = (read, current = () => true) =>
  readEvidence(
    "a",
    (_, q) => read(q.page),
    current,
    () => {}
  );
test("同人多条按凭据计数，跨页合并原因不重复，空结果不推断缺席", async () => {
  const data = await run(page => response(page));
  assert.deepEqual(
    data.flagged.map(r => r.id),
    ["0", "100"]
  );
  assert.equal(data.location, 2);
  assert.equal(data.missing, 1);
  assert.equal(data.total, 101);
  assert.equal((await run(page => response(page, 0))).total, 0);
});
test("总数变化、重复、跨场、断页、失权均不返回部分结果", async () => {
  for (const change of [
    r => r.data.total++,
    r => (r.data.items[0].id = "0"),
    r => (r.data.items[0].activityId = "b"),
    r => (r.data.items = []),
    r => (r.code = 403)
  ]) {
    await assert.rejects(
      run(page => {
        const r = response(page);
        if (page === 2) change(r);
        return r;
      })
    );
  }
  let current = true;
  await assert.rejects(
    run(
      page => {
        current = false;
        return response(page);
      },
      () => current
    )
  );
});
