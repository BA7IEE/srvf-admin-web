import test from "node:test";
import assert from "node:assert/strict";
import {
  canIdentify,
  compareApplications,
  checkedPage,
  receiptMatches,
  sameRequest,
  submissionLabel,
  withdrawalJournal,
  withdrawalRejection,
  withdrawalFeedback
} from "../src/views/srvf/activities-domain/activities/submitted/state.ts";

const review = {
  id: "review-example-001",
  activityId: "activity-example-001",
  requestType: "initial",
  requestVersion: 2,
  title: "周末绳索训练",
  submittedAt: "2026-12-30T04:08:03.040Z"
};
const change = {
  ...review,
  id: "review-example-002",
  activityId: "activity-example-002",
  requestType: "change",
  requestVersion: 3,
  title: "梧桐山夜巡备勤"
};
const newer = { ...review, id: "review-example-003", requestVersion: 3 };
const complete = {
  id: review.id,
  activityId: review.activityId,
  requestType: review.requestType,
  requestVersion: review.requestVersion,
  status: "withdrawn"
};
const page = { page: 2, pageSize: 20, total: 21, items: [review] };

test("本人申请使用服务端页数和完整总数，页末移除一条后可回退到上一页", () => {
  assert.deepEqual(checkedPage(page, 2, 20), page);
  const removed = { ...page, items: [], total: 20 };
  assert.deepEqual(checkedPage(removed, 2, 20), removed);
  assert.throws(() => checkedPage(page, 1, 20));
  assert.throws(() => checkedPage(page, 2, 10));
  for (const invalid of [
    null,
    {},
    { ...page, total: 22 },
    { ...page, total: 0 },
    { ...page, total: -1 },
    { ...page, items: null }
  ]) {
    assert.throws(() => checkedPage(invalid, 2, 20));
  }
});

test("错列、重复、无类型或非本人查单字段不能拼成可撤版本", () => {
  for (const bad of [
    { id: "1" },
    { activityId: "" },
    { id: "x".repeat(65) },
    { requestVersion: 0 },
    { requestVersion: 1.2 },
    { requestType: "other" },
    { submittedAt: "yesterday" },
    { title: undefined },
    { title: 42 }
  ]) {
    assert.throws(() =>
      checkedPage({ ...page, items: [{ ...review, ...bad }] }, 2, 20)
    );
  }
  assert.throws(() =>
    checkedPage({ ...page, total: 22, items: [review, review] }, 2, 20)
  );
  const source = { ...review, privateDraft: "不应取用" };
  const [picked] = checkedPage({ ...page, items: [source] }, 2, 20).items;
  source.title = "迟到的另一版";
  assert.deepEqual(picked, review);
});

test("名称、申请类型、版本和提交时间用于辨认，申请版本不是送审次数", () => {
  assert.equal(submissionLabel(review), "发布申请 · 第 2 版");
  assert.equal(submissionLabel(change), "变更申请 · 第 3 版");
  const other = { ...review, id: change.id, activityId: change.activityId };
  assert.equal(canIdentify(review, [review, other]), false);
  assert.equal(
    canIdentify(review, [review, { ...other, requestVersion: 1 }]),
    true
  );
  assert.equal(
    canIdentify(review, [
      review,
      { ...other, submittedAt: "2026-12-30T04:08:04Z" }
    ]),
    true
  );
  const blank = { ...review, title: null };
  assert.equal(canIdentify(blank, [blank]), true);
  assert.equal(canIdentify(blank, [blank, { ...other, title: "  " }]), false);
});

test("同场旧申请和重提的新版本严格隔离，五项回执须一致", () => {
  assert.equal(sameRequest(review, newer), false);
  assert.equal(receiptMatches(review, complete), true);
  assert.equal(receiptMatches(newer, complete), false);
  for (const key of Object.keys(complete)) {
    const missing = { ...complete };
    delete missing[key];
    assert.equal(receiptMatches(review, missing), false);
  }
  for (const data of [
    null,
    200,
    {},
    { code: 0 },
    { ...complete, id: change.id },
    { ...complete, activityId: change.activityId },
    { ...complete, requestVersion: 1 },
    { ...complete, requestType: "change" },
    { ...complete, status: "approved" }
  ]) {
    assert.equal(receiptMatches(review, data), false);
  }
});

