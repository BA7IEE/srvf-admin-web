import assert from "node:assert/strict";
import { test } from "node:test";
import {
  forEachVisible,
  recoverEmptyPage
} from "../src/srvf-kit/utils/page-reads.ts";
import { preferredQueue } from "../src/views/srvf/workbench/utils/queue-selection.ts";
import { nextPublishReview } from "../src/views/srvf/workbench/publish-review/next.ts";
import {
  durationText,
  settlementFilter
} from "../src/views/srvf/workbench/settlement-review/state.ts";
import {
  closeoutState,
  pendingActivities,
  settlementRoute
} from "../src/views/srvf/activities-domain/activities/utils/closeout.ts";
import {
  accessPrincipals,
  readAllPages,
  withoutDuplicateGlobals
} from "../src/views/srvf/components/access-data.ts";
import {
  maskedPolicy,
  reviewable
} from "../src/views/srvf/members-domain/insurance-review/utils/state.ts";
import { applicationPage } from "../src/views/srvf/recruitment-domain/applications/utils/stage-page.ts";

const current = () => true;
function paged(rows, { page, pageSize }) {
  return {
    code: 0,
    data: {
      page,
      pageSize,
      total: rows.length,
      items: rows.slice((page - 1) * pageSize, page * pageSize)
    }
  };
}

test("只有可见队列参与定位，保留有效的用户选择，旧链接也可进入待办", () => {
  const queues = ["registrations", "publish", "settlements"].map(task => ({
    task
  }));
  const totals = { registrations: 0, publish: 2, settlements: 9 };
  assert.equal(preferredQueue(queues, undefined, totals), queues[1]);
  assert.equal(preferredQueue(queues, "choose", totals), queues[1]);
  assert.equal(preferredQueue(queues, "registrations", totals), queues[0]);
  assert.equal(
    preferredQueue([queues[0], queues[2]], "publish", totals),
    queues[2]
  );
  assert.equal(preferredQueue(queues, null, {}), queues[0]);
  assert.equal(preferredQueue([], null, totals), undefined);
});

test("下一条发布审核跳过本人和刚办过的申请，跨页查找，无结果才返回列表", async () => {
  const items = Array.from({ length: 22 }, (_, i) => ({
    id: String(i),
    submittedByUserId: i < 20 ? "me" : "other",
    status: "pending"
  }));
  const read = (page, pageSize) => paged(items, { page, pageSize });
  assert.equal(await nextPublishReview(read, "20", "me", current), "21");
  items.pop();
  assert.equal(await nextPublishReview(read, "20", "me", current), "");
  await assert.rejects(
    nextPublishReview(read, "20", "me", () => {
      throw Error("已离开");
    }),
    /已离开/
  );
  items[19].id = items[2].id;
  await assert.rejects(nextPublishReview(read, "20", "me", current), /已变化/);
});

test("结算筛选分别使用审核阶段、结算状态，工时按完整分钟显示", () => {
  assert.deepEqual(settlementFilter("first"), { reviewStage: "first" });
  assert.deepEqual(settlementFilter("final"), { reviewStage: "final" });
  for (const statusCode of ["submitted", "approved", "returned"])
    assert.deepEqual(settlementFilter(statusCode), { statusCode });
  assert.deepEqual(settlementFilter("all"), {});
  assert.equal(durationText(0), "0 小时 0 分");
  assert.equal(durationText(5459), "1 小时 30 分");
  assert.equal(durationText(90000), "25 小时 0 分");
  assert.equal(durationText(-1), "—");
  assert.equal(durationText(null), "—");
});

