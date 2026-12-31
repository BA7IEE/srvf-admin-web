<script setup lang="ts">
import EffectiveAction from "./components/EffectiveAction.vue";
import RegistrationAttachmentsButton from "@/views/srvf/activities-domain/registrations/attachments-button.vue";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  nextTick,
  ref,
  computed,
  onMounted,
  onBeforeUnmount,
  watch
} from "vue";
import {
  type RouteLocationNormalized,
  useRoute,
  useRouter,
  onBeforeRouteLeave,
  onBeforeRouteUpdate
} from "vue-router";
import {
  createReusableTemplate,
  useEventListener,
  useMediaQuery
} from "@vueuse/core";
import { ElMessageBox } from "element-plus";
import {
  activityListPath,
  activityListQuery,
  activityListState
} from "./utils/list-context";
import { message } from "@/utils/message";
import { hasPerms, recentSessionEpoch } from "@/utils/auth";
import { PureTableBar } from "@/components/RePureTableBar";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import {
  SrvfDetailShell,
  SrvfFlowSteps,
  SrvfPermEmpty,
  useActionStates
} from "@/srvf-kit";
import { ensureGlobalAccess } from "@/views/srvf/menu-access";
import { readCloseout, canReadSettlement } from "./utils/progress";
import { settlementRoute, type Closeout } from "./utils/closeout";
import { useApprovalTodos } from "../../workbench/utils/todos";
import {
  ActivityScopeError,
  getActivity,
  type ActivityDetail
} from "@/api/srvf-activity";
import { REGISTRATION_BULK_MAX } from "@/api/srvf-registration";
import { openCompleteDialog, openCancelDialog } from "./utils/lifecycle";
import { useRegistrations } from "../registrations/utils/hook";
import {
  registrationIsCancellable,
  registrationIsRejectable
} from "../registrations/utils/row-actions";
import type { ActivityPositionItem } from "@/api/srvf-activity-position";
import { displayTime, deadlineText } from "./simple/state";
import { useActivityPositions } from "./positions/utils/hook";
import { useActivityFeedbacks } from "./feedbacks/utils/hook";
import { useActivityReconciliation } from "./reconciliation/utils/hook";
import EvidenceReview from "./checkins/EvidenceReview.vue";
import { useActivityCheckIns } from "./checkins/utils/hook";
import PublishedImages from "./components/PublishedImages.vue";
import ActivityCover from "./components/ActivityCover.vue";
import ActivityMarkdownView from "./components/ActivityMarkdownView.vue";
import ActivityRegistrationQuestions from "./components/ActivityRegistrationQuestions.vue";
import PublishedBodyChange from "./components/PublishedBodyChange.vue";
import SessionLocationEditor from "./components/SessionLocationEditor.vue";
import { markdownBody, simpleDraftPath } from "./simple/state";
import {
  activityVisibilityLabel,
  gradeLabel,
  registrationModeOptions
} from "./components/participation-settings";
import ActivityReadState from "./activity-read-state.vue";

import AddFill from "~icons/ri/add-circle-line";
import EditPen from "~icons/ep/edit-pen";
import InfoFilled from "~icons/ep/info-filled";

defineOptions({
  name: "SrvfActivityCockpit"
});

/** 实体 id 来自路由参数（该路由不入 keepAlive → 每次进来重新挂载，setup 取一次即可靠） */
const narrow = useMediaQuery("(max-width: 760px)");
const wide = useMediaQuery("(min-width: 1160px)");
const factColumns = computed(() => (narrow.value ? 1 : wide.value ? 3 : 2));

const route = useRoute();
const router = useRouter();
const activityId = route.params.id as string;
const questions = ref<InstanceType<typeof ActivityRegistrationQuestions>>();
const questionsPending = computed(
  () => !!questions.value?.busy || !!questions.value?.dirty
);
function protectQuestions(event: BeforeUnloadEvent) {
  if (!questionsPending.value) return;
  event.preventDefault();
  event.returnValue = "";
}
onMounted(() => window.addEventListener("beforeunload", protectQuestions));
onBeforeUnmount(() =>
  window.removeEventListener("beforeunload", protectQuestions)
);
async function canLeaveQuestions() {
  if (questions.value?.busy) {
    message("正在核对报名表，请稍等。", { type: "warning" });
    return false;
  }
  if (!questions.value?.dirty) return true;
  try {
    await ElMessageBox.confirm(
      "报名表还有修改没保存。离开后，这次修改会丢失。",
      "离开活动详情",
      {
        confirmButtonText: "放弃修改并离开",
        cancelButtonText: "继续编辑",
        closeOnHashChange: false,
        type: "warning"
      }
    );
    return !questions.value?.busy;
  } catch {
    return false;
  }
}
onBeforeRouteLeave(canLeaveQuestions);
onBeforeRouteUpdate(
  (to, from) => to.fullPath === from.fullPath || canLeaveQuestions()
);

/**
 * 活动生命周期条（UX 升级蓝图 §4.5-A）：把契约状态机 draft → published → completed
 * （cancelled 为分支态）画在页头。步骤标题查 activity_status 字典（不臆造状态名）,
 * 仅做展示——流转仍走「发布/取消」按钮与后端裁决。
 */
const lifecycle = computed(() => {
  const code = detail.value?.statusCode;
  if (!code || !Object.hasOwn(STATUS_TAG_TYPE, code)) return null;
  const cancelled = code === "cancelled";
  // terminated（提前终止）= published 之后的另一个异常终点，与 cancelled 同为分支态。
  // 少这一支时，已终止的活动会被画成「停在草稿」+ 终点写「已完结」，两处都在说假话。
  const terminated = code === "terminated";
  const steps = [
    { title: statusText("draft") },
    { title: statusText("published") },
    cancelled
      ? { title: statusText("cancelled") }
      : terminated
        ? { title: statusText("terminated") }
        : { title: statusText("completed") }
  ];
  if (code === "completed")
    return { steps, active: 3, status: "success" as const };
  if (cancelled || terminated)
    return { steps, active: 2, status: "error" as const };
  return {
    steps,
    active: code === "published" ? 1 : 0,
    status: "process" as const
  };
});

/** 共享字典：活动类型 / 活动状态 code → 中文 */
const dict = useSrvfDictStoreHook();
dict.ensureTypes(["activity_type", "activity_status"]);

/** 状态 code → tag 颜色（与活动列表同口径展示色；文案仍查 activity_status 字典，不臆造） */
const STATUS_TAG_TYPE: Record<
  string,
  "primary" | "success" | "info" | "warning" | "danger"
> = {
  draft: "info",
  published: "success",
  cancelled: "danger",
  completed: "primary",
  terminated: "danger"
};

/** 已知状态沿用字典种子文案；字典缺项时另保留已终止。 */
const STATUS_LABEL_FALLBACK: Record<string, string> = {
  draft: "草稿",
  published: "已发布",
  cancelled: "已取消",
  completed: "已完成",
  terminated: "已终止"
};

/** ActivityResponseDto 的录取方式，不同于报名开放方式。 */
const ALLOCATION_LABELS: Record<string, string> = {
  first_come: "先到先得",
  qualification_rank: "资格排序",
  lottery: "抽签"
};

/* ----------------------------- 头部：活动详情 + 发布/取消 ----------------------------- */
const detail = ref<(ActivityDetail & { allocationModeCode?: string }) | null>(
  null
);
const detailLoading = ref(false);
const draftState = ref<"pending" | "editable" | "unknown">("unknown");
const detailFailure = ref("");

function formatTime(value?: string | null) {
  return displayTime(value, "—");
}

function allocationText(code: string) {
  return Object.hasOwn(ALLOCATION_LABELS, code)
    ? ALLOCATION_LABELS[code]
    : "录取方式待核对";
}

function activityTypeText(code: string) {
  const label = dict.label("activity_type", code);
  if (typeof label === "string" && label !== code) return label;
  return code === "hiking" ? "徒步" : "活动类型待核对";
}

