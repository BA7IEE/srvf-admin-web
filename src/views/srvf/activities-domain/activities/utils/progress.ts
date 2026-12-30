import { ref, watch, type Ref } from "vue";
import {
  ensureGlobalAccess,
  globalAccessFailed,
  globalAllowed
} from "@/views/srvf/menu-access";
import type { ActivityItem } from "@/api/srvf-activity";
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
      if (isPendingCompletion(row)) {
        const result = await readCloseout(row.id);
        if (current()) progress.value[row.id] = result;
      }
    } finally {
      if (current()) checking.value[row.id] = false;
    }
  }
  return { progress, checking, checkProgress };
}
