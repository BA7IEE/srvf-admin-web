<script setup lang="ts">
import {
  ensureGlobalAccess,
  globalAccessFailed,
  globalAllowed,
  showEntry
} from "@/views/srvf/menu-access";
import RegistrationAttachmentsButton from "@/views/srvf/activities-domain/registrations/attachments-button.vue";
import { visibleRecent } from "@/srvf-kit/composables/useSrvfGlobalSearch";
import { preferredQueue } from "./utils/queue-selection";
import { useApprovalTodos } from "./utils/todos";
import { computed, ref, watch, onMounted } from "vue";
import { useRouter } from "vue-router";
import { dayjs, useLocale, type CalendarInstance } from "element-plus";
import { displayTime } from "@/views/srvf/activities-domain/activities/simple/state";
import { useMediaQuery } from "@vueuse/core";
import { PureTableBar } from "@/components/RePureTableBar";
import { hasPerms } from "@/utils/auth";
import { useMemberCreateAccess } from "../members-domain/members/utils/create-access";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import {
  useSrvfRecentsStoreHook,
  type SrvfRecentEntity
} from "@/store/modules/srvfRecents";
import { useApprovalRegistrations } from "./utils/hook";
import {
  registrationIsCancellable,
  registrationIsRejectable
} from "@/views/srvf/activities-domain/registrations/utils/row-actions";
import { APPROVALS_PATH, type ApprovalTask } from "./utils/queues";
import { useWorkbenchDashboard } from "./utils/dashboard-hook";
import AttendanceTrendChart from "./attendance-trend-chart.vue";
import SetupProgressCard from "./setup-progress-card.vue";
import PendingPublishReviews from "./publish-review/pending-list.vue";
import SettlementReviews from "./settlement-review/index.vue";

defineOptions({
  name: "SrvfWorkbench"
});

// el-calendar 沿用 dayjs 的区域设置，将中文日历的每周起始日设为周一。
// https://github.com/element-plus/element-plus/issues/8007#issuecomment-2229946178
dayjs.locale("zh-cn", { weekStart: 1 });

const router = useRouter();
const narrowApprovalQueue = useMediaQuery("(max-width: 640px)");
const { queues, counts, summary, summaryLoading, summaryError, refresh } =
  useApprovalTodos();
const instanceRoute = router.currentRoute.value;
// 仅首次定位时按数量选队列，审核完最后一条或轮询时不把人带离当前页。
const chosen = ref<ApprovalTask | undefined>(
  queues.value.find(q => q.task === instanceRoute.query.task)?.task
);
const activeQueue = computed(() =>
  queues.value.find(q => q.task === chosen.value)
);

const {
  canReadMembers,
  memberTotal,
  monthActivityTotal,
  trendLoading,
  trendWeeks,
  trendSeries,
  calendarDate,
  calendarLoading,
  activitiesOnDate,
  calendarToday,
  selectToday
} = useWorkbenchDashboard();

const calendar = ref<CalendarInstance>();
const { t } = useLocale();

function calendarDayLabel(day: string) {
  return day.split("-").slice(2).join("");
}

/**
 * 快捷发起（工作台 v2,UX 升级蓝图 §4.4）：按创建权限显隐;
 * 带 ?create=1 跳目标列表页,目标页 onMounted 直开新建弹窗。
 */
const { canCreate: canCreateMember } = useMemberCreateAccess();
const quickActions = computed(() =>
  [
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
  ]
    .filter(action => showEntry(action.path))
    .filter(action =>
      action.perm === "member.create.record"
        ? canCreateMember.value
        : action.perm === "notification.create.record"
          ? globalAllowed(action.perm)
          : hasPerms(action.perm)
    )
);

function quickCreate(action: { path: string }) {
  router.push({ path: action.path, query: { create: "1" } });
}

/** 最近访问（与全局搜索 Ctrl/Cmd+K 同一份数据;点击回到上次看的实体） */
const recents = useSrvfRecentsStoreHook();
const recentItems = computed(() =>
  recents.items.filter(visibleRecent).slice(0, 8)
);
const RECENT_TYPE_LABEL: Record<SrvfRecentEntity["type"], string> = {
  member: "队员",
  activity: "活动",
  organization: "组织",
  content: "内容"
};

