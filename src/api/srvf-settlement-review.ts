import type {
  AdminSettlementContributionChangeDto,
  AdminSettlementFrozenResultDto
} from "../../.generated/admin/types";
import type { AxiosError } from "axios";
import { http } from "@/utils/http";
import { createAdminClient } from "../../.generated/admin/client";
import type { ApiEnvelope, FetchRequest } from "../../.generated/shared/types";

export const settlementReviewClient = createAdminClient(
  <T>({ method, path, query, body }: FetchRequest) => {
    if (method !== "GET" && method !== "POST")
      throw new Error(`Unsupported settlement HTTP method: ${method}`);
    return http.request<ApiEnvelope<T>>(
      method === "GET" ? "get" : "post",
      path,
      {
        params: query,
        data: body
      }
    );
  }
);

export function settlementDecisionMayHaveSucceeded(error: unknown): boolean {
  const status = (error as AxiosError)?.response?.status;
  return status === undefined || status >= 500;
}

export type ContributionEdit = {
  original: string;
  label: string;
  points: string;
  reason: string;
};

export function canEditContribution(row: AdminSettlementFrozenResultDto) {
  return (
    row.resultCode === "present" &&
    (row.contributionResultState === "legacy" ||
      (row.contributionResultState === "ready" &&
        row.nativeRecognizedContributionPoints != null))
  );
}

export function contributionError(edit: ContributionEdit) {
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(edit.points.trim()))
    return "请填写 0 到 999.99 之间的贡献值，最多两位小数";
  if (Number(edit.original) === Number(edit.points))
    return "请修改分值，或取消调整";
  if (!edit.reason.trim() || edit.reason.length > 500)
    return "请填写修改理由，最多 500 字";
  return "";
}

export function contributionChanges(
  edits: Map<string, ContributionEdit>
): AdminSettlementContributionChangeDto[] {
  return Array.from(edits, ([participationIdentityId, edit]) => ({
    participationIdentityId,
    recognizedContributionPoints: Number(edit.points),
    reason: edit.reason.trim()
  }));
}
