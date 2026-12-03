<script setup lang="ts">
import { bizErrorMessage } from "@/api/srvf-error";
import { computed, ref, watch, onMounted } from "vue";
import { useRouter } from "vue-router";
import { dayjs } from "element-plus";
import { useMediaQuery } from "@vueuse/core";
import { PureTableBar } from "@/components/RePureTableBar";
import { hasPerms } from "@/utils/auth";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import {
  useSrvfRecentsStoreHook,
  type SrvfRecentEntity
} from "@/store/modules/srvfRecents";
import { getDashboardSummary, type DashboardSummary } from "@/api/srvf-meta";
import { useApprovalRegistrations, useApprovalAttendance } from "./utils/hook";
import {
  APPROVALS_PATH,
  visibleApprovalQueues,
  type ApprovalTask
} from "./utils/queues";
import { useWorkbenchDashboard } from "./utils/dashboard-hook";
import AttendanceTrendChart from "./attendance-trend-chart.vue";
import SetupProgressCard from "./setup-progress-card.vue";
import PendingPublishReviews from "./publish-review/pending-list.vue";

defineOptions({
  name: "SrvfWorkbench"
});

// 与 src/views/schedule/index.vue 同一处理：el-calendar 内部用 dayjs 的 locale 周起点，
// 全局设为周一开始（幂等调用，和既有 schedule 页不冲突）。
// https://github.com/element-plus/element-plus/issues/8007#issuecomment-2229946178
dayjs.locale("zh-cn", { weekStart: 1 });

const router = useRouter();
const narrowApprovalQueue = useMediaQuery("(max-width: 640px)");
const queues = computed(visibleApprovalQueues);
// The layout keys each workbench instance by fullPath. Bind its queue to
// that URL so the outgoing instance never reads (or focuses) the new queue.
const instanceRoute = router.currentRoute.value;
const activeQueue = computed(() => {
  const task = instanceRoute.query.task;
  return task === undefined
    ? (queues.value.find(queue => queue.kind !== "attendances") ??
        queues.value[0])
    : queues.value.find(queue => queue.task === task);
});

const {
  canReadMembers,
  memberTotal,
  monthActivityTotal,
  trendLoading,
  trendWeeks,
  trendSeries,
  calendarLoading,
  activitiesOnDate,
  loadCalendarMonth
} = useWorkbenchDashboard();

const calendarDate = ref(new Date());
watch(calendarDate, val => loadCalendarMonth(val));

function calendarDayLabel(day: string) {
  return day.split("-").slice(2).join("");
}

/**
 * 快捷发起（工作台 v2,UX 升级蓝图 §4.4）：按创建权限显隐;
 * 带 ?create=1 跳目标列表页,目标页 onMounted 直开新建弹窗。
 */
const quickActions = [
  {
    label: "新建活动",
    path: "/srvf/activities-domain/activities",
    perm: "activity.create.record"
  },
  {
    label: "发通知",
    path: "/srvf/notification-domain/notifications",
    perm: "notification.create.record"
  },
  {
    label: "录队员",
    path: "/srvf/members-domain/members",
    perm: "member.create.record"
  }
].filter(action => hasPerms(action.perm));

function quickCreate(action: (typeof quickActions)[number]) {
  router.push({ path: action.path, query: { create: "1" } });
}

/** 最近访问（与全局搜索 Ctrl/Cmd+K 同一份数据;点击回到上次看的实体） */
const recents = useSrvfRecentsStoreHook();
const recentItems = computed(() => recents.items.slice(0, 8));
const RECENT_TYPE_LABEL: Record<SrvfRecentEntity["type"], string> = {
  member: "队员",
  activity: "活动",
  organization: "组织",
  content: "内容"
};

function openRecent(item: SrvfRecentEntity) {
  if (!recents.contains(item)) return;
  if (item.routeName) {
    useMultiTagsStoreHook().handleTags("push", {
      path: item.path,
      name: item.routeName,
      params: item.routeParams,
      meta: { title: `${RECENT_TYPE_LABEL[item.type]} · ${item.title}` }
    });
    router.push({ name: item.routeName, params: item.routeParams });
  } else {
    router.push(item.path);
  }
}

