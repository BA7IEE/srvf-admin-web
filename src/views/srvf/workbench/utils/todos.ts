import { ensureGlobalAccess } from "../../menu-access";
import { computed, onScopeDispose, ref, watch } from "vue";
import {
  createSharedComposable,
  useDocumentVisibility,
  useIntervalFn
} from "@vueuse/core";
import { getAllRegistrations } from "@/api/srvf-approval";
import { getPendingPublishReviews } from "@/api/srvf-activity-publish-review";
import { settlementReviewClient } from "@/api/srvf-settlement-review";
import { getDashboardSummary, type DashboardSummary } from "@/api/srvf-meta";
import { recentSessionEpoch, isCurrentSessionEpoch } from "@/utils/auth";
import { useUserStoreHook } from "@/store/modules/user";
import { visibleApprovalQueues, type ApprovalTask } from "./queues";
import type { QueueTotals } from "./queue-selection";

const requests = {
  registrations: () =>
    getAllRegistrations({ page: 1, pageSize: 1, statusCode: "pending" }),
  publish: () => getPendingPublishReviews(1, 1),
  settlements: () =>
    settlementReviewClient.AdminAttendanceSettlementsControllerList({
      page: 1,
      pageSize: 1,
      statusCode: "submitted"
    })
};

// 仅在当前登录会话内共享。布局和工作台同时挂载时只读取一轮。
export const useApprovalTodos = createSharedComposable(() => {
  const user = useUserStoreHook();
  const sessionReady = () =>
    Boolean(user.username && isCurrentSessionEpoch(recentSessionEpoch.value));
  const queues = computed(() =>
    sessionReady() ? visibleApprovalQueues() : []
  );
  const counts = ref<QueueTotals>({});
  const summary = ref<DashboardSummary | null>(null);
  const summaryLoading = ref(false);
  const summaryError = ref("");
  const readingQueues = ref(false);
  const visibility = useDocumentVisibility();
  let generation = 0;
  let current: Promise<void> | undefined;

  async function readTotal(task: ApprovalTask, round: number) {
    try {
      const { code, data } = await requests[task]();
      if (code !== 0 || !Number.isSafeInteger(data?.total) || data.total < 0)
        throw Error("待办数量不可用");
      if (round === generation) counts.value[task] = data.total;
    } catch {
      if (round === generation) delete counts.value[task];
    }
  }

  async function readSummary(round: number) {
    summaryLoading.value = true;
    summaryError.value = "";
    try {
      const { code, data } = await getDashboardSummary();
      if (code !== 0 || !data) throw Error("摘要不可用");
      if (round === generation) summary.value = data;
    } catch {
      if (round !== generation) return;
      summary.value = null;
      summaryError.value = "暂时无法查看工作台概览，仍可正常审批";
    } finally {
      if (round === generation) summaryLoading.value = false;
    }
  }

  function refresh(force = false) {
    if (!sessionReady()) return Promise.resolve();
    if (current && !force) return current;
    const round = ++generation;
    readingQueues.value = true;
    void readSummary(round);
    current = ensureGlobalAccess()
      .then(() => {
        if (round !== generation) return;
        return Promise.all(
          queues.value.map(queue => readTotal(queue.task, round))
        );
      })
      .then(() => {
        if (round !== generation) return;
        readingQueues.value = false;
        current = undefined;
      });
    return current;
  }

  watch(
    () => [
      recentSessionEpoch.value,
      user.username,
      user.permissions?.join(","),
      user.roles?.join(",")
    ],
    () => {
      generation++;
      current = undefined;
      counts.value = {};
      summary.value = null;
      summaryLoading.value = false;
      summaryError.value = "";
      readingQueues.value = false;
      if (sessionReady()) void refresh();
    },
    { immediate: true, flush: "sync" }
  );
  watch(visibility, state => {
    if (state === "visible" && user.username) void refresh();
  });
  useIntervalFn(() => {
    if (visibility.value === "visible" && user.username) void refresh();
  }, 60_000);
  onScopeDispose(() => {
    generation++;
  });
  return {
    queues,
    counts,
    readingQueues,
    summary,
    summaryLoading,
    summaryError,
    refresh
  };
});