// 发布/取消/完结按真实 RBAC 码做按钮级显隐（与活动列表 hook 同码门；SUPER_ADMIN 全码故全可见）
const canPublish = hasPerms("activity.publish.record");
const canCancel = hasPerms("activity.cancel.record");
const canComplete = hasPerms("activity.complete.record");
const { refresh } = useApprovalTodos();
const closeout = ref<Closeout>();
const completeAccess = useActionStates();
const completeAction = "activity.complete.record";
const blocked = computed(
  () =>
    !closeout.value ||
    closeout.value.blocked ||
    completeAccess.isBlocked(activityId, completeAction)
);
let progressRequest = 0;
async function refreshProgress() {
  const read = ++progressRequest;
  closeout.value = undefined;
  if (
    !detail.value ||
    !["published", "completed"].includes(detail.value.statusCode)
  )
    return;
  if (showComplete.value)
    void completeAccess.load(
      completeAccess.buildItems("activity", [activityId], [completeAction])
    );
  const result = await readCloseout(activityId);
  if (read === progressRequest) closeout.value = result;
}

const closeoutHint = computed(() => {
  if (detail.value?.statusCode === "completed") return "活动已完结";
  if (detail.value?.phase !== "ended") return "活动尚未结束，暂不能完结";
  if (!canComplete) return "当前账号没有完结权限";
  if (!closeout.value) return "正在核对完结条件";
  if (completeAccess.isBlocked(activityId, completeAction))
    return completeAccess.blockTip(activityId, completeAction);
  if (closeout.value.blocked) return "请先完成结算入账，再完结活动";
  return closeout.value.label === "已入账"
    ? "可点击完结活动"
    : "暂未确认入账。无考勤的活动可尝试完结，提交时系统会复核";
});

/**
 * 仅在有完结权限、活动已发布且时间已结束时显示。phase 由后端判定。
 * 有考勤场次还须先完成结算入账。确认时由后端锁定活动并复核，失败展示具体原因。
 */
const showComplete = computed(
  () =>
    canComplete &&
    detail.value?.statusCode === "published" &&
    detail.value?.phase === "ended"
);

/** 状态 code → 中文：字典优先，字典没有的（如 terminated）落本地兜底，仍未知时提示核对。 */
function statusText(code?: string) {
  const label = dict.label("activity_status", code);
  if (!code || (typeof label === "string" && label !== code)) return label;
  return Object.hasOwn(STATUS_LABEL_FALLBACK, code)
    ? STATUS_LABEL_FALLBACK[code]
    : "状态待核对";
}
function statusType(code: string) {
  return Object.hasOwn(STATUS_TAG_TYPE, code) ? STATUS_TAG_TYPE[code] : "info";
}

/** 拉活动详情（GET /activities/{id}，[auth]-only；404 / 无权 → 头部退化为空态提示） */
let detailRound = 0;
watch(
  recentSessionEpoch,
  () => {
    detailRound++;
    detail.value = null;
    detailLoading.value = false;
    detailFailure.value = "登录信息已改变，请重新打开活动。";
  },
  { flush: "sync" }
);
onBeforeUnmount(() => detailRound++);
async function fetchDetail() {
  const request = ++detailRound;
  detail.value = null;
  draftState.value = "unknown";
  detailLoading.value = true;
  detailFailure.value = "";
  try {
    const { code, data } = await getActivity(activityId);
    if (request !== detailRound) return;
    if (code === 0) {
      detail.value = data;
      void refreshProgress();
    } else detailFailure.value = "未能读取活动，请返回列表重试";
  } catch (error: unknown) {
    if (request !== detailRound) return;
    detailFailure.value =
      error instanceof ActivityScopeError
        ? error.message
        : bizErrorMessage(error, "详情读取失败，请返回列表重试");
  } finally {
    if (request === detailRound) detailLoading.value = false;
  }
}

/** 完结（published → completed；唯一完结通路，与活动列表共用 openCompleteDialog；成功后重拉详情） */
function handleComplete() {
  if (!detail.value) return;
  openCompleteDialog(detail.value, () => {
    void refresh(true);
    void fetchDetail();
  });
}

function handleCancel() {
  if (!detail.value || questionsPending.value) return;
  openCancelDialog(detail.value, fetchDetail);
}

/* --------------- Tab：报名 / 概览（复用既有 hook，activityId 由路由参数注入；无活动下拉） --------------- */
const activeTab = ref<
  "registrations" | "overview" | "reconciliation" | "checkins"
>("overview");

const {
  canRead: regCanRead,
  canApprove: regCanApprove,
  canReject: regCanReject,
  canCancel: regCanCancel,
  canCreate: regCanCreate,
  loading: regLoading,
  readIssue: regReadIssue,
  columns: regColumns,
  dataList: regDataList,
  pagination: regPagination,
  statusMeta: regStatusMeta,
  onSearch: regOnSearch,
  registrationFilter,
  selectRegistrationFilter,
  openCreateDialog: regOpenCreateDialog,
  handleApprove: regHandleApprove,
  handleReject: regHandleReject,
  handleCancel: regHandleCancel,
  canReopen: regCanReopen,
  selectedPendingIds: regSelectedPendingIds,
  bulkSubmitting: regBulkSubmitting,
  onSelectionChange: regOnSelectionChange,
  handleBulkApprove: regHandleBulkApprove,
  handleBulkReject: regHandleBulkReject,
  handleReopen: regHandleReopen,
  canExport: regCanExport,
  exporting: regExporting,
  handleExport: regHandleExport,
  handleSizeChange: regHandleSizeChange,
  handleCurrentChange: regHandleCurrentChange
} = useRegistrations(activityId);

const hasPendingRegistrations = computed(() =>
  regDataList.value.some(row => row.statusCode === "pending")
);
const registrationBulkLimitReached = computed(
  () => regSelectedPendingIds.value.length > REGISTRATION_BULK_MAX
);

/* --------------- Tab：岗位（活动的子资源，复用范式 A hook，无独立菜单） --------------- */
const {
  canWrite: posCanWrite,
  loading: posLoading,
  loadFailed: posLoadFailed,
  columns: posColumns,
  values: positionValues,
  dataList: posDataList,
  setActivityWindow: posSetActivityWindow,
  onSearch: posOnSearch,
  openDialog: posOpenDialog,
  handleDelete: posHandleDelete
} = useActivityPositions(activityId);

const [DefineJobActions, JobActions] = createReusableTemplate<{
  row: ActivityPositionItem;
  size?: "small" | "default" | "large";
}>();
const pageRoot = ref<HTMLElement>();
const pageHeading = ref<HTMLElement>();
const positions = ref<HTMLElement>();
const formal = computed(
  () => !!detail.value && detail.value.statusCode !== "draft"
);
const phaseLabels: Record<ActivityDetail["phase"], string> = {
  upcoming: "未开始",
  ongoing: "进行中",
  ended: "已结束"
};
const schedule = computed(() => {
  if (!detail.value) return "";
  const start = displayTime(detail.value.startAt);
  const end = displayTime(detail.value.endAt);
  return (
    start +
    " – " +
    (start.slice(0, 10) === end.slice(0, 10) ? end.slice(11) : end)
  );
});
function retryPositions() {
  if (formal.value) positions.value?.focus({ preventScroll: true });
  void posOnSearch();
}
async function showPositions() {
  activeTab.value = "overview";
  await nextTick();
  positions.value?.focus({ preventScroll: true });
  positions.value?.scrollIntoView({ block: "start" });
}

/* --------------- Tab：评价（只读；汇总卡 + 五星分布 + 实名列表） --------------- */
const {
  canRead: feedbackGranted,
  loading: fbLoading,
  loadFailed: fbLoadFailed,
  retryFailedLoad: fbRetryFailedLoad,
  summaryLoading: fbSummaryLoading,
  summaryFailed: fbSummaryFailed,
  fetchSummary: fbFetchSummary,
  summary: fbSummary,
  ratingBars: fbRatingBars,
  feedbackRatePercent: fbRatePercent,
  columns: fbColumns,
  dataList: fbDataList,
  pagination: fbPagination,
  refresh: fbRefresh,
  handleSizeChange: fbHandleSizeChange,
  handleCurrentChange: fbHandleCurrentChange
} = useActivityFeedbacks(activityId);