const summary = ref<DashboardSummary | null>(null);
const summaryLoading = ref(false);
const summaryError = ref("");

type SummaryCard = {
  key: string;
  title: string;
  value: number;
  desc: string;
  /**
   * 语义强调色（引用已定义的 SRVF 品牌 tokens，见 src/style/srvf-tokens.scss）。
   * 色即信息：告警红=最紧急（待终审）、待命琥珀=待办（待审报名/一级审核）、
   * 进行绿=活跃（进行中活动）；纯信息量的静态卡用盾蓝。
   */
  accent: string;
};

/** 盾蓝——纯信息量卡片（在册队员 / 本月活动）的品牌强调色 */
const INFO_ACCENT = "var(--srvf-navy)";

/**
 * 参与月报入口显隐：该端点虽只要登录，但**数据范围是两项读权限可见组织范围的交集**，
 * 交集为空时后端返空数组而不报错。只持其一的人点进去只会看到一张空表，
 * 误以为「这几个月没人参加活动」——所以入口按两码同时持有显隐。
 */
const canViewParticipationOverview =
  hasPerms("attendance.read.sheet") &&
  hasPerms("activity-registration.read.record");

const summaryCards = computed<SummaryCard[]>(() => {
  const current = summary.value;
  if (!current) return [];

  const cards: SummaryCard[] = [];

  if (current.registrations && hasPerms("activity-registration.read.record")) {
    cards.push({
      key: "registrations.pending",
      title: "待审报名",
      value: current.registrations.pending,
      desc: "等待审核的活动报名，点击处理",
      accent: "var(--srvf-status-standby)"
    });
    cards.push({
      key: "registrations.waitlisted",
      title: "候补中",
      value: current.registrations.waitlisted,
      desc: "名额满后进入候补的报名，点击查看",
      accent: INFO_ACCENT
    });
  }

  if (current.attendanceSheets && hasPerms("attendance.read.sheet")) {
    cards.push({
      key: "attendanceSheets.pending",
      title: "考勤待一级审核",
      value: current.attendanceSheets.pending,
      desc: "等待一级审核的考勤单，点击处理",
      accent: "var(--srvf-status-standby)"
    });
    // 无一审动作权限时后端**省略这个字段**——缺失 ≠ 0，此时整张卡不出现。
    // 用 != null 而不是真值判断：0 是「确实没有待我审的」，要照常显示。
    if (current.attendanceSheets.pendingFirstReview != null) {
      cards.push({
        key: "attendanceSheets.pendingFirstReview",
        title: "待我一级审核",
        value: current.attendanceSheets.pendingFirstReview,
        desc: "数量按我的审核范围统计；入口打开全部可见的一审待办",
        accent: "var(--srvf-status-standby)"
      });
    }
    cards.push({
      key: "attendanceSheets.pendingFinalReview",
      title: "考勤待终审",
      value: current.attendanceSheets.pendingFinalReview,
      desc: "等待终审的考勤单，点击处理",
      accent: "var(--srvf-status-alert)"
    });
  }

  if (current.activities) {
    cards.push({
      key: "activities.published",
      title: "已发布活动",
      value: current.activities.published,
      desc: "打开已发布活动列表",
      accent: "var(--srvf-status-active)"
    });
    cards.push({
      key: "activities.pendingCompletion",
      title: "待完结活动",
      value: current.activities.pendingCompletion,
      desc: "查看已发布、已结束但尚未完结的活动",
      accent: "var(--srvf-status-alert)"
    });
  }

  return cards;
});