function openRecent(item: SrvfRecentEntity) {
  if (!recents.contains(item) || !visibleRecent(item)) return;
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

type SummaryCard = {
  key: string;
  title: string;
  value: number;
  desc: string;
  /**
   * 语义强调色（引用已定义的 SRVF 品牌 tokens，见 src/style/srvf-tokens.scss）。
   * 色即信息：告警红=最紧急、待命琥珀=待办（待审报名）、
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
      value: counts.value.registrations ?? current.registrations.pending,
      desc: "等待审核的活动报名，点击处理",
      accent: "var(--srvf-status-standby)"
    });
    cards.push({
      key: "registrations.waitlisted",
      title: "候补中",
      value: current.registrations.waitlisted,
      desc: "名额满后进入候补的报名，点击查看",
      accent: "var(--el-color-primary)"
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
      desc: "全队已结束的活动，点击查看权限范围内的待完结列表",
      accent: "var(--srvf-status-alert)"
    });
  }

  return cards;
});

function reloadRegistrations() {
  void regOnSearch();
  void refresh();
}

function loadDashboardSummary() {
  return refresh(true);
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
} = useApprovalRegistrations(loadDashboardSummary);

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

function loadQueue() {
  const queue = activeQueue.value;
  if (queue?.kind === "registrations") {
    regStatusFilter.value =
      instanceRoute.query.status === "waitlisted" ? "waitlisted" : queue.status;
    regKeyword.value = "";
    regOnFilterChange();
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
      void selectQueue();
    }
  },
  { flush: "post" }
);

async function selectQueue() {
  await ensureGlobalAccess();
  if (router.currentRoute.value.fullPath !== instanceRoute.fullPath) return;
  if (
    instanceRoute.query.task === "settlements" &&
    globalAllowed("attendance.read.sheet")
  )
    chosen.value = "settlements";
  const reading = refresh();
  if (!queues.value.some(q => q.task === instanceRoute.query.task)) {
    await reading;
    if (router.currentRoute.value.fullPath !== instanceRoute.fullPath) return;
    chosen.value = preferredQueue(
      queues.value,
      instanceRoute.query.task,
      counts.value
    )?.task;
  }
  loadQueue();
}
onMounted(selectQueue);
</script>

<template>
  <div class="main">
    <div class="summary-header task-queue">
      <h1 ref="taskQueue" class="srvf-page-title summary-title" tabindex="-1">
        工作台待办列表
      </h1>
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
    <p
      v-if="
        instanceRoute.query.task === 'settlements' &&
        !globalAllowed('attendance.read.sheet')
      "
      role="status"
    >
      {{
        globalAccessFailed()
          ? "结算权限读取失败，请刷新重试。"
          : "当前账号无全局结算查看权限。"
      }}
      <RouterLink to="/srvf/activities-domain/activities"
        >返回活动列表</RouterLink
      >
    </p>
    <el-empty
      v-if="!queues.length"
      class="srvf-empty-compact"
      description="当前账号没有可查看的审批队列。"
    />
    <p v-else-if="!activeQueue" class="queue-feedback">正在读取审批队列…</p>
    <nav v-if="queues.length" class="queue-nav" aria-label="审批队列">
      <el-button
        v-for="queue in queues"
        :key="queue.task"
        :type="activeQueue?.task === queue.task ? 'primary' : 'default'"
        :aria-current="activeQueue?.task === queue.task ? 'true' : undefined"
        @click="openQueue(queue.task)"
      >
        {{ queue.label }}
        <span
          class="queue-count"
          :title="
            counts[queue.task] === undefined ? '数量暂不可用' : '待办数量'
          "
        >
          {{ counts[queue.task] ?? "—" }}
        </span>
      </el-button>
    </nav>
    <PendingPublishReviews v-if="activeQueue?.kind === 'publish'" />
    <SettlementReviews v-else-if="activeQueue?.kind === 'settlements'" />
    <PureTableBar
      v-else-if="activeQueue?.kind === 'registrations'"
      :key="narrowApprovalQueue ? 'registration-compact' : 'registration-wide'"
      :columns="narrowApprovalQueue ? regCompactColumns : regColumns"
      @refresh="reloadRegistrations"
    >
      <template #buttons>
        <el-input
          v-model="regKeyword"
          class="w-48! mr-2!"
          placeholder="关键词搜索（回车）"
          aria-label="关键词搜索（回车）"
          clearable
          @keyup.enter="regOnFilterChange"
          @clear="regOnFilterChange"
        />
        <el-select
          v-model="regStatusFilter"
          class="w-40!"
          placeholder="按状态筛选"
          aria-label="按状态筛选"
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
              <el-button link type="primary" @click="reloadRegistrations"
                >重试</el-button
              >
            </div>
            <span v-else-if="regLoading" role="status">正在读取队列…</span>
            <el-empty
              v-else
              class="srvf-empty-compact"
              role="status"
              description="当前筛选没有报名记录"
            />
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
                  {{ displayTime(row.registeredAt, "—") }}
                </time>
              </div>
            </div>
          </template>
          <template #operation="{ row }">
            <div class="registration-actions">
              <RegistrationAttachmentsButton
                v-if="regCanApprove"
                :activity-id="row.activityId"
                :registration-id="row.id"
              />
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
                  (regCanReject && registrationIsRejectable(row.statusCode)) ||
                  (regCanCancel && registrationIsCancellable(row.statusCode))
                "
                trigger="click"
              >
                <el-button link :size="size">更多</el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item
                      v-if="
                        regCanReject && registrationIsRejectable(row.statusCode)
                      "
                      @click="regHandleReject(row)"
                    >
                      审核拒绝
                    </el-dropdown-item>
                    <el-dropdown-item
                      v-if="
                        regCanCancel &&
                        registrationIsCancellable(row.statusCode)
                      "
                      :divided="
                        regCanReject && registrationIsRejectable(row.statusCode)
                      "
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
    <SetupProgressCard />
    <el-card shadow="never" class="summary-card">
      <template #header>
        <div class="summary-header">
          <div>
            <div class="summary-title">工作台概览</div>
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
              刷新概览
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

      <el-skeleton
        v-if="summaryLoading && !summary"
        class="summary-skeleton"
        animated
        :rows="2"
      />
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
            @click="
              openQueue(
                'registrations',
                card.key === 'registrations.waitlisted'
              )
            "
          >
            <span class="summary-item-title">{{ card.title }}</span>
            <span class="summary-item-value">{{ card.value }}</span>
            <span class="summary-item-desc">{{ card.desc }}</span>
          </button>
        </template>
      </div>
      <el-empty
        v-else-if="!summaryLoading && !summaryError"
        description="当前账号暂无可展示的工作台概览"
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
        <el-calendar
          ref="calendar"
          v-model="calendarDate"
          v-loading="calendarLoading"
        >
          <template #header="{ date }">
            <div class="el-calendar__title">{{ date }}</div>
            <el-button-group>
              <el-button
                size="small"
                @click="calendar?.selectDate('prev-month')"
              >
                {{ t("el.datepicker.prevMonth") }}
              </el-button>
              <el-button size="small" @click="selectToday">
                {{ t("el.datepicker.today") }}
              </el-button>
              <el-button
                size="small"
                @click="calendar?.selectDate('next-month')"
              >
                {{ t("el.datepicker.nextMonth") }}
              </el-button>
            </el-button-group>
          </template>
          <template #date-cell="{ data }">
            <div class="cal-cell">
              <div
                class="cal-day"
                :aria-current="
                  data.type === 'current-month' && data.day === calendarToday
                    ? 'date'
                    : undefined
                "
              >
                {{ calendarDayLabel(data.day) }}
              </div>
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

/* 骨架屏预留统计卡片位置，避免加载后下方内容跳动。 */
.summary-skeleton {
  min-height: 105px;
}

.summary-item {
  /* --card-accent 由模板按语义注入（告警红/待命琥珀/进行绿/信息盾蓝）；
     缺省使用主题色，保证无 token 环境也不塌成透明。 */
  --card-accent: var(--el-color-primary);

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
.task-queue h1:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.task-queue {
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.task-queue h1 {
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

.queue-count {
  min-width: 22px;
  padding: 2px 5px;
  margin-left: 6px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-primary);
  background: var(--el-fill-color-light);
  border-radius: 10px;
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
  font-size: var(--srvf-text-body);
  color: var(--el-text-color-secondary);
}

.summary-item-value {
  margin-top: 8px;
  font-size: var(--srvf-text-page);
  font-weight: 700;
  line-height: 1.25;

  /* 数字取语义强调色——色即信息（红=紧急/琥珀=待办/绿=活跃/盾蓝=信息） */
  color: var(--card-accent);
}

/* 深色底上盾蓝 / 品牌红只有 1.85 / 2.7:1，统一提亮；不支持 color-mix 的浏览器保持上面的颜色 */
.dark .summary-item-value {
  color: color-mix(in srgb, var(--card-accent), var(--el-color-white) 55%);
}

.summary-item-desc {
  margin-top: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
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

/* 组件默认按设备日期着色。仅本日历改用北京日期标记，选中背景仍归用户选中的日期。 */
:deep(.el-calendar-table td.is-today) {
  color: inherit;
}

.cal-day {
  width: 22px;
  font-size: 12px;
  line-height: 22px;
  text-align: center;
}

.cal-day[aria-current="date"] {
  font-weight: 600;
  color: var(--el-color-primary);
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px currentcolor;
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
