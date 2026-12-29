import { ref, watch, type Ref } from "vue";
import {
  ensureGlobalAccess,
  globalAccessFailed,
  globalAllowed
} from "@/views/srvf/menu-access";
import { hasPerms } from "@/utils/auth";
import { getMyGlobalPermissions } from "@/api/srvf-authz";
import type { ActivityItem } from "@/api/srvf-activity";
import {
  getDraftReviewHistory,
  getManagedChangeState,
  type PublishReviewStatus
} from "@/api/srvf-activity-publish-review";
import { getSimpleDraft } from "@/api/srvf-simple-activity";
import { settlementReviewClient } from "@/api/srvf-settlement-review";
import { settlementReadPermission } from "../../../workbench/settlement-review/state";
import { closeoutState, isPendingCompletion, type Closeout } from "./closeout";

export const canReadSettlement = () => globalAllowed(settlementReadPermission);

export async function readCloseout(activityId: string): Promise<Closeout> {
  await ensureGlobalAccess();
  if (globalAccessFailed())
    return { label: "权限读取失败，请刷新重试", blocked: false };
  if (!canReadSettlement()) return { label: "无权查看结算", blocked: false };
  try {
    const { code, data } =
      await settlementReviewClient.AdminAttendanceSettlementsControllerList({
        activityId,
        page: 1,
        pageSize: 1
      });
    if (
      code !== 0 ||
      !Array.isArray(data?.items) ||
      !Number.isSafeInteger(data.total) ||
      data.total < 0 ||
      data.items.length !== Math.min(data.total, 1) ||
      (data.total > 0 && data.items[0]?.activityId !== activityId)
    )
      throw Error();
    return closeoutState(data.items[0]);
  } catch {
    return { label: "结算读取失败", blocked: false };
  }
}

const draftLabel = (status: PublishReviewStatus | null) => {
  if (status === null || status === "withdrawn" || status === "cancelled")
    return "未提交";
  if (status === "returned") return "被退回";
  if (status === "pending") return "审核中";
  return "状态已变化，请刷新";
};

const reviewPermission = "activity-review.read.request";
async function draftProgress(
  row: ActivityItem,
  isCurrent: () => boolean,
  globalRead: () => Promise<boolean>
) {
  if (hasPerms(reviewPermission)) {
    // 审核列表的标题是模糊搜索。严格按活动 ID 匹配，不能串到同名活动。
    for (let page = 1; isCurrent(); page++) {
      const { code, data } = await getDraftReviewHistory(
        row.organizationId,
        row.title,
        page
      );
      if (!isCurrent()) return "";
      if (
        code !== 0 ||
        !Array.isArray(data?.items) ||
        data.page !== page ||
        data.pageSize !== 20 ||
        !Number.isSafeInteger(data.total) ||
        data.total < 0 ||
        data.items.length !==
          Math.min(data.pageSize, data.total - (page - 1) * data.pageSize)
      )
        throw Error();
      const history = data.items.find(item => item.activityId === row.id);
      if (history) return draftLabel(history.status);
      if (!data.items.length || page * data.pageSize >= data.total) break;
    }
    // 无全局读权限时，空列表可能是组织范围裁剪，不能据此宣称未提交。
    if (await globalRead()) return "未提交";
  }
  if (!isCurrent()) return "";
  const managed = await getManagedChangeState(row.id).catch(() => null);
  if (
    managed?.code === 0 &&
    managed.data.activity.id === row.id &&
    managed.data.publishReview
  )
    return draftLabel(managed.data.publishReview.status);
  if (!isCurrent()) return "";
  const draft = await getSimpleDraft(row.id);
  if (draft.code === 0 && draft.data.activityId === row.id)
    return draftLabel(draft.data.review?.status ?? null);
  return "审核状态不可用";
}

export function useActivityProgress(rows: Ref<ActivityItem[]>) {
  const progress = ref<Record<string, Closeout>>({});
  const checking = ref<Record<string, boolean>>({});
  let revision = 0;
  watch(rows, () => {
    revision++;
    checking.value = {};
    progress.value = {};
  });
  async function checkProgress(row: ActivityItem) {
    if (checking.value[row.id] || !rows.value.includes(row)) return;
    const stamp = revision;
    const current = () => stamp === revision && rows.value.includes(row);
    checking.value[row.id] = true;
    try {
      if (row.statusCode === "draft") {
        const label = await draftProgress(row, current, async () => {
          const result = await getMyGlobalPermissions();
          return (
            result.code === 0 &&
            result.data.permissions.includes(reviewPermission)
          );
        }).catch(() => "审核状态不可用");
        if (current()) progress.value[row.id] = { label, blocked: false };
      } else if (isPendingCompletion(row)) {
        const result = await readCloseout(row.id);
        if (current()) progress.value[row.id] = result;
      }
    } finally {
      if (current()) checking.value[row.id] = false;
    }
  }
  return { progress, checking, checkProgress };
}