async function loadDashboardSummary() {
  summaryLoading.value = true;
  summaryError.value = "";
  try {
    const { code, data } = await getDashboardSummary();
    if (code === 0) {
      summary.value = data;
      return;
    }
    summary.value = null;
    summaryError.value = "工作台摘要暂不可用，审批队列不受影响";
  } catch (error: any) {
    summary.value = null;
    summaryError.value = bizErrorMessage(
      error,
      "工作台摘要加载失败，审批队列不受影响"
    );
  } finally {
    summaryLoading.value = false;
  }
}

const {
  canApprove: regCanApprove,
  canReject: regCanReject,
  canCancel: regCanCancel,
  loading: regLoading,
  error: regError,
  statusFilter: regStatusFilter,
  keyword: regKeyword,
  statusOptions: regStatusOptions,
  columns: regColumns,
  compactColumns: regCompactColumns,
  dataList: regDataList,
  pagination: regPagination,
  statusMeta: regStatusMeta,
  rowSubject: regRowSubject,
  onSearch: regOnSearch,
  onFilterChange: regOnFilterChange,
  handleApprove: regHandleApprove,
  handleReject: regHandleReject,
  handleCancel: regHandleCancel,
  goCockpit: regGoCockpit,
  handleSizeChange: regHandleSizeChange,
  handleCurrentChange: regHandleCurrentChange
} = useApprovalRegistrations();

const {
  canApprove: attCanApprove,
  canReject: attCanReject,
  canFinalApprove: attCanFinalApprove,
  canFinalReject: attCanFinalReject,
  stateBlocked: attStateBlocked,
  stateTip: attStateTip,
  loading: attLoading,
  error: attError,
  statusFilter: attStatusFilter,
  keyword: attKeyword,
  statusOptions: attStatusOptions,
  columns: attColumns,
  compactColumns: attCompactColumns,
  submitterName: attSubmitterName,
  dataList: attDataList,
  pagination: attPagination,
  statusMeta: attStatusMeta,
  onSearch: attOnSearch,
  onFilterChange: attOnFilterChange,
  handleApprove: attHandleApprove,
  handleReject: attHandleReject,
  handleFinalApprove: attHandleFinalApprove,
  handleFinalReject: attHandleFinalReject,
  goCockpit: attGoCockpit,
  handleSizeChange: attHandleSizeChange,
  handleCurrentChange: attHandleCurrentChange
} = useApprovalAttendance();

const taskQueue = ref<HTMLElement>();
const ACTIVITY_LIST = "/srvf/activities-domain/activities";

function openQueue(task: ApprovalTask, waitlisted = false) {
  router.push({
    path: APPROVALS_PATH,
    query: { task, ...(waitlisted ? { status: "waitlisted" } : {}) },
    force: true
  });
}

function openHelp() {
  const task = activeQueue.value?.task;
  router.push({
    name: "SrvfHelp",
    query: {
      from: "workbench",
      ...(task ? { task } : {}),
      ...(task === "registrations" &&
      instanceRoute.query.status === "waitlisted"
        ? { status: "waitlisted" }
        : {})
    }
  });
}

function onCardClick(key: string) {
  if (key.startsWith("registrations.")) {
    openQueue("registrations", key === "registrations.waitlisted");
  } else {
    openQueue(
      key === "attendanceSheets.pendingFinalReview"
        ? "attendance-final"
        : "attendance-first"
    );
  }
}

function loadQueue() {
  const queue = activeQueue.value;
  if (queue?.kind === "registrations") {
    regStatusFilter.value =
      instanceRoute.query.status === "waitlisted" ? "waitlisted" : queue.status;
    regKeyword.value = "";
    regOnFilterChange();
  } else if (queue?.kind === "attendances") {
    attStatusFilter.value = queue.status;
    attKeyword.value = "";
    attOnFilterChange();
  }

  if (instanceRoute.query.task !== undefined) {
    taskQueue.value?.focus({ preventScroll: true });
    taskQueue.value?.scrollIntoView({ block: "start" });
  }
}

watch(
  router.currentRoute,
  (to, from) => {
    if (
      to.fullPath === instanceRoute.fullPath &&
      to.fullPath === from.fullPath
    ) {
      loadQueue();
    }
  },
  { flush: "post" }
);

