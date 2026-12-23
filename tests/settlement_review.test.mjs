import test from "node:test";
import assert from "node:assert/strict";
import {
  contributionAdjustment,
  reviewEvidenceText,
  reviewAttendanceLabel,
  reviewCommand,
  reviewStage,
  reviewStatus,
  settlementReviewReceipt,
  finalReviewPermissionHint,
  stagePermission
} from "../src/views/srvf/workbench/settlement-review/state.ts";

const row = {
  settlementVersionId: "settlement-version-1",
  statusCode: "submitted",
  submittedBy: { id: "organizer" },
  reviewStage: "first"
};
const detail = {
  isCurrentUserFirstReviewer: false,
  version: {
    id: row.settlementVersionId,
    statusCode: "submitted",
    evidenceSealId: "evidence-seal-1",
    evidenceRevision: 2,
    populationRevision: 3,
    workflowRevision: 4,
    contentHash: "frozen-hash"
  }
};
const first = permission => permission === stagePermission.first;
const final = permission => permission === stagePermission.final;

test("终审通过被明确拒绝才提示转交，不把退回、自审或结果不明误报成缺组织权限", () => {
  const approval = { stage: "final", decision: "approve" };
  const hint = finalReviewPermissionHint(approval, 30100);
  assert.match(hint, /仍.*待终审/u);
  assert.match(hint, /有.*组织终审权限的人/u);
  assert.doesNotMatch(hint, /开通|请重试|已入账/u);
  for (const code of [0, 20063, 20064, 50000, undefined])
    assert.equal(finalReviewPermissionHint(approval, code), null);
  assert.equal(
    finalReviewPermissionHint({ ...approval, stage: "first" }, 30100),
    null
  );
  assert.equal(
    finalReviewPermissionHint({ ...approval, decision: "return" }, 30100),
    null
  );
});

test("stage buttons require the matching permission, exact version and a distinct account", () => {
  assert.equal(reviewStage(row, detail, "first-reviewer", first), "first");
  assert.equal(reviewStage(row, detail, "organizer", first), null);
  assert.equal(reviewStage(row, detail, "", first), null);
  assert.equal(
    reviewStage(row, detail, "viewer", () => false),
    null
  );
  assert.equal(reviewStage(row, detail, "final-reviewer", final), null);
  assert.equal(
    reviewStage(
      { ...row, reviewStage: "final" },
      detail,
      "final-reviewer",
      final
    ),
    "final"
  );
  assert.equal(
    reviewStage(
      { ...row, settlementVersionId: "another" },
      detail,
      "first-reviewer",
      first
    ),
    null
  );
  assert.equal(
    reviewStage(
      row,
      { version: { ...detail.version, statusCode: "returned" } },
      "first-reviewer",
      first
    ),
    null
  );
});

test("final actions require the server to confirm this account did not complete first review", () => {
  const finalRow = { ...row, reviewStage: "final" };
  const dual = permission => first(permission) || final(permission);

  assert.equal(
    reviewStage(
      finalRow,
      { ...detail, isCurrentUserFirstReviewer: true },
      "dual-reviewer",
      dual
    ),
    null
  );
  assert.equal(
    reviewStage(finalRow, { version: detail.version }, "dual-reviewer", dual),
    null
  );
  assert.equal(
    reviewStage(finalRow, detail, "different-reviewer", final),
    "final"
  );
});

test("review writes carry the content and all revisions displayed from the selected version", () => {
  const command = reviewCommand(detail, "same-request", "核对结果");
  assert.deepEqual(command, {
    operationKey: "same-request",
    evidenceSealId: "evidence-seal-1",
    evidenceRevision: 2,
    populationRevision: 3,
    workflowRevision: 4,
    contentHash: "frozen-hash",
    note: "核对结果"
  });
  assert.equal(
    Object.hasOwn(reviewCommand(detail, "same-request", ""), "note"),
    false
  );
});

test("approval and posting both have to be confirmed before reporting ledger effect", () => {
  assert.equal(reviewStatus(row), "待首审");
  assert.equal(reviewStatus({ ...row, reviewStage: "final" }), "待终审");
  assert.equal(reviewStatus({ ...row, statusCode: "returned" }), "已退回");
  const approved = { ...row, statusCode: "approved", reviewStage: null };
  assert.equal(reviewStatus(approved), "终审通过，尚未入账");
  assert.equal(
    reviewStatus({ ...approved, postingBatchStatusCode: "ready" }),
    "终审通过，尚未入账"
  );
  assert.equal(
    reviewStatus({ ...approved, postingBatchStatusCode: "committed" }),
    "已正式入账"
  );
});

