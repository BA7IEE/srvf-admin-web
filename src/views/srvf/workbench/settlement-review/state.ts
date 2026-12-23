import type {
  AdminAttendanceSettlementListItemDto,
  AdminSettlementApproveCommandDto,
  AdminSettlementFrozenResultDto,
  AdminSettlementPostingBatchDto,
  AdminSettlementReviewDetailDto
} from "../../../../../.generated/admin/types";

export const settlementReadPermission = "attendance.read.sheet";
export const stagePermission = {
  first: "activity.settlement-first-review.record",
  final: "activity.settlement-final-review.record"
};

export type SettlementStage = keyof typeof stagePermission;
export type SettlementFilter =
  | SettlementStage
  | "submitted"
  | "returned"
  | "approved"
  | "all";

export function settlementFilter(value: SettlementFilter) {
  if (value === "first" || value === "final") return { reviewStage: value };
  if (value === "all") return {};
  return { statusCode: value };
}

export function durationText(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const minutes = Math.floor(seconds / 60);
  return Math.floor(minutes / 60) + " 小时 " + (minutes % 60) + " 分";
}

export type SettlementDecision = "approve" | "return";

// Zero hours can mean absence, exemption or an explicitly confirmed early departure.
const attendanceLabels = new Map([
  ["present", "到场"],
  ["leave", "请假"],
  ["absent", "缺席"],
  ["cancelled", "已取消"],
  ["not_selected", "未入选"],
  ["waitlist_expired", "候补过期"],
  ["review_expired", "审核过期"],
  ["invitation_expired", "邀请过期"],
  ["exempt", "免计"],
  ["early_departure_zero", "提前离场（零时长）"]
]);

export function reviewAttendanceLabel(
  resultCode?: AdminSettlementFrozenResultDto["resultCode"]
) {
  return attendanceLabels.get(resultCode ?? "") ?? "结果待核对";
}

type SettlementEvidence = Pick<
  AdminSettlementFrozenResultDto,
  "serviceHourSources" | "isOnsite" | "reviewNote" | "adjustmentReason"
>;

export function reviewEvidenceText(item: SettlementEvidence) {
  const unavailable = "暂未提供";
  const note = item.reviewNote?.trim();
  const onsite = () => {
    if (item.isOnsite === false) return "否";
    if (item.isOnsite !== true) return unavailable;
    if (item.reviewNote === undefined) return "是，补录原因暂未提供";
    return note ? `是，${note}` : "是，未填写补录原因";
  };
  return {
    sources: Array.isArray(item.serviceHourSources)
      ? item.serviceHourSources.join("、") || "暂无打卡记录"
      : unavailable,
    reason:
      item.adjustmentReason === undefined
        ? unavailable
        : item.adjustmentReason?.trim() || "未填写",
    onsite: onsite()
  };
}

export function finalReviewPermissionHint(
  request: { stage: SettlementStage; decision: SettlementDecision },
  code: unknown
): string | null {
  return request.stage === "final" &&
    request.decision === "approve" &&
    code === 30100
    ? "这个账号不能完成终审。如果仍显示“待终审”，请交给有该组织终审权限的人处理。"
    : null;
}

// 仅对比本次送审的同一来源。单独调整时长也会带有 hasAdjustment。
export function contributionAdjustment(
  row: AdminSettlementFrozenResultDto
): string | null {
  if (!row.hasAdjustment || row.contributionResultState === "pending")
    return null;
  const ready = row.contributionResultState === "ready";
  const suggested = ready
    ? row.nativeCalculatedContributionPoints
    : row.calculatedContributionPoints;
  const reviewed = ready
    ? row.nativeRecognizedContributionPoints
    : row.recognizedContributionPoints;
  return suggested != null &&
    reviewed != null &&
    Number(suggested) !== Number(reviewed)
    ? suggested
    : null;
}

export function reviewStage(
  row: AdminAttendanceSettlementListItemDto,
  detail: AdminSettlementReviewDetailDto,
  reviewerId: string,
  hasPermission: (permission: string) => boolean
): SettlementStage | null {
  const { version } = detail;
  if (
    !reviewerId ||
    !row.submittedBy ||
    reviewerId === row.submittedBy.id ||
    row.statusCode !== "submitted" ||
    version.statusCode !== "submitted" ||
    row.settlementVersionId !== version.id ||
    version.evidenceSealId.length < 8 ||
    !version.contentHash ||
    !row.reviewStage ||
    (row.reviewStage === "final" &&
      detail.isCurrentUserFirstReviewer !== false) ||
    !hasPermission(stagePermission[row.reviewStage])
  )
    return null;
  return row.reviewStage;
}

export function reviewCommand(
  { version }: AdminSettlementReviewDetailDto,
  operationKey: string,
  note: string
): AdminSettlementApproveCommandDto {
  return {
    operationKey,
    evidenceSealId: version.evidenceSealId,
    evidenceRevision: version.evidenceRevision,
    populationRevision: version.populationRevision,
    workflowRevision: version.workflowRevision,
    contentHash: version.contentHash,
    ...(note ? { note } : {})
  };
}

export function reviewStatus(row: AdminAttendanceSettlementListItemDto) {
  if (row.statusCode === "submitted")
    return row.reviewStage === "first"
      ? "待首审"
      : row.reviewStage === "final"
        ? "待终审"
        : "待审核";
  if (row.statusCode === "returned") return "已退回";
  if (row.statusCode === "voided") return "已作废";
  if (row.statusCode === "approved")
    return row.postingBatchStatusCode === "committed"
      ? "已正式入账"
      : "终审通过，尚未入账";
  return "状态待核实";
}

export function settlementReviewReceipt(
  receipt: { stage: SettlementStage; decision: SettlementDecision } | null,
  batch: Pick<
    AdminSettlementPostingBatchDto,
    "effective" | "statusCode"
  > | null,
  batchError: string
): string {
  if (!receipt) return "";
  if (receipt.decision === "return")
    return "已退回。提交人可修改后重新提交，新版本会重新开始首审。";
  if (receipt.stage === "first") return "首审通过，已交给终审人员。";
  if (batch?.effective) return "终审通过，已正式入账。";
  if (batchError) return "终审通过，暂时无法确认时长是否已入账。";
  if (batch?.statusCode === "failed") return "终审通过，本次时长入账失败。";
  if (batch?.statusCode === "voided") return "终审通过，本次入账已作废。";
  return "终审通过，正在等待时长入账。";
}