/** 平均星级展示：无评价（avgRating 为 null）时出「—」，不要显示成 0 分 */
function avgRatingFormatter(value: number | string) {
  return fbSummary.value?.avgRating == null ? "—" : String(value);
}

/* --------------- Tab：参与核对（核对部分仅 completed 可调） --------------- */
const {
  canRead: recCanRead,
  isCompleted: recIsCompleted,
  setActivityStatus: recSetActivityStatus,
  loading: recLoading,
  summary: recSummary,
  participants: recParticipants,
  attendanceRatePercent: recAttendanceRate,
  outcomeMeta: recOutcomeMeta,
  columns: recColumns,
  onSearch: recOnSearch
} = useActivityReconciliation(activityId);

const durationBuckets = computed(() => {
  const histogram = recSummary.value?.durationHistogram;
  if (!histogram) return [];

  const buckets = [
    { label: "少于 2 小时", count: histogram.under2Hours },
    { label: "2 至不足 4 小时", count: histogram.from2To4Hours },
    { label: "4 至不足 8 小时", count: histogram.from4To8Hours },
    { label: "8 小时及以上", count: histogram.atLeast8Hours }
  ];
  const total = buckets.reduce((sum, bucket) => sum + bucket.count, 0);
  return total
    ? buckets.map(bucket => ({
        ...bucket,
        share: (bucket.count / total) * 100
      }))
    : [];
});

/* --------------- Tab：GPS 打卡（证据只读） --------------- */
const {
  canRead: checkInsGranted,
  loading: ciLoading,
  loadFailed: ciLoadFailed,
  retryFailedLoad: ciRetryFailedLoad,
  columns: ciColumns,
  dataList: ciDataList,
  pagination: ciPagination,
  rowFlags: ciRowFlags,
  onSearch: ciOnSearch,
  handleSizeChange: ciHandleSizeChange,
  handleCurrentChange: ciHandleCurrentChange
} = useActivityCheckIns(activityId);

// 打卡、评价与结算是全局读权。参与核对继续按本场资源授权。
const ciCanRead = computed(() => checkInsGranted && canReadSettlement());
const fbCanRead = computed(() => feedbackGranted && canReadSettlement());
const nextTab = computed(() => {
  const activity = detail.value;
  if (!activity) return null;
  if (activity.statusCode === "completed" && recCanRead) {
    return { name: "reconciliation", label: "核对参与情况" } as const;
  }
  if (activity.statusCode !== "published") return null;
  if (
    regCanRead &&
    (regCanApprove || regCanReject) &&
    activity.phase === "upcoming"
  )
    return { name: "registrations", label: "查看待审报名" } as const;
  if (activity.phase === "upcoming" && regCanRead) {
    return { name: "registrations", label: "查看报名" } as const;
  }
  if (
    (activity.phase === "ongoing" || activity.phase === "ended") &&
    ciCanRead.value
  ) {
    return { name: "checkins", label: "查看打卡凭据" } as const;
  }
  return null;
});

function returnToList() {
  return router.push({
    path: activityListPath,
    query: activityListQuery(route.query),
    state: activityListState(route.query)
  });
}

const returnInputs = [
  "wheel",
  "touchstart",
  "touchmove",
  "pointerdown",
  "keydown",
  "focusin",
  "scroll"
];
const entry = router.options.history.state;
const origin = activityListState(route.query).srvfActivityList;
const entryEpoch = recentSessionEpoch.value;
let backTarget: RouteLocationNormalized | undefined;
let leavingDetail = false;
let pendingReturn: AbortController | undefined;

// 后退在守卫前已换到上一项，页首 push 则还在详情项。只认列表写入的同一份行记录。
if (
  origin?.view === "formal" &&
  origin.focus === activityId &&
  origin.position &&
  origin.scrollTop
) {
  onBeforeRouteLeave((to, from) => {
    backTarget = undefined;
    const previous = router.options.history.state;
    const saved = activityListState(to.query).srvfActivityList;
    if (
      to.path === activityListPath &&
      !to.redirectedFrom &&
      entry.current === from.fullPath &&
      entry.back === to.fullPath &&
      previous.current === to.fullPath &&
      previous.forward === from.fullPath &&
      typeof entry.position === "number" &&
      Number.isSafeInteger(entry.position) &&
      previous.position === entry.position - 1 &&
      recentSessionEpoch.value === entryEpoch &&
      saved &&
      Object.keys(origin).length === Object.keys(saved).length &&
      Object.keys(origin).every(key => origin[key] === saved[key])
    )
      backTarget = to;
  });
  // 守卫确认期间也允许用户接手。组件卸载后由下方短期监听接续。
  useEventListener(
    () => pageRoot.value?.closest<HTMLElement>(".el-scrollbar__wrap"),
    returnInputs,
    () => {
      backTarget = undefined;
    },
    { passive: true }
  );
}

onBeforeUnmount(() => {
  leavingDetail = true;
  if (
    backTarget &&
    backTarget === router.currentRoute.value &&
    recentSessionEpoch.value === entryEpoch &&
    !pendingReturn
  )
    prepareReturn()?.observe();
});

async function returnFromFooter() {
  if (pendingReturn || leavingDetail) return;
  const pending = prepareReturn();
  if (!pending) return returnToList();
  try {
    const failure = await returnToList();
    if (failure) pending.release();
    else pending.observe();
  } catch (error) {
    pending.release();
    throw error;
  }
}

function prepareReturn() {
  const root = pageRoot.value;
  const parent = root?.parentElement;
  const wrap = root?.closest<HTMLElement>(".el-scrollbar__wrap");
  const saved = activityListState(route.query).srvfActivityList;
  if (
    !root ||
    !parent ||
    !wrap ||
    !wrap.scrollTop ||
    saved?.view !== "formal" ||
    saved.focus !== activityId
  )
    return;

  const epoch = recentSessionEpoch.value;
  const account = saved.account;
  const inputs = new AbortController();
  let observer: MutationObserver | undefined;
  function release() {
    inputs.abort();
    observer?.disconnect();
    if (pendingReturn === inputs) pendingReturn = undefined;
  }

  pendingReturn = inputs;
  for (const event of returnInputs) {
    wrap.addEventListener(event, release, {
      passive: true,
      signal: inputs.signal
    });
  }
  return { observe, release };

  function observe() {
    const target = router.currentRoute.value;
    if (
      inputs.signal.aborted ||
      !leavingDetail ||
      target.redirectedFrom ||
      target.path !== activityListPath ||
      !root.isConnected ||
      root.parentElement !== parent
    )
      return release();

    // out-in 动画下卸载钩子早于 DOM 移除。只在旧页真正退出时清残留，
    // 避免长页收缩产生非零 scroll，被新列表当成用户已经接手。
    const removal = new MutationObserver(() => {
      if (inputs.signal.aborted || root.parentElement === parent) return;
      release();
      const current = activityListState(route.query).srvfActivityList;
      if (
        !root.isConnected &&
        wrap.isConnected &&
        router.currentRoute.value === target &&
        recentSessionEpoch.value === epoch &&
        current?.view === "formal" &&
        current.account === account &&
        current.focus === activityId &&
        document.activeElement === document.body &&
        wrap.scrollTop > 0
      )
        wrap.scrollTop = 0;
    });
    observer = removal;
    try {
      removal.observe(parent, { childList: true });
    } catch (error) {
      release();
      throw error;
    }
  }
}

async function openNextTab() {
  const target = nextTab.value;
  if (!target) return;
  activeTab.value = target.name;
  if (target.name === "registrations" && (regCanApprove || regCanReject)) {
    void selectRegistrationFilter("pending");
  }
  await nextTick();
  const tab = pageRoot.value?.querySelector<HTMLElement>(
    '.cockpit-tabs > .el-tabs__header [role="tab"][aria-selected="true"]'
  );
  tab?.focus({ preventScroll: true });
  tab?.scrollIntoView({ block: "start", inline: "nearest" });
}