test("same-drawer approval receipt follows the authoritative posting batch", () => {
  const finalApproval = { stage: "final", decision: "approve" };
  const pending = { effective: false, statusCode: "preparing" };
  assert.equal(
    settlementReviewReceipt(finalApproval, pending, ""),
    "终审通过，正在等待时长入账。"
  );
  assert.equal(
    settlementReviewReceipt(
      finalApproval,
      { effective: true, statusCode: "committed" },
      ""
    ),
    "终审通过，已正式入账。"
  );
  assert.equal(
    settlementReviewReceipt(
      finalApproval,
      { effective: false, statusCode: "failed" },
      ""
    ),
    "终审通过，本次时长入账失败。"
  );
  assert.equal(
    settlementReviewReceipt(
      finalApproval,
      { effective: false, statusCode: "voided" },
      ""
    ),
    "终审通过，本次入账已作废。"
  );
  assert.equal(
    settlementReviewReceipt(finalApproval, pending, "读取失败"),
    "终审通过，暂时无法确认时长是否已入账。"
  );
  assert.equal(
    settlementReviewReceipt({ stage: "first", decision: "approve" }, null, ""),
    "首审通过，已交给终审人员。"
  );
  assert.match(
    settlementReviewReceipt({ stage: "final", decision: "return" }, null, ""),
    /^已退回。/u
  );
});

test("认定分改动时给审核人对照建议分，时长或格式变化不误报调分", () => {
  const frozen = {
    contributionResultState: "legacy",
    calculatedContributionPoints: "2.00",
    recognizedContributionPoints: "1.50",
    hasAdjustment: true
  };
  assert.equal(contributionAdjustment(frozen), "2.00");
  assert.equal(
    contributionAdjustment({ ...frozen, recognizedContributionPoints: "0.00" }),
    "2.00"
  );
  assert.equal(
    contributionAdjustment({ ...frozen, recognizedContributionPoints: "2" }),
    null
  );
  assert.equal(
    contributionAdjustment({ ...frozen, hasAdjustment: false }),
    null
  );
  assert.equal(
    contributionAdjustment({ ...frozen, contributionResultState: "pending" }),
    null
  );
  assert.equal(
    contributionAdjustment({ ...frozen, contributionResultState: "ready" }),
    null
  );
});

test("新版审核只对照该次政策建议和人工核定分，保留人工零分", () => {
  const row = {
    contributionResultState: "ready",
    hasAdjustment: true,
    nativeCalculatedContributionPoints: "1.00",
    nativeRecognizedContributionPoints: "2.25",
    calculatedContributionPoints: "99.00",
    recognizedContributionPoints: "99.00"
  };
  assert.equal(contributionAdjustment(row), "1.00");
  assert.equal(
    contributionAdjustment({
      ...row,
      nativeRecognizedContributionPoints: "0.00"
    }),
    "1.00"
  );
  assert.equal(
    contributionAdjustment({
      ...row,
      nativeCalculatedContributionPoints: "0.00"
    }),
    "0.00"
  );
  assert.equal(
    contributionAdjustment({ ...row, nativeRecognizedContributionPoints: "1" }),
    null
  );
  assert.equal(
    contributionAdjustment({
      ...row,
      nativeRecognizedContributionPoints: null
    }),
    null
  );
  assert.equal(
    contributionAdjustment({ ...row, contributionResultState: "pending" }),
    null
  );
});

test("逐人显示时长来源、认定依据和补录原因，普通报名备注不展示", () => {
  const evidence = {
    serviceHourSources: ["扫码", "负责人结束后补签退"],
    isOnsite: true,
    adjustmentReason: " 纸表核实  ",
    reviewNote: " 现场增援 "
  };
  assert.deepEqual(reviewEvidenceText(evidence), {
    sources: "扫码、负责人结束后补签退",
    reason: "纸表核实",
    onsite: "是，现场增援"
  });
  assert.deepEqual(
    reviewEvidenceText({
      ...evidence,
      isOnsite: false,
      serviceHourSources: [],
      adjustmentReason: null
    }),
    {
      sources: "暂无打卡记录",
      reason: "未填写",
      onsite: "否"
    }
  );
  assert.equal(
    reviewEvidenceText({ ...evidence, reviewNote: null }).onsite,
    "是，未填写补录原因"
  );
});

test("旧版审核响应没有来源或原因时不能断言未补录、未认定", () => {
  assert.deepEqual(reviewEvidenceText({ hasAdjustment: true }), {
    sources: "暂未提供",
    reason: "暂未提供",
    onsite: "暂未提供"
  });
  assert.equal(
    reviewEvidenceText({ isOnsite: true }).onsite,
    "是，补录原因暂未提供"
  );
});

test("逐人审核按送审结果区分缺席、到场和零时长离场，不根据分值或时长猜测", () => {
  assert.equal(reviewAttendanceLabel("present"), "到场");
  assert.equal(reviewAttendanceLabel("absent"), "缺席");
  assert.equal(reviewAttendanceLabel("leave"), "请假");
  assert.equal(
    reviewAttendanceLabel("early_departure_zero"),
    "提前离场（零时长）"
  );
  assert.equal(reviewAttendanceLabel("exempt"), "免计");
  assert.equal(reviewAttendanceLabel("future"), "结果待核对");
  assert.equal(reviewAttendanceLabel(undefined), "结果待核对");
});
