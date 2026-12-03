<script setup lang="ts">
import { bizErrorMessage } from "@/api/srvf-error";
import { ref, computed, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { activityListPath, activityListQuery } from "./utils/list-context";
import dayjs from "dayjs";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { PureTableBar } from "@/components/RePureTableBar";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import { SrvfDetailShell, SrvfFlowSteps, SrvfPermEmpty } from "@/srvf-kit";
import { getActivity, type ActivityDetail } from "@/api/srvf-activity";
import { REGISTRATION_BULK_MAX } from "@/api/srvf-registration";
import {
  openPublishDialog,
  openCompleteDialog,
  openCancelDialog
} from "./utils/lifecycle";
import { useRegistrations } from "../registrations/utils/hook";
import { useAttendances } from "../attendances/utils/hook";
import { useActivityPositions } from "./positions/utils/hook";
import { useActivityFeedbacks } from "./feedbacks/utils/hook";
import { useActivityReconciliation } from "./reconciliation/utils/hook";
import { useActivityCheckIns } from "./checkins/utils/hook";
import ReviewDetail from "../attendances/review-detail.vue";
import ActivityReadState from "./activity-read-state.vue";

import AddFill from "~icons/ri/add-circle-line";
import EditPen from "~icons/ep/edit-pen";
import InfoFilled from "~icons/ep/info-filled";

defineOptions({
  name: "SrvfActivityCockpit"
});

/** 实体 id 来自路由参数（该路由不入 keepAlive → 每次进来重新挂载，setup 取一次即可靠） */
const route = useRoute();
const router = useRouter();
const activityId = route.params.id as string;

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
    {
      title: statusText("draft"),
      description: "完善信息后发布"
    },
    {
      title: statusText("published"),
      description: "审核报名、组织活动"
    },
    cancelled
      ? { title: statusText("cancelled"), description: "活动已取消" }
      : terminated
        ? { title: statusText("terminated"), description: "活动已提前终止" }
        : {
            title: statusText("completed"),
            description: "提交考勤单并完成两级审核"
          }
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

/** ActivityResponseDto 的分配方式，不同于报名开放方式。 */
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

function formatTime(value?: string | null) {
  return value ? dayjs(value).format("YYYY-MM-DD HH:mm") : "—";
}

function allocationText(code: string) {
  return Object.hasOwn(ALLOCATION_LABELS, code)
    ? ALLOCATION_LABELS[code]
    : code;
}

function activityTypeText(code: string) {
  const label = dict.label("activity_type", code);
  if (typeof label === "string" && label !== code) return label;
  return code === "hiking" ? "徒步" : code;
}

// 发布/取消/完结按真实 RBAC 码做按钮级显隐（与活动列表 hook 同码门；SUPER_ADMIN 全码故全可见）
const canPublish = hasPerms("activity.publish.record");
const canCancel = hasPerms("activity.cancel.record");
const canComplete = hasPerms("activity.complete.record");

/**
 * 「完结活动」的显示条件 = 后端 complete 的两个前置条件（少判一条就是死按钮）：
 * published + 活动时间已结束。`phase` 直读后端派生值，前端不自算 endAt < now。
 * 活动一结束按钮就出现，正是最容易忘记完结、导致活动永远停在「已发布」的时刻。
 */
const showComplete = computed(
  () =>
    canComplete &&
    detail.value?.statusCode === "published" &&
    detail.value?.phase === "ended"
);

/** 状态 code → 中文：字典优先，字典没有的（如 terminated）落本地兜底，再没有才回原 code。 */
function statusText(code?: string) {
  const label = dict.label("activity_status", code);
  if (!code || (typeof label === "string" && label !== code)) return label;
  return Object.hasOwn(STATUS_LABEL_FALLBACK, code)
    ? STATUS_LABEL_FALLBACK[code]
    : code;
}
function statusType(code: string) {
  return Object.hasOwn(STATUS_TAG_TYPE, code) ? STATUS_TAG_TYPE[code] : "info";
}

/** 拉活动详情（GET /activities/{id}，[auth]-only；404 / 无权 → 头部退化为空态提示） */
async function fetchDetail() {
  detailLoading.value = true;
  try {
    const { code, data } = await getActivity(activityId);
    if (code === 0) detail.value = data;
  } catch (error: any) {
    message(bizErrorMessage(error, "加载活动详情失败"), {
      type: "error"
    });
  } finally {
    detailLoading.value = false;
  }
}

/** 发布（draft → published；与活动列表共用 openPublishDialog：保险核对勾选 + 必填 body；成功后重拉详情） */
function handlePublish() {
  if (!detail.value) return;
  openPublishDialog(
    {
      id: activityId,
      title: detail.value.title,
      requiresInsurance: detail.value.requiresInsurance
    },
    fetchDetail
  );
}

/** 完结（published → completed；唯一完结通路，与活动列表共用 openCompleteDialog；成功后重拉详情） */
function handleComplete() {
  if (!detail.value) return;
  openCompleteDialog(
    { id: activityId, title: detail.value.title },
    fetchDetail
  );
}

function handleCancel() {
  if (!detail.value) return;
  openCancelDialog({ id: activityId, title: detail.value.title }, fetchDetail);
}

/* --------------- Tab：报名 / 考勤（复用既有 hook，activityId 由路由参数注入；无活动下拉） --------------- */
const activeTab = ref<
  | "registrations"
  | "attendances"
  | "positions"
  | "feedbacks"
  | "reconciliation"
  | "checkins"
>("registrations");

const {
  canRead: regCanRead,
  canApprove: regCanApprove,
  canReject: regCanReject,
  canCancel: regCanCancel,
  canCreate: regCanCreate,
  loading: regLoading,
  columns: regColumns,
  dataList: regDataList,
  pagination: regPagination,
  statusMeta: regStatusMeta,
  onSearch: regOnSearch,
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

const {
  canRead: attCanRead,
  canCreate: attCanCreate,
  canUpdate: attCanUpdate,
  canApprove: attCanApprove,
  canReject: attCanReject,
  canFinalApprove: attCanFinalApprove,
  canFinalReject: attCanFinalReject,
  canDelete: attCanDelete,
  loading: attLoading,
  columns: attColumns,
  dataList: attDataList,
  pagination: attPagination,
  statusMeta: attStatusMeta,
  onSearch: attOnSearch,
  openCreateDialog: attOpenCreateDialog,
  openEditDialog: attOpenEditDialog,
  handleApprove: attHandleApprove,
  handleReject: attHandleReject,
  handleFinalApprove: attHandleFinalApprove,
  handleFinalReject: attHandleFinalReject,
  canReopenSheet: attCanReopenSheet,
  handleReopenSheet: attHandleReopenSheet,
  handleDelete: attHandleDelete,
  openReviewDetail: attOpenReviewDetail,
  reviewDetailVisible: attReviewDetailVisible,
  reviewDetailLoading: attReviewDetailLoading,
  reviewDetailData: attReviewDetailData,
  handleSizeChange: attHandleSizeChange,
  handleCurrentChange: attHandleCurrentChange
} = useAttendances(activityId);

/* --------------- Tab：岗位（活动的子资源，复用范式 A hook，无独立菜单） --------------- */
const {
  canWrite: posCanWrite,
  loading: posLoading,
  loadFailed: posLoadFailed,
  columns: posColumns,
  dataList: posDataList,
  setActivityWindow: posSetActivityWindow,
  onSearch: posOnSearch,
  openDialog: posOpenDialog,
  handleDelete: posHandleDelete
} = useActivityPositions(activityId);

/* --------------- Tab：评价（只读；汇总卡 + 五星分布 + 实名列表） --------------- */
const {
  canRead: fbCanRead,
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

/* --------------- Tab：GPS 打卡（证据只读 + 由打卡生成考勤草稿） --------------- */
const {
  canRead: ciCanRead,
  canUseDraft: ciCanUseDraft,
  isCancelled: ciIsCancelled,
  activityNotEndedYet: ciNotEndedYet,
  setActivityStatus: ciSetActivityStatus,
  loading: ciLoading,
  loadFailed: ciLoadFailed,
  retryFailedLoad: ciRetryFailedLoad,
  columns: ciColumns,
  dataList: ciDataList,
  pagination: ciPagination,
  rowFlags: ciRowFlags,
  onSearch: ciOnSearch,
  handleSizeChange: ciHandleSizeChange,
  handleCurrentChange: ciHandleCurrentChange,
  draftLoading: ciDraftLoading,
  draftVisible: ciDraftVisible,
  draftRows: ciDraftRows,
  absentRegistrations: ciAbsent,
  sheetCount: ciSheetCount,
  willSplit: ciWillSplit,
  roleOptions: ciRoleOptions,
  statusOptions: ciStatusOptions,
  submitting: ciSubmitting,
  generateDraft: ciGenerateDraft,
  discardDraft: ciDiscardDraft,
  removeDraftRow: ciRemoveDraftRow,
  submitDraft: ciSubmitDraft
} = useActivityCheckIns(activityId);

onMounted(async () => {
  await fetchDetail();
  if (!detail.value) return;
  // 岗位时段的即时校验要拿活动时间窗做参照，故等详情到手后再喂给岗位 hook
  posSetActivityWindow(detail.value?.startAt, detail.value?.endAt);
  // onSearch 自带 canRead + activityId 守卫；activityId 已由路由注入，有读码即加载该活动的报名/考勤
  regOnSearch();
  attOnSearch();
  posOnSearch();
  fbRefresh();
  // 核对 hook 要先知道活动状态,才能决定发不发 reconciliation 那个 completed-only 端点
  recSetActivityStatus(detail.value?.statusCode);
  recOnSearch();
  ciSetActivityStatus(detail.value?.statusCode, detail.value?.phase);
  ciOnSearch();
});
</script>

<template>
  <div class="main">
    <!-- 头部：活动信息 + 发布/取消 -->
    <SrvfDetailShell
      :loading="detailLoading"
      :found="!!detail"
      wrap
      not-found-text="未找到该活动或无权查看"
      back-text="返回活动列表"
      @back="
        router.push({
          path: activityListPath,
          query: activityListQuery(route.query)
        })
      "
    >
      <template #title>
        <h1 class="cockpit-header__name" :title="detail.title">
          {{ detail.title }}
        </h1>
        <el-tag
          class="cockpit-status"
          :type="statusType(detail.statusCode)"
          :title="detail.statusCode"
        >
          {{ statusText(detail.statusCode) }}
        </el-tag>
      </template>
      <template #actions>
        <el-button
          v-if="canPublish && detail.statusCode === 'draft'"
          type="success"
          @click="handlePublish"
        >
          发布
        </el-button>
        <el-button v-if="showComplete" type="primary" @click="handleComplete">
          完结活动
        </el-button>
        <el-button
          v-if="canCancel && detail.statusCode !== 'cancelled'"
          type="warning"
          @click="handleCancel"
        >
          取消这场活动
        </el-button>
      </template>
      <template #overview>
        <p class="cockpit-time">
          <span>开始：{{ formatTime(detail.startAt) }}</span>
          <span>结束：{{ formatTime(detail.endAt) }}</span>
        </p>
        <details class="cockpit-summary">
          <summary>活动摘要</summary>
          <SrvfFlowSteps
            v-if="lifecycle"
            :steps="lifecycle.steps"
            :active="lifecycle.active"
            :process-status="lifecycle.status"
          />
          <dl class="cockpit-facts">
            <div class="cockpit-facts__name">
              <dt>活动名称</dt>
              <dd>{{ detail.title }}</dd>
            </div>
            <div>
              <dt>活动类型</dt>
              <dd>
                {{ activityTypeText(detail.activityTypeCode) }}
              </dd>
            </div>
            <div v-if="detail.allocationModeCode">
              <dt>分配方式</dt>
              <dd>{{ allocationText(detail.allocationModeCode) }}</dd>
            </div>
            <div>
              <dt>地点</dt>
              <dd>{{ detail.location || "—" }}</dd>
            </div>
            <div>
              <dt>名额上限</dt>
              <dd>{{ detail.capacity ?? "不限" }}</dd>
            </div>
            <div>
              <dt>公开报名</dt>
              <dd>{{ detail.isPublicRegistration ? "公开" : "非公开" }}</dd>
            </div>
            <div>
              <dt>报名截止</dt>
              <dd>{{ formatTime(detail.registrationDeadline) }}</dd>
            </div>
            <div>
              <dt>需保险</dt>
              <dd>{{ detail.requiresInsurance ? "需要" : "不需要" }}</dd>
            </div>
          </dl>
          <details class="cockpit-summary">
            <summary>原始代码</summary>
            <dl class="cockpit-facts">
              <div>
                <dt>状态</dt>
                <dd>
                  <code>{{ detail.statusCode || "—" }}</code>
                </dd>
              </div>
              <div>
                <dt>活动类型</dt>
                <dd>
                  <code>{{ detail.activityTypeCode || "—" }}</code>
                </dd>
              </div>
              <div v-if="detail.allocationModeCode">
                <dt>分配方式</dt>
                <dd>
                  <code>{{ detail.allocationModeCode }}</code>
                </dd>
              </div>
            </dl>
          </details>
        </details>
      </template>

      <!-- Tab：报名 / 考勤 / 岗位（各自复用对应 list hook，无需再选活动） -->
      <el-tabs v-if="detail" v-model="activeTab" class="cockpit-tabs">
        <el-tab-pane label="岗位" name="positions">
          <PureTableBar
            title="活动岗位"
            :columns="posColumns"
            @refresh="posOnSearch"
          >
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
                adaptive
                :adaptiveConfig="{ offsetBottom: 108 }"
                align-whole="center"
                table-layout="auto"
                :loading="posLoading"
                :size="size"
                :data="posDataList"
                :columns="dynamicColumns"
                :header-cell-style="{
                  background: 'var(--el-fill-color-light)',
                  color: 'var(--el-text-color-primary)'
                }"
              >
                <template #empty>
                  <ActivityReadState
                    :loading="posLoading"
                    :failed="posLoadFailed"
                    empty-text="还没有岗位"
                    error-text="暂时无法读取活动岗位"
                    @retry="posOnSearch"
                  />
                </template>
                <template #operation="{ row, size: btnSize }">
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
                </template>
              </pure-table>
            </template>
          </PureTableBar>
        </el-tab-pane>

        <el-tab-pane label="报名" name="registrations">
          <template v-if="regCanRead">
            <el-alert
              class="mb-3"
              type="info"
              :closable="false"
              show-icon
              title="名额满了会自动转候补"
            >
              <span class="text-xs/5">
                名额满时新报名会直接进入候补并排位；有人取消或活动扩容后，
                <strong>后端会自动按位次递补</strong
                >，不需要也没有「手动让某人直通」的操作。
              </span>
            </el-alert>

            <PureTableBar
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
                <el-button v-if="regCanRead" @click="regHandleExport('pass')">
                  导出通过名单
                </el-button>
                <el-button v-if="regCanRead" @click="regHandleExport('all')">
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
                  :adaptiveConfig="{ offsetBottom: 108 }"
                  align-whole="center"
                  table-layout="auto"
                  :loading="regLoading"
                  :size="size"
                  :data="regDataList"
                  :columns="dynamicColumns"
                  :pagination="regPagination"
                  :paginationSmall="size === 'small' ? true : false"
                  :header-cell-style="{
                    background: 'var(--el-fill-color-light)',
                    color: 'var(--el-text-color-primary)'
                  }"
                  @selection-change="regOnSelectionChange"
                  @page-size-change="regHandleSizeChange"
                  @page-current-change="regHandleCurrentChange"
                >
                  <template #statusCode="{ row }">
                    <el-tag :type="regStatusMeta(row.statusCode).type">
                      {{ regStatusMeta(row.statusCode).text }}
                    </el-tag>
                  </template>
                  <template #operation="{ row }">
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
                      v-if="regCanReject && row.statusCode === 'pending'"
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
                          (row.statusCode === 'pending' ||
                            row.statusCode === 'pass'))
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
                              (row.statusCode === 'pending' ||
                                row.statusCode === 'pass')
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

        <el-tab-pane label="考勤" name="attendances">
          <template v-if="attCanRead">
            <PureTableBar
              title="考勤管理"
              :columns="attColumns"
              @refresh="attOnSearch"
            >
              <template v-if="attCanCreate" #buttons>
                <el-button type="primary" @click="attOpenCreateDialog">
                  提交考勤单据
                </el-button>
              </template>
              <template v-slot="{ size, dynamicColumns }">
                <pure-table
                  row-key="id"
                  adaptive
                  :adaptiveConfig="{ offsetBottom: 108 }"
                  align-whole="center"
                  table-layout="auto"
                  :loading="attLoading"
                  :size="size"
                  :data="attDataList"
                  :columns="dynamicColumns"
                  :pagination="attPagination"
                  :paginationSmall="size === 'small' ? true : false"
                  :header-cell-style="{
                    background: 'var(--el-fill-color-light)',
                    color: 'var(--el-text-color-primary)'
                  }"
                  @page-size-change="attHandleSizeChange"
                  @page-current-change="attHandleCurrentChange"
                >
                  <template #statusCode="{ row }">
                    <el-tag :type="attStatusMeta(row.statusCode).type">
                      {{ attStatusMeta(row.statusCode).text }}
                    </el-tag>
                  </template>
                  <template #operation="{ row }">
                    <el-button
                      class="reset-margin"
                      link
                      :size="size"
                      @click="attOpenReviewDetail(row)"
                    >
                      查看明细
                    </el-button>
                    <el-button
                      v-if="attCanUpdate && row.statusCode === 'pending'"
                      class="reset-margin"
                      link
                      :size="size"
                      @click="attOpenEditDialog(row)"
                    >
                      编辑
                    </el-button>
                    <el-button
                      v-if="attCanApprove && row.statusCode === 'pending'"
                      class="reset-margin"
                      link
                      type="success"
                      :size="size"
                      @click="attHandleApprove(row)"
                    >
                      一级通过
                    </el-button>
                    <el-button
                      v-if="attCanReject && row.statusCode === 'pending'"
                      class="reset-margin"
                      link
                      type="danger"
                      :size="size"
                      @click="attHandleReject(row)"
                    >
                      一级驳回
                    </el-button>
                    <el-button
                      v-if="
                        attCanFinalApprove &&
                        row.statusCode === 'pending_final_review'
                      "
                      class="reset-margin"
                      link
                      type="success"
                      :size="size"
                      @click="attHandleFinalApprove(row)"
                    >
                      终审通过
                    </el-button>
                    <el-button
                      v-if="
                        attCanFinalReject &&
                        row.statusCode === 'pending_final_review'
                      "
                      class="reset-margin"
                      link
                      type="danger"
                      :size="size"
                      @click="attHandleFinalReject(row)"
                    >
                      终审驳回
                    </el-button>
                    <!--
                      撤回终审:仅已终审通过的单据;attendance.reopen.sheet 码
                      biz-admin 不持有,故按码显隐而不是让人点了才被拒
                    -->
                    <el-button
                      v-if="attCanReopenSheet && row.statusCode === 'approved'"
                      class="reset-margin"
                      link
                      type="warning"
                      :size="size"
                      @click="attHandleReopenSheet(row)"
                    >
                      撤回终审
                    </el-button>
                    <el-button
                      v-if="attCanDelete && row.statusCode === 'pending'"
                      class="reset-margin"
                      link
                      type="danger"
                      :size="size"
                      @click="attHandleDelete(row)"
                    >
                      删除
                    </el-button>
                  </template>
                </pure-table>
              </template>
            </PureTableBar>
          </template>
          <SrvfPermEmpty
            v-else
            action="查看考勤"
            code="attendance.read.sheet"
          />
        </el-tab-pane>

        <el-tab-pane label="评价" name="feedbacks">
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
                  <div v-for="b in fbRatingBars" :key="b.rating" class="fb-bar">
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
                  评价率按已终审考勤或已评价的队员计算，同一人只计一次。
                </p>
              </template>
            </el-card>

            <PureTableBar
              title="评价明细"
              :columns="fbColumns"
              @refresh="fbRefresh"
            >
              <template v-slot="{ size, dynamicColumns }">
                <pure-table
                  adaptive
                  :adaptiveConfig="{ offsetBottom: 108 }"
                  align-whole="center"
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
          <SrvfPermEmpty
            v-else
            action="查看活动评价"
            code="attendance.read.sheet"
          />
        </el-tab-pane>

        <el-tab-pane label="参与核对" name="reconciliation">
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
                      生效时长与贡献值只统计已终审的单据。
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
                <el-statistic title="未到场" :value="recSummary.noShowCount" />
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
                  <h3 id="approved-duration-heading">已终审考勤时长</h3>
                  <span>合计 {{ recSummary.totalServiceHours }} 小时</span>
                  <span>贡献值 {{ recSummary.totalContributionPoints }}</span>
                </div>
                <dl
                  v-if="durationBuckets.length"
                  class="duration-summary__buckets"
                >
                  <div v-for="bucket in durationBuckets" :key="bucket.label">
                    <dt>{{ bucket.label }}</dt>
                    <dd>{{ bucket.count }} 条</dd>
                    <div class="duration-summary__track" aria-hidden="true">
                      <span :style="{ width: bucket.share + '%' }" />
                    </div>
                  </div>
                </dl>
                <p v-else class="duration-summary__empty">
                  暂无已终审考勤记录。
                </p>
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
              title="报名与实到核对"
              :columns="recColumns"
              @refresh="recOnSearch"
            >
              <template v-slot="{ size, dynamicColumns }">
                <pure-table
                  row-key="memberId"
                  adaptive
                  :adaptiveConfig="{ offsetBottom: 108 }"
                  align-whole="center"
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
                    <el-empty description="没有需要核对的人员" />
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
        </el-tab-pane>

        <el-tab-pane label="GPS 打卡" name="checkins">
          <template v-if="ciCanRead">
            <p class="ci-privacy">
              打卡记录显示队员与活动地点的距离，具体坐标受隐私保护。
            </p>

            <PureTableBar
              title="打卡记录"
              :columns="ciColumns"
              @refresh="ciOnSearch"
            >
              <template #buttons>
                <!-- 生成/提交要创建码;活动已取消则不给这条路(审批入口在考勤页签,不受影响) -->
                <el-button
                  v-if="ciCanUseDraft"
                  type="primary"
                  :loading="ciDraftLoading"
                  @click="ciGenerateDraft"
                >
                  用打卡记录生成考勤草稿
                </el-button>
                <span v-else-if="ciIsCancelled" class="ci-note">
                  活动已取消，不能再由打卡生成考勤；已提交的考勤仍可在「考勤」页签继续审核
                </span>
              </template>
              <template v-slot="{ size, dynamicColumns }">
                <pure-table
                  row-key="id"
                  adaptive
                  :adaptiveConfig="{ offsetBottom: 108 }"
                  align-whole="center"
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

            <!-- 草稿编辑器：本地可改,未落库;确认后才走既有考勤提交端点 -->
            <el-card v-if="ciDraftVisible" shadow="never" class="mt-4">
              <template #header>
                <div class="ci-draft-head">
                  <span
                    >考勤草稿（共 {{ ciDraftRows.length }} 条，尚未提交）</span
                  >
                  <div>
                    <el-button
                      type="primary"
                      :loading="ciSubmitting"
                      :disabled="ciDraftRows.length === 0"
                      @click="ciSubmitDraft"
                    >
                      提交考勤
                    </el-button>
                    <el-button @click="ciDiscardDraft">放弃草稿</el-button>
                  </div>
                </div>
              </template>

              <el-alert
                v-if="ciNotEndedYet"
                class="mb-3"
                type="warning"
                :closable="false"
                show-icon
                title="活动还没结束，现在提交多半会被拒"
              >
                <span class="text-xs/5">
                  忘签退的人，草稿会拿「活动结束时间」当签退时间补上，而那个时刻还没到；
                  后端要求签退时间不得晚于当前时间，会整张单退回。建议活动结束后再生成草稿，
                  或先把这些人的时长手工改成实际值。
                </span>
              </el-alert>

              <el-alert
                v-if="ciWillSplit"
                class="mb-3"
                type="warning"
                :closable="false"
                show-icon
                :title="`记录数超过单张考勤单上限，提交时将拆成 ${ciSheetCount} 张单据`"
              />

              <el-alert
                v-if="ciAbsent.length"
                class="mb-3"
                type="warning"
                :closable="false"
                show-icon
                :title="`有 ${ciAbsent.length} 人报名已通过但没有任何打卡记录`"
              >
                <div class="text-xs/5">
                  <span>
                    {{
                      ciAbsent
                        .map(a => `${a.displayName}（${a.memberNo}）`)
                        .join("、")
                    }}
                  </span>
                  <div class="mt-1">
                    这些人<strong>不会</strong>被写进草稿——没打卡就是没打卡，系统不替他们编造考勤记录。
                    如果确实到场了，请核实后在「考勤」页签手工新建单据补录。
                  </div>
                </div>
              </el-alert>

              <el-table :data="ciDraftRows" size="small" border>
                <el-table-column label="队员" min-width="150">
                  <template #default="{ row }">
                    {{ row.displayName }}
                    <span class="ci-note">（{{ row.memberNo }}）</span>
                  </template>
                </el-table-column>
                <el-table-column label="情况" min-width="180">
                  <template #default="{ row }">
                    <template v-if="row.flags.length">
                      <el-tooltip
                        v-for="f in row.flags"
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
                </el-table-column>
                <el-table-column label="考勤角色" min-width="150">
                  <template #default="{ row }">
                    <el-select v-model="row.roleCode" size="small" filterable>
                      <el-option
                        v-for="opt in ciRoleOptions"
                        :key="opt.value"
                        :label="opt.label"
                        :value="opt.value"
                      />
                    </el-select>
                  </template>
                </el-table-column>
                <el-table-column label="状态" min-width="130">
                  <template #default="{ row }">
                    <el-select
                      v-model="row.attendanceStatusCode"
                      size="small"
                      filterable
                    >
                      <el-option
                        v-for="opt in ciStatusOptions"
                        :key="opt.value"
                        :label="opt.label"
                        :value="opt.value"
                      />
                    </el-select>
                  </template>
                </el-table-column>
                <el-table-column label="时长(小时)" min-width="120">
                  <template #default="{ row }">
                    <el-input-number
                      v-model="row.serviceHours"
                      size="small"
                      :min="0"
                      :precision="2"
                      :step="0.5"
                      controls-position="right"
                    />
                  </template>
                </el-table-column>
                <el-table-column label="操作" width="90" fixed="right">
                  <template #default="{ $index }">
                    <el-button
                      link
                      type="danger"
                      size="small"
                      @click="ciRemoveDraftRow($index)"
                    >
                      移除
                    </el-button>
                  </template>
                </el-table-column>
              </el-table>
              <div class="ci-note mt-2">
                草稿只在本页，未保存到服务器；「提交考勤」后才会创建考勤单并进入待一级审核。
                考勤角色已按各人报名的岗位自动带出，贡献值由后端按该角色计算，无需也不应在这里改成通用角色。
              </div>
            </el-card>
          </template>
          <SrvfPermEmpty
            v-else
            action="查看打卡记录"
            code="attendance.read.sheet"
          />
        </el-tab-pane>
      </el-tabs>
    </SrvfDetailShell>

    <!-- 考勤审核明细 drawer（只读：活动摘要 + 单据 + records 含队员嵌套） -->
    <el-drawer
      v-model="attReviewDetailVisible"
      title="考勤审核明细"
      size="60%"
      destroy-on-close
    >
      <div v-loading="attReviewDetailLoading">
        <ReviewDetail :detail="attReviewDetailData" />
      </div>
    </el-drawer>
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
  font-size: 18px;
  font-weight: 600;
  line-height: 1.35;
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

.cockpit-time {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 16px;
  margin: 8px 0 0;
  color: var(--el-text-color-regular);
}

.cockpit-summary {
  margin-top: 8px;

  > summary {
    width: fit-content;
    color: var(--el-color-primary);
    cursor: pointer;
  }
}

.cockpit-facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
  gap: 8px 16px;
  margin: 8px 0 0;
  overflow-wrap: anywhere;

  dt {
    color: var(--el-text-color-secondary);
  }

  dd {
    margin: 0;
  }
}

.cockpit-facts__name {
  grid-column: 1 / -1;
}

@media (width <= 600px) {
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
  font-size: 13px;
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

.duration-summary__empty,
.ci-privacy {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.ci-privacy {
  margin-bottom: 8px;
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

.ci-note {
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.ci-draft-head {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}
</style>