test("整页无原单不能证明撤回，区分是否仍有其它页与同场新版本", () => {
  const seen = withdrawalFeedback("unknown", review, [review], 41);
  assert.match(seen.text, /仍在审核/);
  assert.match(seen.text, /重新查看这一版/);
  const unseen = withdrawalFeedback("unknown", review, [change], 41);
  assert.match(unseen.text, /其他页/);
  assert.match(unseen.text, /翻页查找/);
  assert.doesNotMatch(unseen.text, /已撤回|已被处理|审核人/);
  for (const rows of [[], [change], [newer]]) {
    const absent = withdrawalFeedback("unknown", review, rows, rows.length);
    assert.equal(absent.heading, "撤回结果待核对");
    assert.match(absent.text, /审核人/);
    assert.ok(!absent.success);
  }
  const stillHere = withdrawalFeedback("ack", review, [review], 1);
  assert.equal(stillHere.heading, "撤回结果待核对");
  assert.ok(!stillHere.success);
  assert.match(stillHere.text, /已收到撤回回执，清单仍显示审核中/);
  assert.doesNotMatch(stillHere.text, /重新查看|如需撤回/);
  assert.equal(
    withdrawalFeedback("ack", change, [], 0).heading,
    "已撤回第 3 版变更申请"
  );
  assert.match(
    withdrawalFeedback("ack", change, [], 0).text,
    /已发布的活动保持不变/
  );
  assert.match(
    withdrawalFeedback("resolved", review, [newer], 1).text,
    /没有撤回新版/
  );
});

test("只保存待核索引，同一账号换绑、换人以及另一张单的回执都不能清掉本单", () => {
  const map = new Map();
  const storage = {
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: k => map.delete(k)
  };
  const book = withdrawalJournal(storage, "sender", "member");
  book.mark(review);
  book.mark(review);
  book.mark(change);
  assert.equal(book.read().length, 2);
  assert.equal(
    [...map.values()].some(s => s.includes("周末") || s.includes("梧桐")),
    false
  );
  assert.deepEqual(withdrawalJournal(storage, "sender", "other").read(), []);
  assert.deepEqual(withdrawalJournal(storage, "other", "member").read(), []);
  book.clear(newer);
  assert.equal(book.read().length, 2);
  book.clear(change);
  assert.equal(book.read().length, 1);
  assert.equal(sameRequest(book.read()[0], review), true);
  book.clear(review);
  assert.equal(map.size, 0);
});

test("回执须与待核目标逐项一致，清单中又出现同号也不能再提交", () => {
  const map = new Map();
  const storage = {
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: k => map.delete(k)
  };
  const book = withdrawalJournal(storage, "sender", "member");
  book.mark(change);
  book.mark(review);
  assert.equal(
    book.acknowledge(review, { ...complete, requestVersion: 3 }),
    false
  );
  assert.equal(book.acknowledge(newer, complete), false);
  assert.equal(book.read()[0].status, undefined);
  assert.equal(book.acknowledge(review, complete), true);
  const again = withdrawalJournal(storage, "sender", "member");
  assert.equal(again.read()[0].status, "withdrawn");
  assert.throws(() => again.mark(review));
  assert.throws(() => again.mark({ ...review, requestVersion: 9 }));
  assert.deepEqual(withdrawalJournal(storage, "other", "member").read(), []);
  assert.deepEqual(withdrawalJournal(storage, "sender", "other").read(), []);
  assert.ok(!JSON.stringify([...map.values()]).includes(review.title));
  again.mark(newer);
  assert.equal(again.read().length, 3);
  again.clear(newer);
  assert.equal(again.read().length, 2);
  assert.equal(again.read()[1].id, change.id);
  const done = again.reconcile([newer]);
  assert.equal(done.confirmed[0].id, review.id);
  assert.equal(done.pending.length, 1);
  assert.equal(again.reconcile([newer]).confirmed.length, 0);
  const stale = again.reconcile([review]);
  assert.equal(
    stale.pending.find(item => sameRequest(item, review))?.status,
    "withdrawn"
  );
  assert.throws(() => again.mark(review));
  assert.equal(again.reconcile([]).confirmed[0].id, review.id);
  assert.equal(again.read()[0].id, change.id);
});