function countedLabel(label: string, total?: number) {
  return total && total > 0 ? `${label} (${total})` : label;
}

onMounted(async () => {
  await Promise.all([fetchDetail(), ensureGlobalAccess()]);
  if (!detail.value) {
    if (
      route.query.view === "formal" &&
      document.activeElement === document.body
    )
      pageRoot.value?.querySelector<HTMLElement>(".detail-back")?.focus();
    return;
  }
  activeTab.value = nextTab.value?.name ?? "overview";
  if (formal.value && document.activeElement === document.body)
    pageHeading.value?.focus();
  // 岗位时段的即时校验要拿活动时间窗做参照，故等详情到手后再喂给岗位 hook
  posSetActivityWindow(detail.value?.startAt, detail.value?.endAt);
  // onSearch 自带 canRead + activityId 守卫；activityId 已由路由注入，有读码即加载相应数据
  regOnSearch();
  posOnSearch();
  if (fbCanRead.value) fbRefresh();
  // 核对 hook 要先知道活动状态,才能决定发不发 reconciliation 那个 completed-only 端点
  recSetActivityStatus(detail.value?.statusCode);
  recOnSearch();
  if (ciCanRead.value) ciOnSearch();
});
</script>

<template>
  <div ref="pageRoot" class="main" :class="{ 'formal-detail': formal }">
    <span v-if="detailLoading" class="sr-only" role="status">
      正在读取活动详情
    </span>
    <SrvfDetailShell
      :loading="detailLoading"
      :found="!!detail"
      compact
      wrap
      :not-found-text="detailFailure || '未找到该活动或无权查看'"
      back-text="返回活动列表"
      @back="returnToList"
    >
      <template #title>
        <h1
          ref="pageHeading"
          :tabindex="formal ? -1 : undefined"
          class="srvf-page-title cockpit-header__name"
          :title="detail.title"
        >
          {{ detail.title }}
        </h1>
        <span v-if="detail.statusCode === 'published'" class="activity-phase">
          {{ phaseLabels[detail.phase] ?? "时间待核实" }}
        </span>
        <el-tag
          class="cockpit-status"
          :type="statusType(detail.statusCode)"
          :title="detail.statusCode"
        >
          {{ statusText(detail.statusCode) }}
        </el-tag>
      </template>
      <template #actions>
        <span
          v-if="questions?.dirty"
          class="text-sm text-(--el-color-warning)"
          role="status"
          >报名表有修改，请先保存或放弃，再发布或取消活动。</span
        >
        <el-button
          v-if="detail.statusCode === 'draft'"
          :disabled="questions?.busy"
          @click="
            router.push({
              path: simpleDraftPath(activityId),
              query: {
                ...activityListQuery(route.query),
                edit: draftState === 'editable' ? '1' : undefined
              },
              state: activityListState(route.query)
            })
          "
          >打开本人草稿</el-button
        >
        <EffectiveAction
          v-if="canPublish && detail.statusCode === 'published'"
          :id="activityId"
          status-code="published"
          :disabled="questionsPending"
          :version="detail.statusCode"
          @invalid="fetchDetail"
          @done="fetchDetail"
        />
        <el-button
          v-if="showComplete"
          type="primary"
          :disabled="blocked"
          @click="handleComplete"
        >
          完结活动
        </el-button>
        <el-button v-else-if="nextTab" type="primary" @click="openNextTab">
          {{ nextTab.label }}
        </el-button>
        <el-dropdown
          v-if="canCancel && detail.statusCode !== 'cancelled'"
          trigger="click"
          :disabled="questionsPending"
          @command="handleCancel"
        >
          <el-button :disabled="questionsPending">更多操作</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="cancel">
                <span class="cockpit-danger">取消这场活动</span>
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </template>
      <template #overview>
        <div
          v-if="
            detail.phase === 'ended' &&
            ['published', 'completed'].includes(detail.statusCode)
          "
          class="settlement-progress"
          role="status"
        >
          <strong>结算进度</strong>
          <el-tag
            :type="
              closeout?.blocked
                ? 'warning'
                : closeout?.label === '已入账'
                  ? 'success'
                  : 'info'
            "
          >
            {{ closeout?.label ?? "读取中…" }}
          </el-tag>
          <small class="text-(--el-text-color-secondary)">{{
            closeoutHint
          }}</small>
          <RouterLink
            v-if="canReadSettlement()"
            class="srvf-list-link"
            :to="settlementRoute(activityId)"
            >查看结算审核进度</RouterLink
          >
          <el-button
            v-if="canReadSettlement()"
            link
            :disabled="!closeout"
            @click="refreshProgress"
            >刷新进度</el-button
          >
        </div>
        <div v-if="formal" class="formal-overview" aria-label="活动摘要">
          <div>
            <span>整场时间（北京时间）</span>
            <strong>{{ schedule }}</strong>
          </div>
          <div>
            <span>{{ detail.isOnline ? "线上参与方式" : "地点" }}</span>
            <strong>{{ detail.location || "未填写" }}</strong>
            <p
              v-if="
                !detail.isOnline && detail.location && detail.locationSupplement
              "
            >
              具体集合点 · {{ detail.locationSupplement }}
            </p>
          </div>
          <el-button plain @click="showPositions">查看岗位</el-button>
          <dl>
            <div>
              <dt>活动类型</dt>
              <dd>
                {{
                  detail.activityTypeDisplayName ||
                  activityTypeText(detail.activityTypeCode)
                }}
              </dd>
            </div>
            <div>
              <dt>整场名额</dt>
              <dd>{{ detail.capacity ?? "不限" }}</dd>
            </div>
            <div>
              <dt>报名截止</dt>
              <dd>{{ deadlineText(detail.registrationDeadline) }}</dd>
            </div>
          </dl>
        </div>
        <el-descriptions
          v-else
          border
          :column="factColumns"
          :label-width="116"
          class="srvf-facts mt-3"
          aria-label="活动摘要"
        >
          <el-descriptions-item label="活动类型">
            {{
              detail.activityTypeDisplayName ||
              activityTypeText(detail.activityTypeCode)
            }}
          </el-descriptions-item>
          <el-descriptions-item label="开始时间">{{
            formatTime(detail.startAt)
          }}</el-descriptions-item>
          <el-descriptions-item label="结束时间">{{
            formatTime(detail.endAt)
          }}</el-descriptions-item>
          <el-descriptions-item label="名额">{{
            detail.capacity ?? "不限"
          }}</el-descriptions-item>
          <el-descriptions-item label="报名截止">{{
            deadlineText(detail.registrationDeadline)
          }}</el-descriptions-item>
          <el-descriptions-item
            :label="detail.isOnline ? '线上参与方式' : '地点'"
          >
            {{ detail.location || "—" }}
            <small
              v-if="
                !detail.isOnline && detail.location && detail.locationSupplement
              "
              class="block text-(--el-text-color-secondary)"
            >
              具体集合点 · {{ detail.locationSupplement }}
            </small>
          </el-descriptions-item>
        </el-descriptions>
        <div class="activity-progress">
          <SrvfFlowSteps
            v-if="lifecycle"
            simple
            class="cockpit-flow"
            :steps="lifecycle.steps"
            :active="lifecycle.active"
            :process-status="lifecycle.status"
          />
          <p v-if="detail.statusCode === 'draft' && draftState === 'pending'">
            等待发布审核。由发布审核人处理，批准前仍是草稿。
          </p>
          <p
            v-else-if="
              detail.statusCode === 'draft' && draftState === 'editable'
            "
          >
            继续编辑原稿，发布前核对场次、岗位和成果要求。
          </p>
          <p
            v-else-if="
              detail.statusCode === 'published' &&
              detail.phase === 'upcoming' &&
              regCanRead
            "
          >
            报名资格与录取分开核对。按场次查看录取和候补结果。
          </p>
          <p
            v-else-if="
              detail.statusCode === 'published' && detail.phase === 'ongoing'
            "
          >
            现场由负责人或考勤协办在手机「签到与考勤」按场次办理。场次截止后，负责人可按实际名单核实到离。
          </p>
          <p
            v-else-if="
              detail.phase === 'ended' &&
              ['published', 'terminated'].includes(detail.statusCode)
            "
          >
            负责人可在手机核对考勤，送审前请确认名单和时长。
          </p>
        </div>
        <SessionLocationEditor
          v-if="detail.statusCode === 'draft'"
          :key="activityId + ':' + detail.statusCode"
          :activity-id="activityId"
          :status="detail.statusCode"
          @draft-state="draftState = $event"
        />
      </template>

      <el-card v-if="detail" shadow="never" class="activity-sections">
        <el-tabs v-model="activeTab" class="cockpit-tabs">
          <el-tab-pane label="基本信息" name="overview">
            <el-descriptions
              border
              :column="factColumns"
              :label-width="116"
              class="srvf-facts"
              aria-label="基本信息"
            >
              <el-descriptions-item
                v-if="detail.allocationModeCode"
                label="录取方式"
              >
                {{ allocationText(detail.allocationModeCode) }}
              </el-descriptions-item>
              <el-descriptions-item label="活动可见范围">
                {{
                  activityVisibilityLabel(detail.visibilityCode) ?? "无法识别"
                }}
              </el-descriptions-item>
              <el-descriptions-item label="报名方式">
                {{
                  registrationModeOptions.find(
                    option => option.value === detail?.registrationModeCode
                  )?.label ??
                  (detail.isPublicRegistration ? "公开报名" : "仅管理员")
                }}
              </el-descriptions-item>
              <el-descriptions-item label="性别限制">
                {{
                  detail.genderRequirementCode === "male"
                    ? "仅男"
                    : detail.genderRequirementCode === "female"
                      ? "仅女"
                      : "不限"
                }}
              </el-descriptions-item>
              <el-descriptions-item
                v-if="detail.gradeCodes"
                label="队员等级限制"
              >
                {{ gradeLabel(detail.gradeCodes) }}
              </el-descriptions-item>
              <el-descriptions-item label="需保险">
                {{ detail.requiresInsurance ? "需要" : "不需要" }}
              </el-descriptions-item>
            </el-descriptions>

            <div class="activity-reading">
              <section v-if="markdownBody(detail.content)">
                <h2 class="srvf-section-title mb-2!">详情正文</h2>
                <ActivityMarkdownView
                  :activity-id="activityId"
                  :content="detail.content"
                />
              </section>
              <PublishedImages
                v-if="detail.statusCode === 'published'"
                :key="detail.id"
                :detail="detail"
                @changed="fetchDetail"
              />
              <section
                v-else-if="
                  detail.coverImageUrl ||
                  (detail.statusCode === 'draft' &&
                    hasPerms('activity.update.record'))
                "
              >
                <h2 class="srvf-section-title mb-2!">活动封面</h2>
                <ActivityCover
                  :activity-id="activityId"
                  :cover-url="detail.coverImageUrl"
                  :editable="
                    detail.statusCode === 'draft' &&
                    hasPerms('activity.update.record')
                  "
                  @changed="fetchDetail"
                />
              </section>
            </div>
            <PublishedBodyChange
              v-if="detail.statusCode === 'published'"
              :activity-id="activityId"
            />
            <section
              v-if="
                detail.statusCode === 'draft' &&
                hasPerms('activity.update.record')
              "
              class="activity-questions"
            >
              <h2 class="srvf-section-title mb-2!">报名表</h2>
              <ActivityRegistrationQuestions
                :key="activityId"
                ref="questions"
                :activity-id="activityId"
              />
            </section>
            <DefineJobActions v-slot="{ row, size: btnSize }">
              <el-button
                v-if="posCanWrite"
                class="reset-margin"
                link
                :size="btnSize"
                :icon="useRenderIcon(EditPen)"
                @click="posOpenDialog('编辑', row)"
              >
                编辑
              </el-button>
              <el-button
                v-if="posCanWrite"
                class="reset-margin"
                link
                type="danger"
                :size="btnSize"
                @click="posHandleDelete(row)"
              >
                删除
              </el-button>
            </DefineJobActions>
            <section
              ref="positions"
              :aria-busy="posLoading"
              aria-label="活动岗位"
              tabindex="-1"
              class="job-section"
            >
              <PureTableBar
                class="activity-table"
                title="活动岗位"
                :columns="posColumns"
                @refresh="posOnSearch"
              >
                <template v-if="formal" #title>
                  <h3 class="job-title">活动岗位</h3>
                </template>
                <template #buttons>
                  <el-button
                    v-if="posCanWrite"
                    type="primary"
                    :icon="useRenderIcon(AddFill)"
                    @click="posOpenDialog('新建')"
                  >
                    新建岗位
                  </el-button>
                </template>
                <template v-slot="{ size, dynamicColumns }">
                  <pure-table
                    row-key="activityPositionId"
                    :adaptive="!formal"
                    class="srvf-adaptive-table"
                    :class="{ 'compact-empty': !posDataList.length }"
                    :adaptiveConfig="{ offsetBottom: 108 }"
                    align-whole="left"
                    table-layout="fixed"
                    :loading="posLoading"
                    :size="size"
                    :data="posDataList"
                    :show-header="!formal || !narrow"
                    :columns="
                      formal && narrow
                        ? [{ slot: 'job', label: '活动岗位' }]
                        : dynamicColumns
                    "
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                  >
                    <template #job="{ row }">
                      <dl class="job-fields">
                        <template
                          v-for="field in dynamicColumns"
                          :key="field.prop || field.slot"
                        >
                          <div
                            v-if="field.prop"
                            :class="{
                              'job-name': field.prop === 'name',
                              'job-time': field.prop === 'startAt'
                            }"
                          >
                            <dt>{{ field.label }}</dt>
                            <dd>{{ positionValues[field.prop](row) }}</dd>
                          </div>
                          <div
                            v-else-if="
                              field.slot === 'operation' && posCanWrite
                            "
                            class="job-actions"
                          >
                            <dt class="sr-only">操作</dt>
                            <dd><JobActions :row="row" :size="size" /></dd>
                          </div>
                        </template>
                      </dl>
                    </template>
                    <template #empty>
                      <ActivityReadState
                        :loading="posLoading"
                        :failed="posLoadFailed"
                        empty-text="还没有岗位"
                        error-text="暂时无法读取活动岗位"
                        @retry="retryPositions"
                      />
                    </template>
                    <template #operation="{ row, size: btnSize }"
                      ><JobActions :row="row" :size="btnSize"
                    /></template>
                  </pure-table>
                </template>
              </PureTableBar>
            </section>
          </el-tab-pane>

          <el-tab-pane
            :label="
              countedLabel(
                '报名',
                regCanRead && !registrationFilter
                  ? regPagination.total
                  : undefined
              )
            "
            name="registrations"
          >
            <template v-if="regCanRead">
              <p v-if="regReadIssue && regDataList.length" role="alert">
                {{ regReadIssue }}，下方是上次的记录。<el-button
                  link
                  @click="regOnSearch()"
                  >重新加载</el-button
                >
              </p>
              <el-alert
                v-if="detail.allocationModeCode === 'first_come'"
                class="mb-3"
                type="info"
                :closable="false"
                show-icon
                title="名额满了会自动转候补"
              >
                <span class="text-xs/5">
                  开场前释放名额时，按候补规则递补。请以实际录取结果为准。
                </span>
              </el-alert>

              <el-radio-group
                aria-label="报名状态"
                :model-value="registrationFilter"
                :disabled="regBulkSubmitting"
                @change="
                  value =>
                    selectRegistrationFilter(value as typeof registrationFilter)
                "
              >
                <el-radio-button label="全部报名" value="" />
                <el-radio-button label="待审核" value="pending" />
                <el-radio-button label="已通过" value="pass" />
                <el-radio-button label="候补" value="waitlisted" />
              </el-radio-group>
              <PureTableBar
                class="activity-table"
                title="报名记录"
                :columns="regColumns"
                @refresh="regOnSearch"
              >
                <template #buttons>
                  <el-button
                    v-if="regCanCreate"
                    type="primary"
                    :icon="useRenderIcon(AddFill)"
                    @click="regOpenCreateDialog"
                  >
                    代报名
                  </el-button>
                  <el-button
                    v-if="regCanExport"
                    :loading="regExporting === 'pass'"
                    :disabled="!!regExporting"
                    @click="regHandleExport('pass')"
                  >
                    导出通过名单
                  </el-button>
                  <el-button
                    v-if="regCanExport"
                    :loading="regExporting === 'all'"
                    :disabled="!!regExporting"
                    @click="regHandleExport('all')"
                  >
                    导出全部
                  </el-button>
                </template>
                <template v-slot="{ size, dynamicColumns }">
                  <div
                    v-if="
                      (regCanApprove || regCanReject) &&
                      regDataList.length &&
                      !regLoading
                    "
                    class="registration-bulk"
                  >
                    <span role="status">
                      <template v-if="regSelectedPendingIds.length">
                        已选 {{ regSelectedPendingIds.length }} 条待审核报名
                        <span v-if="registrationBulkLimitReached">
                          ，每次最多处理 {{ REGISTRATION_BULK_MAX }} 条
                        </span>
                      </template>
                      <template v-else-if="hasPendingRegistrations">
                        勾选待审核的报名后可批量处理
                      </template>
                      <template v-else>本页没有待审核的报名</template>
                    </span>
                    <div
                      v-if="regSelectedPendingIds.length"
                      class="registration-bulk__actions"
                    >
                      <el-button
                        v-if="regCanApprove"
                        type="primary"
                        :loading="regBulkSubmitting"
                        :disabled="registrationBulkLimitReached"
                        @click="regHandleBulkApprove"
                      >
                        批量通过
                      </el-button>
                      <el-button
                        v-if="regCanReject"
                        type="danger"
                        plain
                        :disabled="
                          regBulkSubmitting || registrationBulkLimitReached
                        "
                        @click="regHandleBulkReject"
                      >
                        批量驳回
                      </el-button>
                    </div>
                  </div>
                  <pure-table
                    row-key="id"
                    adaptive
                    class="srvf-adaptive-table"
                    :class="{
                      'compact-empty':
                        !regDataList.length && !regPagination.total
                    }"
                    :adaptiveConfig="{ offsetBottom: 108 }"
                    align-whole="left"
                    table-layout="auto"
                    :loading="regLoading"
                    :size="size"
                    :data="regDataList"
                    :columns="dynamicColumns"
                    :pagination="{
                      ...regPagination,
                      hideOnSinglePage: !regPagination.total
                    }"
                    :paginationSmall="size === 'small' ? true : false"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                    @selection-change="regOnSelectionChange"
                    @page-size-change="regHandleSizeChange"
                    @page-current-change="regHandleCurrentChange"
                  >
                    <template #empty>
                      <el-empty
                        v-if="!regLoading && !regReadIssue"
                        class="srvf-empty-compact"
                        :description="
                          registrationFilter
                            ? '当前筛选下没有报名记录'
                            : '暂无报名记录'
                        "
                      />
                      <p v-if="regReadIssue" role="alert">
                        {{ regReadIssue }}
                        <el-button link @click="regOnSearch()"
                          >重新加载</el-button
                        >
                      </p>
                    </template>
                    <template #statusCode="{ row }">
                      <el-tag :type="regStatusMeta(row.statusCode).type">
                        {{ regStatusMeta(row.statusCode).text }}
                      </el-tag>
                    </template>
                    <template #operation="{ row }">
                      <RegistrationAttachmentsButton
                        v-if="regCanApprove"
                        :activity-id="row.activityId"
                        :registration-id="row.id"
                      />
                      <el-button
                        v-if="regCanApprove && row.statusCode === 'pending'"
                        class="reset-margin"
                        link
                        type="success"
                        :size="size"
                        @click="regHandleApprove(row)"
                      >
                        审核通过
                      </el-button>
                      <el-button
                        v-if="
                          regCanReject &&
                          registrationIsRejectable(row.statusCode)
                        "
                        class="reset-margin"
                        link
                        type="danger"
                        :size="size"
                        @click="regHandleReject(row)"
                      >
                        审核拒绝
                      </el-button>
                      <el-dropdown
                        v-if="
                          (regCanReopen && row.statusCode === 'reject') ||
                          (regCanCancel &&
                            registrationIsCancellable(row.statusCode))
                        "
                        trigger="click"
                      >
                        <el-button link :size="size">更多</el-button>
                        <template #dropdown>
                          <el-dropdown-menu>
                            <el-dropdown-item
                              v-if="regCanReopen && row.statusCode === 'reject'"
                              @click="regHandleReopen(row)"
                            >
                              退回待审
                            </el-dropdown-item>
                            <el-dropdown-item
                              v-if="
                                regCanCancel &&
                                registrationIsCancellable(row.statusCode)
                              "
                              @click="regHandleCancel(row)"
                            >
                              代取消
                            </el-dropdown-item>
                          </el-dropdown-menu>
                        </template>
                      </el-dropdown>
                    </template>
                  </pure-table>
                </template>
              </PureTableBar>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看报名记录"
              code="activity-registration.read.record"
            />
          </el-tab-pane>

          <el-tab-pane
            v-if="ciCanRead"
            :label="
              countedLabel(
                '签到与考勤',
                ciCanRead ? ciPagination.total : undefined
              )
            "
            name="checkins"
          >
            <template v-if="ciCanRead">
              <EvidenceReview :activity-id="activityId" />
              <p class="ci-privacy">
                凭据条数不等于到场人数。请按场次和人员核对，缺少场次信息的记录需另行确认。
              </p>

              <PureTableBar
                class="activity-table"
                title="打卡记录"
                :columns="ciColumns"
                @refresh="ciOnSearch"
              >
                <template v-slot="{ size, dynamicColumns }">
                  <!-- 同上：上方有说明文字，不用自适应高度 -->
                  <pure-table
                    row-key="id"
                    :max-height="480"
                    align-whole="left"
                    table-layout="auto"
                    :loading="ciLoading"
                    :size="size"
                    :data="ciDataList"
                    :columns="dynamicColumns"
                    :pagination="{
                      ...ciPagination,
                      hideOnSinglePage: !ciPagination.total
                    }"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                    @page-size-change="ciHandleSizeChange"
                    @page-current-change="ciHandleCurrentChange"
                  >
                    <template #empty>
                      <ActivityReadState
                        :loading="ciLoading"
                        :failed="ciLoadFailed"
                        empty-text="还没有打卡记录"
                        error-text="暂时无法读取打卡记录"
                        @retry="ciRetryFailedLoad"
                      />
                    </template>
                    <template #flags="{ row }">
                      <template v-if="ciRowFlags(row).length">
                        <el-tooltip
                          v-for="f in ciRowFlags(row)"
                          :key="f.key"
                          :content="f.tip"
                          placement="top"
                        >
                          <el-tag type="warning" size="small" class="mr-1">
                            {{ f.text }}
                          </el-tag>
                        </el-tooltip>
                      </template>
                      <el-tag v-else type="success" size="small">正常</el-tag>
                    </template>
                  </pure-table>
                </template>
              </PureTableBar>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看打卡记录"
              code="attendance.read.sheet"
            />
          </el-tab-pane>

          <el-tab-pane
            v-if="recCanRead || fbCanRead"
            :label="fbCanRead ? '参与核对与评价' : '参与核对'"
            name="reconciliation"
          >
            <h2 class="srvf-section-title mb-3!">参与核对</h2>
            <template v-if="recCanRead">
              <el-card v-loading="recLoading" shadow="never" class="mb-4">
                <template #header>
                  <span>参与合计</span>
                  <el-tooltip placement="top">
                    <template #content>
                      <div class="rec-tip">
                        活动完结后，报名已通过且没有任何考勤记录的队员计为未到场。<br />
                        已取消的报名不计入未到场。<br />
                        没有报名记录但有考勤记录的队员计为临时参加。<br />
                        这里显示已生效的时长与贡献值。
                      </div>
                    </template>
                    <el-icon class="rec-tip__icon"><InfoFilled /></el-icon>
                  </el-tooltip>
                </template>
                <div v-if="recSummary" class="fb-summary rec-summary">
                  <el-statistic
                    title="报名总数"
                    :value="recSummary.registrationCounts.total"
                  />
                  <el-statistic
                    title="已通过"
                    :value="recSummary.registrationCounts.pass"
                  />
                  <el-statistic
                    title="候补中"
                    :value="recSummary.registrationCounts.waitlisted"
                  />
                  <el-statistic
                    title="实际到场"
                    :value="recSummary.attendeeCount"
                  />
                  <el-statistic
                    title="未到场"
                    :value="recSummary.noShowCount"
                  />
                  <el-statistic
                    title="到场率"
                    :value="recAttendanceRate"
                    suffix="%"
                  />
                </div>
                <section
                  v-if="recSummary"
                  class="duration-summary"
                  aria-labelledby="approved-duration-heading"
                >
                  <div class="duration-summary__heading">
                    <h3 id="approved-duration-heading" class="srvf-subtitle">
                      正式服务时长
                    </h3>
                    <span>合计 {{ recSummary.totalServiceHours }} 小时</span>
                    <span>贡献值 {{ recSummary.totalContributionPoints }}</span>
                  </div>
                  <dl
                    v-if="durationBuckets.length"
                    class="duration-summary__buckets"
                  >
                    <div v-for="bucket in durationBuckets" :key="bucket.label">
                      <dt>{{ bucket.label }}</dt>
                      <dd>{{ bucket.count }} 人</dd>
                      <div class="duration-summary__track" aria-hidden="true">
                        <span :style="{ width: bucket.share + '%' }" />
                      </div>
                    </div>
                  </dl>
                  <el-empty
                    v-else
                    class="srvf-empty-compact"
                    description="暂无已认定时长。"
                  />
                </section>
                <div v-else-if="!recLoading" class="rec-retry" role="status">
                  <span>暂时读不到参与合计。</span>
                  <el-button link type="primary" @click="recOnSearch">
                    重新加载
                  </el-button>
                </div>
              </el-card>

              <!-- 核对名单只有完结活动才有:后端该端点仅 completed 可调 -->
              <PureTableBar
                v-if="recIsCompleted"
                class="activity-table"
                title="报名与实到核对"
                :columns="recColumns"
                @refresh="recOnSearch"
              >
                <template v-slot="{ size, dynamicColumns }">
                  <!-- 表格上方有汇总卡片，自适应高度会把它压到只剩表头；改为随内容展开，超过 480px 在表内滚动 -->
                  <pure-table
                    row-key="memberId"
                    :max-height="480"
                    align-whole="left"
                    table-layout="auto"
                    :loading="recLoading"
                    :size="size"
                    :data="recParticipants"
                    :columns="dynamicColumns"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                  >
                    <template #empty>
                      <el-empty
                        class="srvf-empty-compact"
                        description="没有需要核对的人员"
                      />
                    </template>
                    <template #outcome="{ row }">
                      <el-tag :type="recOutcomeMeta(row.outcome).type">
                        {{ recOutcomeMeta(row.outcome).text }}
                      </el-tag>
                    </template>
                  </pure-table>
                </template>
              </PureTableBar>
              <el-empty
                v-else
                description="活动完结后，这里会列出每个人到场没到场"
              />
            </template>
            <SrvfPermEmpty
              v-else
              action="查看参与核对"
              code="attendance.read.sheet 与 activity-registration.read.record"
            />

            <h2 v-if="fbCanRead" class="srvf-section-title mt-4! mb-3!">
              {{
                countedLabel("评价", fbCanRead ? fbPagination.total : undefined)
              }}
            </h2>
            <template v-if="fbCanRead">
              <el-card v-loading="fbSummaryLoading" shadow="never" class="mb-4">
                <template #header>
                  <span>评价汇总</span>
                </template>
                <ActivityReadState
                  v-if="!fbSummary"
                  :loading="fbSummaryLoading"
                  :failed="fbSummaryFailed"
                  empty-text="暂无评价汇总"
                  error-text="暂时无法读取评价汇总"
                  @retry="fbFetchSummary"
                />
                <template v-else>
                  <div class="fb-summary">
                    <el-statistic
                      title="评价人数"
                      :value="fbSummary?.count ?? 0"
                    />
                    <!--
                  无评价时 avgRating 是 null,必须显示占位而不是 0 分——
                  「0 分」和「还没人评」是两个完全不同的意思。
                  值本身走 value 属性(类型只收数字),占位靠 formatter 出——
                  默认插槽覆盖不了它,会退回属性默认值 0。
                -->
                    <el-statistic
                      title="平均星级"
                      :value="fbSummary?.avgRating ?? 0"
                      :formatter="avgRatingFormatter"
                    />
                    <el-statistic
                      title="评价率"
                      :value="fbRatePercent"
                      suffix="%"
                    />
                  </div>
                  <div v-if="fbSummary.count > 0" class="fb-bars">
                    <div
                      v-for="b in fbRatingBars"
                      :key="b.rating"
                      class="fb-bar"
                    >
                      <span class="fb-bar__label">{{ b.rating }} 星</span>
                      <el-progress
                        :percentage="b.percent"
                        :stroke-width="10"
                        :show-text="false"
                        class="fb-bar__track"
                      />
                      <span class="fb-bar__count">{{ b.count }}</span>
                    </div>
                  </div>
                  <p v-if="fbSummary.count > 0" class="fb-hint">
                    计算评价率时，每位队员只计一次。
                  </p>
                </template>
              </el-card>

              <PureTableBar
                class="activity-table"
                title="评价明细"
                :columns="fbColumns"
                @refresh="fbRefresh"
              >
                <template v-slot="{ size, dynamicColumns }">
                  <pure-table
                    adaptive
                    class="srvf-adaptive-table"
                    :class="{
                      'compact-empty': !fbDataList.length && !fbPagination.total
                    }"
                    :adaptiveConfig="{ offsetBottom: 108 }"
                    align-whole="left"
                    table-layout="auto"
                    :loading="fbLoading"
                    :size="size"
                    :data="fbDataList"
                    :columns="dynamicColumns"
                    :pagination="{
                      ...fbPagination,
                      hideOnSinglePage: !fbPagination.total
                    }"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                    @page-size-change="fbHandleSizeChange"
                    @page-current-change="fbHandleCurrentChange"
                  >
                    <template #empty>
                      <ActivityReadState
                        :loading="fbLoading"
                        :failed="fbLoadFailed"
                        empty-text="还没有评价记录"
                        error-text="暂时无法读取评价明细"
                        @retry="fbRetryFailedLoad"
                      />
                    </template>
                    <template #rating="{ row }">
                      <el-rate :model-value="row.rating" disabled />
                    </template>
                  </pure-table>
                </template>
              </PureTableBar>
            </template>
          </el-tab-pane>
        </el-tabs>
        <footer v-if="formal" class="detail-footer">
          <el-button plain @click="returnFromFooter">回列表继续查看</el-button>
        </footer>
      </el-card>
    </SrvfDetailShell>
  </div>