test("待完结先汇集全部已发布活动，保留关键词及本人筛选条件，再按结束状态筛选", async () => {
  const rows = Array.from({ length: 206 }, (_, i) => ({
    id: String(i),
    statusCode: "published",
    phase: i >= 193 ? "ended" : "ongoing"
  }));
  const calls = [];
  const matches = await pendingActivities(
    q => {
      calls.push(q);
      return paged(rows, q);
    },
    { q: "演练", initiatedByMe: true, page: 2, pageSize: 10 },
    current
  );
  assert.deepEqual(
    calls,
    [1, 2, 3].map(page => ({
      q: "演练",
      initiatedByMe: true,
      page,
      pageSize: 100,
      statusCode: "published"
    }))
  );
  assert.deepEqual(matches, rows.slice(193));
  assert.deepEqual(await pendingActivities(q => paged([], q), {}, current), []);
});

test("活动筛选或分页中途改变时不把缺行、重复行当成完整待完结列表", async () => {
  const rows = Array.from({ length: 101 }, (_, i) => ({
    id: String(i),
    statusCode: "published",
    phase: "ended"
  }));
  await assert.rejects(
    pendingActivities(
      q => paged(rows, q),
      {},
      () => false
    ),
    /已改变/
  );
  await assert.rejects(
    pendingActivities(
      q => paged(q.page === 1 ? rows : rows.slice(0, 100), q),
      {},
      current
    ),
    /分页发生变化/
  );
  rows[100].id = rows[0].id;
  await assert.rejects(
    pendingActivities(q => paged(rows, q), {}, current),
    /分页重复/
  );
});

test("入账要同时满足终审通过和已提交入账批次，未找到记录不冒充已入账", () => {
  const approved = postingBatchStatusCode =>
    closeoutState({ statusCode: "approved", postingBatchStatusCode });
  assert.deepEqual(approved("committed"), { label: "已入账", blocked: false });
  for (const state of ["failed", "voided", "pending", null])
    assert.equal(approved(state).blocked, true);
  for (const statusCode of ["submitted", "returned", "voided"])
    assert.equal(closeoutState({ statusCode }).blocked, true);
  for (const [reviewStage, label] of [
    ["first", "结算待首审"],
    ["final", "结算待终审"]
  ])
    assert.equal(
      closeoutState({ statusCode: "submitted", reviewStage }).label,
      label
    );
  assert.deepEqual(closeoutState(), {
    label: "暂无可见结算记录",
    blocked: false
  });
  assert.deepEqual(settlementRoute("a").query, {
    task: "settlements",
    activityId: "a"
  });
});

test("只给当前页补读详情，并发最多四条，离开立即停止派发", async () => {
  let running = 0,
    peak = 0,
    calls = 0;
  const items = Array.from({ length: 13 }, (_, i) => i);
  const read = async () => {
    calls++;
    peak = Math.max(peak, ++running);
    await Promise.resolve();
    running--;
  };
  await forEachVisible(items, current, read);
  assert.equal(peak, 4);
  assert.equal(calls, 13);
  calls = 0;
  await forEachVisible(items, () => calls < 4, read);
  assert.equal(calls, 4);
});

test("审完最后一条时回到有效页，空列表页与缺行响应不会无限重读", () => {
  let reloads = 0;
  const state = { currentPage: 3, pageSize: 10, total: 10 };
  const reload = () => reloads++;
  recoverEmptyPage([], state, reload);
  assert.equal(state.currentPage, 1);
  recoverEmptyPage([], state, reload);
  recoverEmptyPage([], { ...state, total: 0 }, reload);
  recoverEmptyPage([], { ...state, currentPage: 2, total: 12 }, reload);
  assert.equal(reloads, 1);
});