onMounted(() => {
  loadQueue();
  loadDashboardSummary();
});
</script>

<template>
  <div class="main">
    <div class="summary-header task-queue">
      <h2 ref="taskQueue" class="summary-title" tabindex="-1">
        工作台待办列表
      </h2>
      <div class="summary-header-actions">
        <el-button link @click="openHelp">使用手册</el-button>
        <el-button
          v-for="action in quickActions"
          :key="action.path"
          type="primary"
          plain
          size="small"
          @click="quickCreate(action)"
        >
          {{ action.label }}
        </el-button>
      </div>
    </div>
    <p v-if="!queues.length" class="queue-feedback">
      当前账号没有可查看的审批队列。
    </p>
    <p v-else-if="!activeQueue" class="queue-feedback">
      请选择要查看的审批队列。
    </p>
    <nav v-if="queues.length" class="queue-nav" aria-label="审批队列">
      <el-button
        v-for="queue in queues"
        :key="queue.task"
        :type="activeQueue?.task === queue.task ? 'primary' : 'default'"
        :aria-current="activeQueue?.task === queue.task ? 'true' : undefined"
        @click="openQueue(queue.task)"
        >{{ queue.label }}</el-button
      >
    </nav>
    <PendingPublishReviews v-if="activeQueue?.kind === 'publish'" />
    <PureTableBar
      v-else-if="activeQueue?.kind === 'registrations'"
      :key="narrowApprovalQueue ? 'registration-compact' : 'registration-wide'"
      title="报名审批"
      :columns="narrowApprovalQueue ? regCompactColumns : regColumns"
      @refresh="regOnSearch"
    >
      <template #buttons>
        <el-input
          v-model="regKeyword"
          class="w-48! mr-2!"
          placeholder="关键词搜索（回车）"
          clearable
          @keyup.enter="regOnFilterChange"
          @clear="regOnFilterChange"
        />
        <el-select
          v-model="regStatusFilter"
          class="w-40!"
          placeholder="按状态筛选"
          @change="regOnFilterChange"
        >
          <el-option
            v-for="opt in regStatusOptions"
            :key="opt.value"
            :label="opt.label"
            :value="opt.value"
          />
        </el-select>
      </template>
      <template v-slot="{ size, dynamicColumns }">
        <pure-table
          row-key="id"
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
          @page-size-change="regHandleSizeChange"
          @page-current-change="regHandleCurrentChange"
        >
          <template #empty>
            <div v-if="regError" class="queue-feedback" role="alert">
              {{ regError }}
              <el-button link type="primary" @click="regOnSearch"
                >重试</el-button
              >
            </div>
            <p v-else class="queue-feedback" role="status">
              {{ regLoading ? "正在读取队列…" : "当前筛选没有报名记录" }}
            </p>
          </template>
          <template #statusCode="{ row }">
            <el-tag :type="regStatusMeta(row.statusCode).type">
              {{ regStatusMeta(row.statusCode).text }}
            </el-tag>
          </template>
          <template #registrationActivity="{ row }">
            <el-button
              class="registration-activity"
              link
              type="primary"
              :size="size"
              @click="regGoCockpit(row)"
            >
              {{ row.activityTitle?.trim() || "活动详情" }}
            </el-button>
            <div v-if="narrowApprovalQueue" class="registration-summary">
              <div>{{ regRowSubject(row) }}</div>
              <div
                v-if="
                  row.memberNo?.trim() &&
                  row.memberNo.trim() !== regRowSubject(row)
                "
              >
                {{ row.memberNo.trim() }}
              </div>
              <div class="registration-meta">
                <el-tag :type="regStatusMeta(row.statusCode).type" size="small">
                  {{ regStatusMeta(row.statusCode).text }}
                </el-tag>
                <time v-if="row.registeredAt" :datetime="row.registeredAt">
                  {{ dayjs(row.registeredAt).format("YYYY-MM-DD HH:mm") }}
                </time>
              </div>
            </div>
          </template>
          <template #operation="{ row }">
            <div class="registration-actions">
              <el-button
                v-if="regCanApprove && row.statusCode === 'pending'"
                link
                type="primary"
                :size="size"
                @click="regHandleApprove(row)"
              >
                审核通过
              </el-button>
              <el-dropdown
                v-if="
                  (regCanReject && row.statusCode === 'pending') ||
                  (regCanCancel &&
                    (row.statusCode === 'pending' || row.statusCode === 'pass'))
                "
                trigger="click"
              >
                <el-button link :size="size">更多</el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item
                      v-if="regCanReject && row.statusCode === 'pending'"
                      @click="regHandleReject(row)"
                    >
                      审核拒绝
                    </el-dropdown-item>
                    <el-dropdown-item
                      v-if="
                        regCanCancel &&
                        (row.statusCode === 'pending' ||
                          row.statusCode === 'pass')
                      "
                      :divided="regCanReject && row.statusCode === 'pending'"
                      @click="regHandleCancel(row)"
                    >
                      代队员取消报名
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </div>
          </template>
        </pure-table>
      </template>
    </PureTableBar>
    <PureTableBar
      v-else-if="activeQueue?.kind === 'attendances'"
      :key="narrowApprovalQueue ? 'attendance-compact' : 'attendance-wide'"
      title="考勤审批"
      :columns="narrowApprovalQueue ? attCompactColumns : attColumns"
      @refresh="attOnSearch"
    >
      <template #buttons>
        <el-input
          v-model="attKeyword"
          class="w-48! mr-2!"
          placeholder="关键词搜索（回车）"
          clearable
          @keyup.enter="attOnFilterChange"
          @clear="attOnFilterChange"
        />
        <el-select
          v-model="attStatusFilter"
          class="w-40!"
          placeholder="按状态筛选"
          @change="attOnFilterChange"
        >
          <el-option
            v-for="opt in attStatusOptions"
            :key="opt.value"
            :label="opt.label"
            :value="opt.value"
          />
        </el-select>
      </template>
      <template v-slot="{ size, dynamicColumns }">
        <pure-table
          row-key="id"
          align-whole="center"
          :table-layout="narrowApprovalQueue ? 'fixed' : 'auto'"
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
          <template #empty>
            <div v-if="attError" class="queue-feedback" role="alert">
              {{ attError }}
              <el-button link type="primary" @click="attOnSearch"
                >重试</el-button
              >
            </div>
            <p v-else class="queue-feedback" role="status">
              {{ attLoading ? "正在读取队列…" : "当前筛选没有考勤单据" }}
            </p>
          </template>
          <template #statusCode="{ row }">
            <el-tag :type="attStatusMeta(row.statusCode).type">
              {{ attStatusMeta(row.statusCode).text }}
            </el-tag>
          </template>
          <template #attendanceActivity="{ row }">
            <div class="attendance-subject">
              <div>{{ row.activityTitle ?? row.activityId }}</div>
              <template v-if="narrowApprovalQueue">
                <div>{{ attSubmitterName(row) }}</div>
                <div class="attendance-meta">
                  <el-tag
                    :type="attStatusMeta(row.statusCode).type"
                    size="small"
                  >
                    {{ attStatusMeta(row.statusCode).text }}
                  </el-tag>
                  <time v-if="row.submittedAt" :datetime="row.submittedAt">
                    {{ dayjs(row.submittedAt).format("YYYY-MM-DD HH:mm") }}
                  </time>
                </div>
              </template>
              <el-button link :size="size" @click="attGoCockpit(row)">
                活动详情
              </el-button>
            </div>
          </template>
          <template #operation="{ row }">
            <!--
                  按钮态由后端逐条裁决：明确被拒才置灰并给出原因
                  （「状态不允许」与「没权限」文案分开）；查不到就维持原判断，
                  绝不因为这个增强接口挂了把按钮全灰掉。
                -->
            <el-tooltip
              v-if="attCanApprove && row.statusCode === 'pending'"
              :content="attStateTip(row.id, 'attendance.approve.sheet')"
              :disabled="!attStateBlocked(row.id, 'attendance.approve.sheet')"
            >
              <span class="inline-block">
                <el-button
                  class="reset-margin"
                  type="primary"
                  :size="size"
                  :disabled="
                    attStateBlocked(row.id, 'attendance.approve.sheet')
                  "
                  @click="attHandleApprove(row)"
                >
                  一级通过
                </el-button>
              </span>
            </el-tooltip>
            <!--
                  按钮态由后端逐条裁决：明确被拒才置灰并给出原因
                  （「状态不允许」与「没权限」文案分开）；查不到就维持原判断，
                  绝不因为这个增强接口挂了把按钮全灰掉。
                -->
            <el-tooltip
              v-if="attCanReject && row.statusCode === 'pending'"
              :content="attStateTip(row.id, 'attendance.reject.sheet')"
              :disabled="!attStateBlocked(row.id, 'attendance.reject.sheet')"
            >
              <span class="inline-block">
                <el-button
                  class="reset-margin"
                  plain
                  type="danger"
                  :size="size"
                  :disabled="attStateBlocked(row.id, 'attendance.reject.sheet')"
                  @click="attHandleReject(row)"
                >
                  一级驳回
                </el-button>
              </span>
            </el-tooltip>
            <!--
                  按钮态由后端逐条裁决：明确被拒才置灰并给出原因
                  （「状态不允许」与「没权限」文案分开）；查不到就维持原判断，
                  绝不因为这个增强接口挂了把按钮全灰掉。
                -->
            <el-tooltip
              v-if="
                attCanFinalApprove && row.statusCode === 'pending_final_review'
              "
              :content="attStateTip(row.id, 'attendance.final-approve.sheet')"
              :disabled="
                !attStateBlocked(row.id, 'attendance.final-approve.sheet')
              "
            >
              <span class="inline-block">
                <el-button
                  class="reset-margin"
                  type="primary"
                  :size="size"
                  :disabled="
                    attStateBlocked(row.id, 'attendance.final-approve.sheet')
                  "
                  @click="attHandleFinalApprove(row)"
                >
                  终审通过
                </el-button>
              </span>
            </el-tooltip>
            <!--
                  按钮态由后端逐条裁决：明确被拒才置灰并给出原因
                  （「状态不允许」与「没权限」文案分开）；查不到就维持原判断，
                  绝不因为这个增强接口挂了把按钮全灰掉。
                -->
            <el-tooltip
              v-if="
                attCanFinalReject && row.statusCode === 'pending_final_review'
              "
              :content="attStateTip(row.id, 'attendance.final-reject.sheet')"
              :disabled="
                !attStateBlocked(row.id, 'attendance.final-reject.sheet')
              "
            >
              <span class="inline-block">
                <el-button
                  class="reset-margin"
                  plain
                  type="danger"
                  :size="size"
                  :disabled="
                    attStateBlocked(row.id, 'attendance.final-reject.sheet')
                  "
                  @click="attHandleFinalReject(row)"
                >
                  终审驳回
                </el-button>
              </span>
            </el-tooltip>
          </template>
        </pure-table>
      </template>
    </PureTableBar>

    <SetupProgressCard />
    <el-card shadow="never" class="summary-card">
      <template #header>
        <div class="summary-header">
          <div>
            <div class="summary-title">工作台摘要</div>
            <div class="summary-subtitle">
              只显示您有权查看的数据，数字卡片可点击直达处理
            </div>
          </div>
          <div class="summary-header-actions">
            <el-button
              link
              :loading="summaryLoading"
              @click="loadDashboardSummary"
            >
              刷新摘要
            </el-button>
            <el-button
              v-if="canViewParticipationOverview"
              link
              @click="router.push('/srvf/activities-domain/participation')"
            >
              参与月报
            </el-button>
          </div>
        </div>
      </template>

      <el-skeleton v-if="summaryLoading && !summary" animated :rows="2" />
      <el-alert
        v-else-if="summaryError"
        :title="summaryError"
        type="warning"
        show-icon
        :closable="false"
      />
      <div v-if="summaryCards.length || canReadMembers" class="summary-grid">
        <div
          v-if="canReadMembers"
          class="summary-item"
          :style="{ '--card-accent': INFO_ACCENT }"
        >
          <div class="summary-item-title">在册队员</div>
          <div class="summary-item-value">
            {{ memberTotal ?? "—" }}
          </div>
          <div class="summary-item-desc">当前在队的队员总数</div>
        </div>
        <div class="summary-item" :style="{ '--card-accent': INFO_ACCENT }">
          <div class="summary-item-title">本月活动</div>
          <div class="summary-item-value">
            {{ monthActivityTotal ?? "—" }}
          </div>
          <div class="summary-item-desc">开始时间在本月内的活动数</div>
        </div>
        <template v-for="card in summaryCards" :key="card.key">
          <RouterLink
            v-if="card.key.startsWith('activities.')"
            :to="{
              path: ACTIVITY_LIST,
              query: {
                statusCode: 'published',
                phase:
                  card.key === 'activities.pendingCompletion'
                    ? 'ended'
                    : undefined
              }
            }"
            class="summary-item summary-item-clickable"
            :style="{ '--card-accent': card.accent }"
          >
            <span class="summary-item-title">{{ card.title }}</span>
            <span class="summary-item-value">{{ card.value }}</span>
            <span class="summary-item-desc">{{ card.desc }}</span>
          </RouterLink>
          <button
            v-else
            type="button"
            class="summary-item summary-item-clickable"
            :style="{ '--card-accent': card.accent }"
            @click="onCardClick(card.key)"
          >
            <span class="summary-item-title">{{ card.title }}</span>
            <span class="summary-item-value">{{ card.value }}</span>
            <span class="summary-item-desc">{{ card.desc }}</span>
          </button>
        </template>
      </div>
      <el-empty
        v-else-if="!summaryLoading"
        description="当前账号暂无可展示的工作台摘要块"
      />
      <div v-if="recentItems.length" class="recent-row">
        <span class="recent-label">最近访问</span>
        <el-button
          v-for="item in recentItems"
          :key="item.type + item.id"
          link
          size="small"
          class="recent-link"
          @click="openRecent(item)"
        >
          {{ RECENT_TYPE_LABEL[item.type] }} · {{ item.title }}
        </el-button>
      </div>
    </el-card>

    <div class="dashboard-row">
      <el-card shadow="never" class="dashboard-col-main">
        <template #header>
          <div class="summary-title">出勤趋势 · 近 12 周</div>
        </template>
        <AttendanceTrendChart
          :weeks="trendWeeks"
          :series="trendSeries"
          :loading="trendLoading"
        />
      </el-card>

      <el-card shadow="never" class="dashboard-col-side">
        <template #header>
          <div class="summary-title">活动日历</div>
        </template>
        <el-calendar v-model="calendarDate" v-loading="calendarLoading">
          <template #date-cell="{ data }">
            <div class="cal-cell">
              <div class="cal-day">{{ calendarDayLabel(data.day) }}</div>
              <div
                v-if="activitiesOnDate(data.day).length"
                class="cal-dots"
                :title="
                  activitiesOnDate(data.day)
                    .map(a => a.title)
                    .join('、')
                "
              >
                <span
                  v-for="a in activitiesOnDate(data.day).slice(0, 3)"
                  :key="a.id"
                  class="cal-dot"
                />
              </div>
            </div>
          </template>
        </el-calendar>
      </el-card>
    </div>
  </div>