test("只读本人原申请，核对到第 101 项才知道是否有同名同秒的另一场", () => {
  const items = Array.from({ length: 101 }, (_, i) => ({
    ...review,
    id: "sample-review-" + i,
    activityId: "sample-activity-" + i,
    title: "申请 " + i
  }));
  const first = {
    page: 1,
    pageSize: 20,
    total: 101,
    items: items.slice(0, 20)
  };
  const scan = (other, current = first, row = items[0]) => {
    const check = compareApplications(row, current);
    assert.equal(check.result, "more");
    assert.equal(check.next, 1);
    check.include({
      page: 1,
      pageSize: 100,
      total: 101,
      items: items.slice(0, 100)
    });
    if (check.result !== "more") return check.result;
    assert.equal(check.next, 2);
    check.include({ page: 2, pageSize: 100, total: 101, items: [other] });
    return check.result;
  };
  const twin = {
    ...items[100],
    title: items[0].title,
    submittedAt: "2026-12-30T04:08:03.999Z"
  };
  const last = { page: 6, pageSize: 20, total: 101, items: [twin] };
  assert.equal(scan(twin), "ambiguous");
  assert.equal(scan(twin, last, twin), "ambiguous");
  assert.equal(
    scan({ ...twin, submittedAt: "2026-12-30T04:08:04.000Z" }),
    "ready"
  );
  assert.equal(scan({ ...twin, requestVersion: 5 }), "ready");
  assert.equal(scan({ ...twin, requestType: "change" }), "ready");
  assert.equal(scan(items[48]), "changed");
  assert.equal(
    scan(twin, { ...first, items: first.items.slice().reverse() }),
    "changed"
  );
  assert.equal(
    canIdentify({ ...review, title: null }, [
      { ...twin, title: "送审时未记录活动名称" }
    ]),
    false
  );
});

for (const [scenario, left, right, expected] of [
  ["零宽空格", "救援行动", "救援\u200b行动", "ambiguous"],
  ["组合重音", "Caf\u00e9", "Cafe\u0301", "ambiguous"],
  ["不同标题", "救援行动", "救援行动二队", "ready"]
]) {
  test(`跨页核对不改原题或双号，${scenario}应为 ${expected}`, () => {
    const items = Array.from({ length: 21 }, (_, i) => ({
      ...review,
      id: "c" + String(1000 - i).padStart(24, "0"),
      activityId: "c" + String(2000 - i).padStart(24, "0"),
      title: i === 19 ? left : i === 20 ? right : "申请 " + i
    }));
    const before = structuredClone(items);
    for (const page of [1, 2]) {
      const row = items[18 + page];
      const source = items.slice((page - 1) * 20, page * 20);
      const scan = compareApplications(row, {
        page,
        pageSize: 20,
        total: items.length,
        items: source
      });
      assert.equal(scan.result, "more");
      scan.include({ page: 1, pageSize: 100, total: items.length, items });
      assert.equal(scan.result, expected);
      assert.equal(canIdentify(row, items), expected === "ready");
      assert.deepEqual(items, before);
    }
  });
}

test("同一份申请再次被拒不能抹去上次待核，完整回执才可确认", () => {
  for (const decision of ["expired", "denied", "old", "missing", "resolved"]) {
    for (const rows of [[review], [newer], []]) {
      const result = withdrawalFeedback(
        decision,
        review,
        rows,
        rows.length,
        true
      );
      assert.equal(result.heading, "撤回结果待核对");
      assert.match(result.text, /上次/);
      assert.equal(
        result.text.includes("登录状态已失效"),
        decision === "expired"
      );
      assert.ok(!result.success);
    }
  }
  assert.equal(withdrawalFeedback("ack", review, [], 0, true).success, true);
  assert.match(
    withdrawalFeedback("expired", review, [review], 1).heading,
    /登录状态已失效/
  );
});

test("只按撤回本身的 HTTP 状态和原始业务码同判，矛盾或不全保留待核", () => {
  for (const [status, code, expected] of [
    [401, 40100, "expired"],
    [403, 30100, "denied"],
    [409, 20033, "resolved"],
    [404, 20004, "missing"],
    [404, 40400, "old"]
  ]) {
    assert.equal(withdrawalRejection(status, code, false), expected);
    assert.equal(withdrawalRejection(status, code, true), "unknown");
    for (const invalid of [0, null, undefined, String(code), 99999])
      assert.equal(withdrawalRejection(status, invalid, false), "unknown");
    for (const wrong of [200, 204, 503, status === 401 ? 403 : 401])
      assert.equal(withdrawalRejection(wrong, code, false), "unknown");
  }
});