</template>

<style scoped lang="scss">
.registration-bulk {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  padding: 8px 12px;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
}

.registration-bulk__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;

  :deep(.el-button + .el-button) {
    margin-left: 0;
  }
}

.main {
  margin: 24px 24px 0 !important;
}

.cockpit-header__name {
  display: -webkit-box;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  -webkit-line-clamp: 2;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
}

.cockpit-status {
  flex-shrink: 0;
  max-width: 50%;
  height: auto;
  min-height: 24px;
  overflow-wrap: anywhere;
  white-space: normal;
}

.cockpit-danger {
  color: var(--el-color-danger);
}

.activity-progress,
.settlement-progress {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
}

.activity-progress {
  justify-content: space-between;
  margin-top: 12px;
}

.cockpit-flow {
  flex: 0 1 360px;
  min-width: 0;
}

.activity-sections {
  --el-card-padding: 16px;

  > :deep(.el-card__body) {
    padding-top: 4px;
  }
}

.cockpit-tabs {
  :deep(.el-tabs__header) {
    margin-bottom: 16px;
  }

  :deep(.el-tabs__nav-wrap::after) {
    height: 1px;
  }

  :deep(.activity-table:not(.fixed)) {
    padding-inline: 0;
    margin-top: 0;

    > .justify-between {
      padding-inline: 0;
    }

    > .justify-between > p {
      font-size: var(--srvf-text-section);
      font-weight: 600;
    }
  }

  :deep(.el-table.compact-empty) {
    height: auto !important;
    min-height: 0;
  }
}