</template>

<style scoped lang="scss">
.main {
  margin: 24px 24px 0 !important;
}

.summary-card {
  margin-bottom: 16px;
}

.summary-header {
  display: flex;
  gap: 16px;
  align-items: center;
  justify-content: space-between;
}

.summary-header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}

.recent-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
  padding-top: 12px;
  margin-top: 12px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.recent-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.recent-link {
  max-width: 220px;
  overflow: hidden;
}

.summary-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);

  /* 品牌左强调条（救援红），把区块标题从通用后台拉回 SRVF 视觉 */
  &::before {
    display: inline-block;
    width: 3px;
    height: 15px;
    margin-right: 8px;
    vertical-align: -2px;
    content: "";
    background: var(--srvf-red, var(--el-color-primary));
    border-radius: 2px;
  }
}

.summary-subtitle {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.summary-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
}

.summary-item {
  /* --card-accent 由模板按语义注入（告警红/待命琥珀/进行绿/信息盾蓝）；
     缺省兜底盾蓝，保证无 token 环境也不塌成透明。 */
  --card-accent: var(--srvf-navy, var(--el-color-primary));

  position: relative;
  padding: 16px 16px 16px 20px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-light);
  border-left: 3px solid var(--card-accent);
  border-radius: 8px;
}

.summary-item-clickable {
  display: block;
  text-align: left;
  cursor: pointer;
  transition:
    box-shadow 0.2s,
    transform 0.2s;
}

