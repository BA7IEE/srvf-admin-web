import type {
  AdminAttendanceSettlementListItemDto,
  AdminSettlementApproveCommandDto,
  AdminSettlementReviewDetailDto
} from "../../../../../.generated/admin/types";

export const settlementReadPermission = "attendance.read.sheet";
export const stagePermission = {
  first: "activity.settlement-first-review.record",
  final: "activity.settlement-final-review.record"
};

export type SettlementStage = keyof typeof stagePermission;
export type SettlementDecision = "approve" | "return";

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