.activity-reading:has(> section),
.activity-questions {
  padding-block: 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.activity-reading {
  display: grid;
  gap: 16px;
  overflow-wrap: anywhere;

  @media (width >= 1024px) {
    &:has(> section + section) {
      grid-template-columns: minmax(0, 2fr) minmax(240px, 1fr);
      gap: 24px;
    }
  }

  > section {
    min-width: 0;
  }
}

@media (width <= 760px) {
  .main {
    margin: 12px 8px 0 !important;
  }

  .cockpit-header__name {
    -webkit-line-clamp: 3;
  }

  .cockpit-tabs :deep(.el-tabs__item) {
    padding-inline: 10px;
  }
}

.fb-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 32px;
  align-items: flex-start;
}

.fb-bars {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 16px;
}

.fb-bar {
  display: flex;
  gap: 10px;
  align-items: center;
  font-size: 12px;
}

.fb-bar__label {
  flex: 0 0 64px;
  color: var(--el-text-color-secondary);
}

.fb-bar__track {
  flex: 1;
  min-width: 120px;
}

.fb-bar__count {
  flex: 0 0 auto;
  color: var(--el-text-color-regular);
}

.fb-hint {
  margin-top: 12px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.fb-muted {
  color: var(--el-text-color-secondary);
}

.rec-tip {
  font-size: 12px;
  line-height: 1.6;
}

.rec-tip__icon {
  margin-left: 6px;
  vertical-align: middle;
  color: var(--el-text-color-secondary);
}

.duration-summary {
  display: grid;
  gap: 12px;
  padding-top: 12px;
  margin-top: 16px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.duration-summary__heading,
.rec-retry {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 16px;
  align-items: baseline;
  color: var(--el-text-color-secondary);
}

.duration-summary__heading h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.duration-summary__buckets {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px 16px;
  margin: 0;
}

.duration-summary__buckets dt {
  font-size: var(--srvf-text-help);
  color: var(--el-text-color-regular);
}

.duration-summary__buckets dd {
  margin: 1px 0 5px;
  font-size: 16px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.duration-summary__track {
  height: 4px;
  overflow: hidden;
  background: var(--el-fill-color-light);
  border-radius: 2px;
}

.duration-summary__track span {
  display: block;
  height: 100%;
  background: var(--el-color-primary);
}

.ci-privacy {
  margin: 0 0 8px;
  font-size: var(--srvf-text-help);
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

@media (width <= 760px) {
  .rec-summary {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }

  .duration-summary__buckets {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.formal-detail {
  @media (width <= 980px) {
    :deep(.cockpit-header__actions) {
      width: 100%;

      &:empty {
        display: none;
      }
    }

    :deep(.cockpit-header__actions .el-button),
    .detail-footer .el-button,
    .settlement-progress :deep(.el-button),
    .settlement-progress .srvf-list-link {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
    }

    .cockpit-flow :deep(.el-step__title) {
      white-space: normal;
    }
  }

  :deep(.cockpit-header__title) {
    flex: 1 1 26rem;
    flex-wrap: wrap;
    gap: 6px 10px;
    align-items: baseline;
  }

  .cockpit-header__name {
    display: block;
    flex-basis: 100%;
    overflow: visible;
    line-height: 1.5;
  }

  .activity-phase {
    font-size: 14px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  .activity-progress {
    gap: 12px 24px;
    font-size: 14px;
    line-height: 1.65;
    overflow-wrap: anywhere;

    p {
      flex: 1 1 24rem;
      margin: 0;
    }
  }

  .settlement-progress {
    padding: 10px 12px;
    margin-top: 12px;
    font-size: 14px;
    line-height: 1.6;
    overflow-wrap: anywhere;
    background: var(--el-fill-color-light);

    small {
      font-size: inherit;
    }

    :deep(.el-tag) {
      max-width: 100%;
      height: auto;
      min-height: 24px;
      line-height: 1.5;
      white-space: normal;
    }
  }

  .cockpit-tabs :deep(.el-tabs__item) {
    min-height: 44px;
    scroll-margin-top: 100px;
  }

  .job-section :deep(.el-table__body .cell) {
    overflow-wrap: anywhere;
    white-space: normal;
  }

  :deep(.el-tabs__item:focus-visible) {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -2px;
  }

  .detail-footer {
    padding-top: 16px;
    margin-top: 16px;
    border-top: 1px solid var(--el-border-color-lighter);
  }
}

.formal-overview {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr) auto;
  gap: 12px 28px;
  align-items: start;
  padding-block: 16px;
  margin-top: 12px;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  border-block: 1px solid var(--el-border-color-lighter);

  @media (width <= 980px) {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;

    .el-button {
      min-height: 44px;
    }
  }

  > div > span,
  dt {
    font-size: 14px;
    color: var(--el-text-color-regular);
  }

  strong {
    display: block;
    margin-top: 4px;
    font-size: 16px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  dl,
  dl div {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
  }

  dl {
    grid-column: 1 / -1;
    column-gap: 28px;
    align-items: baseline;
  }

  dl,
  dd,
  p {
    margin: 0;
    line-height: 1.6;
  }
}

.job-section {
  scroll-margin-top: 100px;
}

.job-title {
  padding-inline: 6px;
  margin: 0;
  font-size: var(--srvf-text-section);
  font-weight: 600;
  line-height: 32px;
}

.formal-detail .job-section:focus {
  outline: none;

  // 表格会盖住外框，焦点标在当前区域标题上，避免与行操作混淆。
  .job-title {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -2px;
    border-radius: 4px;
  }
}

.formal-detail .cockpit-header__name:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 3px;
  border-radius: 4px;
}

.job-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 14px;
  padding-block: 6px;
  margin: 0;
  font-size: 14px;
  text-align: left;

  @media (width <= 390px) {
    grid-template-columns: minmax(0, 1fr);
  }

  div {
    display: flex;
    flex-wrap: wrap;
    gap: 0 8px;
  }

  dt {
    font-size: 13px;
    color: var(--el-text-color-regular);
  }

  dd {
    margin: 0;
    color: var(--el-text-color-primary);
    overflow-wrap: anywhere;
    white-space: normal;
  }

  .job-name,
  .job-actions,
  .job-time {
    grid-column: 1 / -1;
  }

  .job-name dd {
    font-weight: 600;
  }

  .job-actions {
    justify-content: flex-end;
  }
}

@media (width <= 760px) {
  // 加上页面和卡片原有的 24px，整行内容与右下角回顶按钮至少相隔 6px。
  .formal-detail .job-fields {
    padding-right: 32px;
  }

  .formal-detail .job-section :deep(.el-button),
  .main :deep(.detail-back) {
    min-width: 44px;
    min-height: 44px;
  }
}
</style>