.summary-item-clickable > span {
  display: block;
}

.summary-item-clickable:focus-visible,
.task-queue h2:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.task-queue {
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.task-queue h2 {
  scroll-margin-top: 96px;
}

.queue-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;

  :deep(.el-button + .el-button) {
    margin-left: 0;
  }
}

.registration-activity {
  max-width: 100%;
  height: auto;
  min-height: 24px;
  line-height: 1.4;
  text-align: left;
  overflow-wrap: anywhere;
  white-space: normal;
}

.registration-summary {
  display: grid;
  gap: 3px;
  margin-top: 4px;
  overflow-wrap: anywhere;
}

.registration-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
  color: var(--el-text-color-secondary);
}

.registration-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: flex-end;
}

.attendance-subject {
  display: grid;
  gap: 4px;
  justify-items: start;
  text-align: left;
  overflow-wrap: anywhere;
}

.attendance-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
  color: var(--el-text-color-secondary);
}

:deep(td.attendance-operation > .cell) {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  justify-content: center;
  padding-block: 2px;
}

@media (width <= 640px) {
  :deep(td.attendance-operation > .cell) {
    flex-direction: column;
    align-items: center;
  }
}

.queue-feedback {
  padding: 8px 12px;
  color: var(--el-text-color-secondary);
}