test("权限与职务按账号、队员及在任职务分别查询，仅去重同一账号的全队角色", async () => {
  const first = Array.from({ length: 100 }, (_, i) => ({ id: "pos" + i }));
  const read = page =>
    paged([...first, { id: "last" }], { page, pageSize: 100 });
  const positions = await readAllPages(read, current);
  assert.equal(positions.length, 101);
  const subjects = accessPrincipals({ userId: "u", memberId: "m" }, positions);
  assert.deepEqual(subjects.slice(0, 2), [
    { type: "USER", id: "u" },
    { type: "MEMBER", id: "m" }
  ]);
  assert.deepEqual(subjects.at(-1), {
    type: "POSITION_ASSIGNMENT",
    id: "last"
  });
  assert.deepEqual(accessPrincipals({ userId: "u" }, positions), [
    { type: "USER", id: "u" }
  ]);
  const global = { roleId: "r", scopeType: "GLOBAL", principalType: "USER" };
  const others = [
    { ...global, roleId: "r2" },
    { ...global, scopeType: "ACTIVITY" },
    { ...global, principalType: "MEMBER" }
  ];
  assert.deepEqual(
    withoutDuplicateGlobals([global, ...others], [{ roleId: "r" }]),
    others
  );
  assert.deepEqual(await readAllPages(read, () => false), []);
  await assert.rejects(
    readAllPages(
      page => paged([...first, first[0]], { page, pageSize: 100 }),
      current
    )
  );
});

test("集中保险审核仅能处理列表中同一队员、同一版本的待审保单，明文不回显", () => {
  const row = {
    id: "p",
    member: { id: "m" },
    version: 0,
    reviewStatusCode: "pending"
  };
  assert.equal(reviewable(row, [row]), true);
  for (const delta of [
    { member: { id: "another" } },
    { id: "other" },
    { version: 1 },
    { reviewStatusCode: "verified" },
    { reviewStatusCode: "rejected" }
  ])
    assert.equal(reviewable(row, [{ ...row, ...delta }]), false);
  for (const version of [-1, null, "1", 1.5]) {
    const invalid = { ...row, version };
    assert.equal(reviewable(invalid, [invalid]), false);
  }
  assert.equal(maskedPolicy("X****912"), "X****912");
  assert.equal(maskedPolicy("X123456789"), "—");
  assert.equal(maskedPolicy(null), "—");
});

test("招新待人工处理汇总三个真实状态，按时间排序后再分页", async () => {
  const rows = ["manual_review", "mismatch", "pending_verification"].map(
    (statusCode, i) => ({
      id: String(i),
      statusCode,
      createdAt: "2026-10-0" + (i + 1)
    })
  );
  const seen = [];
  const read = q => {
    assert.equal(q.cycleId, "c");
    assert.equal(q.riskLevel, "high");
    seen.push(q.statusCode);
    return paged(
      rows.filter(row => row.statusCode === q.statusCode),
      q
    );
  };
  const result = await applicationPage(
    read,
    {
      statusCode: "manual",
      cycleId: "c",
      riskLevel: "high",
      page: 2,
      pageSize: 2
    },
    "",
    current
  );
  assert.deepEqual(seen.sort(), rows.map(row => row.statusCode).sort());
  assert.deepEqual(result.data, {
    items: [rows[0]],
    total: 3,
    page: 2,
    pageSize: 2
  });
});

test("门槛追踪及人工原因筛选涵盖后续页，普通状态直接传后端", async () => {
  const rows = Array.from({ length: 102 }, (_, i) => ({
    id: String(i),
    statusCode: "verified",
    thresholdsComplete: i < 100,
    manualReviewReason: i === 101 ? "test" : null
  }));
  const read = q => {
    assert.equal(q.statusCode, "verified");
    return paged(rows, q);
  };
  assert.equal(
    (await applicationPage(read, { statusCode: "tracking" }, "", current)).data
      .total,
    2
  );
  assert.deepEqual(
    (await applicationPage(read, { statusCode: "tracking" }, "test", current))
      .data.items,
    [rows.at(-1)]
  );
  const query = { statusCode: "pending_evaluation", page: 2, pageSize: 10 };
  assert.equal(await applicationPage(q => q, query, "", current), query);
  await assert.rejects(
    applicationPage(read, { statusCode: "tracking" }, "", () => false),
    /已切换/
  );
  rows[101].id = rows[0].id;
  await assert.rejects(
    applicationPage(read, { statusCode: "tracking" }, "", current),
    /已变化/
  );
});
