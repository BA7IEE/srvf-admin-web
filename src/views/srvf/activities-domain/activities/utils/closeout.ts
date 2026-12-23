import type {
  ActivityItem,
  ActivityListQuery,
  ActivityListResult
} from "@/api/srvf-activity";
import type { AdminAttendanceSettlementListItemDto } from "../../../../../../.generated/admin/types";

export function isPendingCompletion(
  row: Pick<ActivityItem, "statusCode" | "phase">
) {
  return row.statusCode === "published" && row.phase === "ended";
}

// 活动列表没有 phase 查询参数，必须先合并所有页，再计算待完结总数和页码。
// 若分页中途发生数据漂移，不把缺行的结果当成完整列表。
export async function pendingActivities(
  read: (query: ActivityListQuery) => Promise<ActivityListResult>,
  query: ActivityListQuery,
  isCurrent: () => boolean
) {
  const matched: ActivityItem[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  for (let page = 1; ; page++) {
    const result = await read({
      ...query,
      statusCode: "published",
      page,
      pageSize: 100
    });
    if (!isCurrent()) throw Error("活动筛选已改变");
    const { data } = result;
    if (
      result.code !== 0 ||
      !Array.isArray(data?.items) ||
      data.page !== page ||
      data.pageSize !== 100 ||
      !Number.isSafeInteger(data.total) ||
      data.total < 0 ||
      (total !== undefined && total !== data.total) ||
      data.items.length !== Math.min(100, data.total - seen.size)
    )
      throw Error("活动分页发生变化，请重新查询");
    total = data.total;
    for (const row of data.items) {
      if (!row.id || seen.has(row.id)) throw Error("活动分页重复，请重新查询");
      seen.add(row.id);
      if (isPendingCompletion(row)) matched.push(row);
    }
    if (seen.size === total) return matched;
  }
}

export type Closeout = { label: string; blocked: boolean };
export function closeoutState(
  row?: Pick<
    AdminAttendanceSettlementListItemDto,
    "statusCode" | "postingBatchStatusCode" | "reviewStage"
  >
): Closeout {
  if (!row) return { label: "暂无可见结算记录", blocked: false };
  if (
    row.statusCode === "approved" &&
    row.postingBatchStatusCode === "committed"
  )
    return { label: "已入账", blocked: false };
  if (row.statusCode === "approved") {
    const status = row.postingBatchStatusCode;
    return {
      label:
        status === "failed"
          ? "入账失败"
          : status === "voided"
            ? "入账已作废"
            : "终审通过，尚未入账",
      blocked: true
    };
  }
  if (row.statusCode === "submitted")
    return {
      label:
        row.reviewStage === "first"
          ? "结算待首审"
          : row.reviewStage === "final"
            ? "结算待终审"
            : "结算待审核",
      blocked: true
    };
  if (row.statusCode === "returned")
    return { label: "结算被退回", blocked: true };
  if (row.statusCode === "voided")
    return { label: "结算已作废", blocked: true };
  return { label: "入账状态待核实", blocked: false };
}

export const settlementRoute = (activityId: string) => ({
  path: "/srvf/workbench/approvals",
  query: { task: "settlements", activityId }
});