.queue-feedback[role="alert"] {
  color: var(--el-color-danger);
}

.summary-item-clickable:hover {
  box-shadow: var(--el-box-shadow-light);
  transform: translateY(-1px);
}

.summary-item-title {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.summary-item-value {
  margin-top: 8px;
  font-size: 28px;
  font-weight: 700;
  line-height: 1;

  /* 数字取语义强调色——色即信息（红=紧急/琥珀=待办/绿=活跃/盾蓝=信息） */
  color: var(--card-accent);
}

.summary-item-desc {
  margin-top: 8px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.dashboard-row {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 16px;
  margin-bottom: 16px;
}

@media (width <= 992px) {
  .dashboard-row {
    grid-template-columns: 1fr;
  }
}

.dashboard-col-main,
.dashboard-col-side {
  min-width: 0;
}

.cal-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  height: 100%;
  padding: 2px 0;
}

.cal-day {
  font-size: 12px;
}

.cal-dots {
  display: flex;
  gap: 2px;
  margin-top: 2px;
}

.cal-dot {
  width: 4px;
  height: 4px;
  background: var(--srvf-red, var(--el-color-primary));
  border-radius: 50%;
}

:deep(.el-calendar__header) {
  padding: 8px 0;
}

:deep(.el-calendar-table .el-calendar-day) {
  height: 48px;
  padding: 2px;
}
</style>
