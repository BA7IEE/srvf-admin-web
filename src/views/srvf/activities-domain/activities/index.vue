<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";
import { useElementSize, createReusableTemplate } from "@vueuse/core";
import { useRoute, useRouter } from "vue-router";
import { PureTableBar } from "@/components/RePureTableBar";
import { SrvfStatusTag } from "@/srvf-kit";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import Search from "~icons/ep/search";
import ArrowDown from "~icons/ep/arrow-down";
import ArrowUp from "~icons/ep/arrow-up";
import More from "~icons/ep/more-filled";
import Setting from "~icons/ep/setting";
import ArrowRight from "~icons/ep/arrow-right";
import { isPendingCompletion, settlementRoute } from "./utils/closeout";
import { canReadSettlement } from "./utils/progress";
import { useActivities } from "./utils/hook";
import { activityListPath } from "./utils/list-context";
import type { WorkspaceRow } from "./utils/workspace";
import { beijingInput, simpleDraftPath } from "./simple/state";
import SimpleEntry from "./simple/entry.vue";
import SubmittedRequests from "./submitted/index.vue";
import {
  frozenOrganizationName,
  frozenOrganizationId
} from "../../workbench/publish-review/snapshot";
import "./workspace.scss";

defineOptions({ name: "SrvfActivities" });
const route = useRoute();
const router = useRouter();
const quickCreate =
  route.query.create === "1" &&
  !window.history.state?.srvfActivityCreateConsumed;
const [DefineActions, Actions] = createReusableTemplate<{
  row: WorkspaceRow;
}>();
const [DefineState, State] = createReusableTemplate<{ row: WorkspaceRow }>();
const workspace = useActivities();
const {
  view,
  drafts,
  submitted,
  reviews,
  pendingCompletion,
  managed,
  personal,
  restricted,
  invalid,
  accessNote,
  loading,
  dataList,
  pagination,
  statusMeta,
  statusOptions,
  canReadReviews,
  reviewReadVerified,
  nameDraft,
  statusCode,
  requestType,
  initiatedByMe,
  organizationId,
  includeDescendants,
  departments,
  orgNames,
  userId,
  memberId,
  hasMember,
  recent,
  forget,
  activityTypeCode,
  activityTypes,
  dates,
  typeName,
  orgFailed,
  loadOrganizations,
  loadFailed,
  missingRow,
  retryFailedLoad,
  submitName,
  clearFilters,
  switchView,
  openRow,
  onSearch,
  handleSizeChange,
  handleCurrentChange,
  canEdit,
  canDelete,
  canCancel,
  canComplete,
  stateBlocked,
  stateTip,
  progress,
  checking,
  checkProgress,
  handleComplete,
  editActivity,
  handleCancel,
  handleDelete
} = workspace;
const formal = view === "formal" && !pendingCompletion;
const firstResult = computed(
  () => (pagination.currentPage - 1) * pagination.pageSize + 1
);
const approvals = {
  path: "/srvf/workbench/approvals",
  query: { task: "publish" }
};
const root = ref<HTMLElement>();
async function showResults(page?: number) {
  const origin = document.activeElement;
  const request = page == null ? retryFailedLoad() : handleCurrentChange(page);
  if (!formal || !request) return;
  await request;
  await nextTick();
  if (
    document.activeElement !== origin &&
    document.activeElement !== document.body
  )
    return;
  root.value
    ?.querySelector<HTMLElement>(".formal-results, .result-empty button")
    ?.focus();
}
function reset() {
  clearFilters();
  void nextTick(() =>
    root.value?.querySelector<HTMLInputElement>("#activity-search")?.focus()
  );
}
const { width } = useElementSize(root);
const narrow = computed(() => width.value > 0 && width.value < 760);
const toolsOpen = ref(false);
const more = ref(
  !!(
    dates.value ||
    activityTypeCode.value ||
    includeDescendants.value ||
    initiatedByMe.value
  )
);
const activeFilters = computed(
  () =>
    !!(
      nameDraft.value ||
      organizationId.value ||
      requestType.value ||
      (!pendingCompletion && statusCode.value) ||
      dates.value ||
      initiatedByMe.value ||
      activityTypeCode.value
    )
);
const tabs = computed(() => [
  { name: "formal", title: "正式活动" },
  { name: "drafts", title: "我的草稿" },
  ...(hasMember.value || submitted
    ? [{ name: "submitted", title: "已送审" }]
    : []),
  ...(canReadReviews.value ? [{ name: "reviews", title: "待我处理" }] : [])
]);
const phases: Record<string, string> = {
  upcoming: "未开始",
  ongoing: "进行中",
  ended: "已结束"
};
const scope = computed(() => {
  if (drafts) return "仅本人可见";
  if (reviews) return "仅送审版本";
  if (pendingCompletion) return "已结束，待完结";
  if (personal.value) return "仅列本人发起";
  if (restricted.value) return "已发布、已完结";
  return "";
});
const empty = computed(() =>
  activeFilters.value
    ? "没有符合这些条件的记录"
    : drafts
      ? "还没有自己的草稿"
      : reviews
        ? "暂无需要你处理的申请"
        : pendingCompletion
          ? "暂时没有待完结的活动"
          : "当前范围内暂无正式活动"
);

const columns = computed<TableColumnList>(() => [
  {
    label: reviews ? "送审内容" : "活动与地点",
    minWidth: 200,
    slot: "activity"
  },
  ...(!managed.value
    ? [{ label: "承办部门", slot: "department", width: 158 }]
    : []),
  { label: reviews ? "提交时间" : "活动时间", slot: "schedule", width: 156 },
  {
    label: reviews
      ? "申请人"
      : managed.value
        ? "草稿记录"
        : drafts
          ? "最近修改"
          : "状态",
    slot: "state",
    width: drafts ? 142 : 114
  },
  {
    label: "操作",
    slot: "operation",
    width: reviews ? 134 : 162,
    fixed: "right" as const,
    align: "right" as const
  }
]);
// PureTableBar 只在挂载时复制列设置。调整窗口时保留用户对列的选择和拖动顺序。
function visibleColumns(selected: TableColumnList): TableColumnList {
  if (narrow.value) return [{ slot: "activity", label: "活动" }];
  if (!width.value || width.value >= 906) return selected;
  const compact = selected.map(column => {
    switch (column.slot) {
      case "activity":
        return { ...column, minWidth: 176 };
      case "department":
        return { ...column, width: 122 };
      case "schedule":
        return { ...column, width: 144 };
      case "operation":
        return { ...column, width: reviews ? 134 : 148 };
      default:
        return column;
    }
  });
  if (
    view === "formal" &&
    compact.every((col, i) => col.slot === columns.value[i]?.slot)
  ) {
    const index = compact.findIndex(col => col.slot === "state");
    if (index > 1) compact.splice(1, 0, ...compact.splice(index, 1));
  }
  return compact;
}
function date(value?: string) {
  return value && Number.isFinite(Date.parse(value))
    ? beijingInput(value).slice(0, 16)
    : "";
}
function schedule(row: WorkspaceRow) {
  const start = date(
    row.review?.submittedAt ?? row.activity?.startAt ?? row.managed?.startAt
  );
  const end = date(row.activity?.endAt ?? row.managed?.endAt);
  return {
    day: start.slice(0, 10),
    time:
      start.slice(11) +
      (end
        ? " – " +
          (start.slice(0, 10) === end.slice(0, 10)
            ? end.slice(11)
            : end.slice(5).replace("T", " "))
        : "")
  };
}
function department(row: WorkspaceRow) {
  if (row.review)
    return (
      frozenOrganizationName(row.review) ||
      orgNames.value.get(frozenOrganizationId(row.review.snapshot))
    );
  return orgNames.value.get(row.activity?.organizationId ?? "");
}
function destination(row: WorkspaceRow) {
  return router.resolve(
    row.review
      ? {
          name: "SrvfPublishReviewDetail",
          params: { reviewId: row.id },
          query: { from: "activities", view }
        }
      : drafts
        ? { path: simpleDraftPath(row.id), query: { view } }
        : { name: "SrvfActivityCockpit", params: { id: row.id } }
  ).href;
}
function visit(event: MouseEvent, row: WorkspaceRow) {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  void openRow(row);
}
function move(event: KeyboardEvent, selector: string, backward: boolean) {
  const items = [
    ...(root.value?.querySelectorAll<HTMLElement>(selector) ?? [])
  ];
  const i = items.indexOf(event.currentTarget as HTMLElement);
  if (i !== -1)
    items[(i + (backward ? -1 : 1) + items.length) % items.length]?.focus();
}
function showCancel(row: WorkspaceRow) {
  return (
    canCancel.value &&
    !!row.activity &&
    ["published", "draft"].includes(row.activity.statusCode)
  );
}
function canFinish(row: WorkspaceRow) {
  return (
    !!row.activity && isPendingCompletion(row.activity) && canComplete.value
  );
}
function moreActions(row: WorkspaceRow) {
  return (
    (drafts && recent.value.includes(row.id)) ||
    (!!row.activity &&
      (showCancel(row) ||
        canDelete.value ||
        canEdit(row.activity) ||
        (isPendingCompletion(row.activity) && canReadSettlement())))
  );
}
function command(action: string, row: WorkspaceRow) {
  if (loading.value || invalid.value || !dataList.value.includes(row)) return;
  if (action === "forget" && drafts && recent.value.includes(row.id))
    return void forget(row.id);
  const a = row.activity;
  if (!a) return;
  if (
    action === "edit" &&
    canEdit(a) &&
    !stateBlocked(a.id, "activity.update.record")
  )
    void editActivity(a);
  if (
    action === "cancel" &&
    showCancel(row) &&
    !stateBlocked(a.id, "activity.cancel.record")
  )
    handleCancel(a);
  if (
    action === "delete" &&
    canDelete.value &&
    !stateBlocked(a.id, "activity.delete.record")
  )
    handleDelete(a);
  if (action === "settlement" && isPendingCompletion(a) && canReadSettlement())
    void router.push(settlementRoute(a.id));
}
function showDrafts() {
  if (invalid.value) return;
  if (!drafts) {
    void switchView("drafts");
    return;
  }
  reload();
  void nextTick(() =>
    root.value?.querySelector<HTMLElement>("[aria-current=page]")?.focus()
  );
}
function reload() {
  if (invalid.value || submitted) return;
  void loadOrganizations();
  void onSearch();
}
onMounted(() => {
  if (quickCreate)
    window.history.replaceState(
      { ...window.history.state, srvfActivityCreateConsumed: true },
      ""
    );
  if (window.history.state?.focusActivityView)
    void nextTick(() =>
      root.value?.querySelector<HTMLElement>("[aria-current=page]")?.focus()
    );
  reload();
});
</script>
<template>
  <div
    ref="root"
    class="main activity-workspace"
    :class="{ 'is-narrow': narrow, 'formal-list': formal }"
    data-testid="activity-workspace"
  >
    <DefineState v-slot="{ row }">
      <div v-if="row.review">
        {{ row.review.submittedByDisplayName || "姓名暂不可用" }}
      </div>
      <div v-else-if="drafts" class="workspace-date">
        <template v-if="row.activity && !narrow">
          <div>{{ date(row.activity.updatedAt).slice(0, 10) }}</div>
          <div class="activity-sub">
            {{ date(row.activity.updatedAt).slice(11) }}
          </div>
        </template>
        <span v-if="recent.includes(row.id)" class="recent-draft"
          >最近打开</span
        >
        <span v-else-if="row.managed?.staleDraft">较久未处理</span>
        <span v-else-if="row.managed && !narrow">—</span>
      </div>
      <div v-else-if="row.activity" class="activity-status">
        <SrvfStatusTag
          :value="row.activity.statusCode"
          :label-dict="{
            [row.activity.statusCode]: statusMeta(row.activity.statusCode).text
          }"
          :tag-dict="{
            [row.activity.statusCode]: statusMeta(row.activity.statusCode).type
          }"
        />
        <div
          v-if="row.activity.statusCode === 'published'"
          class="activity-sub"
          :class="{ ongoing: row.activity.phase === 'ongoing' }"
        >
          {{ phases[row.activity.phase] }}
        </div>
      </div>
    </DefineState>
    <DefineActions v-slot="{ row }">
      <div class="activity-actions">
        <template v-if="row.activity && canFinish(row)">
          <el-button
            v-if="!progress[row.id]"
            link
            :loading="checking[row.id]"
            @click="checkProgress(row.activity)"
            >核对结算进度</el-button
          >
          <el-button
            v-else
            link
            :disabled="
              progress[row.id].blocked ||
              stateBlocked(row.id, 'activity.complete.record')
            "
            :title="
              stateTip(row.id, 'activity.complete.record') ||
              progress[row.id].label
            "
            @click="handleComplete(row.activity)"
            >完结</el-button
          >
        </template>
        <el-button v-else link class="row-entry" @click="openRow(row, drafts)">
          {{ reviews ? "审核申请" : drafts ? "打开草稿" : "管理活动"
          }}<el-icon v-if="reviews"><ArrowRight /></el-icon>
        </el-button>
        <el-dropdown
          v-if="moreActions(row)"
          trigger="click"
          placement="bottom-end"
          @command="(value: string) => command(value, row)"
        >
          <el-button
            text
            :icon="useRenderIcon(More)"
            :aria-label="'更多操作 ' + row.title"
          />
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                v-if="row.activity && canEdit(row.activity)"
                command="edit"
                :disabled="stateBlocked(row.id, 'activity.update.record')"
                >编辑活动</el-dropdown-item
              >
              <el-dropdown-item
                v-if="
                  row.activity &&
                  isPendingCompletion(row.activity) &&
                  canReadSettlement()
                "
                command="settlement"
                >查看结算审核进度</el-dropdown-item
              >
              <el-dropdown-item
                v-if="drafts && recent.includes(row.id)"
                command="forget"
                >从最近打开中移除</el-dropdown-item
              >
              <el-dropdown-item
                v-if="showCancel(row)"
                command="cancel"
                :disabled="stateBlocked(row.id, 'activity.cancel.record')"
              >
                <span class="text-(--el-color-danger)">取消这场活动</span>
                <small v-if="stateBlocked(row.id, 'activity.cancel.record')">{{
                  stateTip(row.id, "activity.cancel.record")
                }}</small>
              </el-dropdown-item>
              <el-dropdown-item
                v-if="row.activity && canDelete"
                command="delete"
                :disabled="stateBlocked(row.id, 'activity.delete.record')"
                ><span class="text-(--el-color-danger)"
                  >删除</span
                ></el-dropdown-item
              >
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button
          v-if="row.activity && progress[row.id]"
          link
          :loading="checking[row.id]"
          @click="checkProgress(row.activity)"
        >
          {{ progress[row.id].label }}
        </el-button>
      </div>
    </DefineActions>
    <el-alert
      v-if="invalid"
      type="warning"
      :closable="false"
      title="登录信息已改变，请刷新页面后继续。"
    />
    <PureTableBar
      v-else
      :columns="columns"
      class="activity-panel"
      :class="{ 'tools-open': toolsOpen }"
      @refresh="reload"
    >
      <template #title>
        <h1 class="sr-only">
          {{ pendingCompletion ? "待完结活动" : "活动列表" }}
        </h1>
        <nav class="view-line" aria-label="活动工作区">
          <button
            v-for="tab in tabs"
            :key="tab.name"
            type="button"
            data-activity-tab
            :aria-label="tab.title"
            :aria-current="view === tab.name ? 'page' : undefined"
            @keydown.left.prevent="move($event, '[data-activity-tab]', true)"
            @keydown.right.prevent="move($event, '[data-activity-tab]', false)"
            @click="switchView(tab.name)"
          >
            {{ tab.title
            }}<span class="result-count" aria-hidden="true">{{
              view === tab.name &&
              !submitted &&
              !formal &&
              !loading &&
              !loadFailed &&
              !accessNote
                ? pagination.total
                : ""
            }}</span>
          </button>
        </nav>
      </template>
      <template #buttons>
        <div v-if="!submitted" class="workspace-tools">
          <RouterLink
            v-if="reviews && reviewReadVerified && !narrow && !accessNote"
            class="workspace-link"
            :to="approvals"
            >查看全部申请</RouterLink
          >
          <SimpleEntry
            v-if="!reviews && !pendingCompletion"
            :user-id="userId"
            :member-id="memberId"
            :quick-create="quickCreate"
            :drafts="drafts"
            @drafts="showDrafts"
          />
          <el-button
            text
            :icon="useRenderIcon(Setting)"
            aria-label="列表设置和键盘操作"
            title="列表设置和键盘操作"
            :aria-expanded="toolsOpen"
            :bg="toolsOpen"
            @click="toolsOpen = !toolsOpen"
          />
        </div>
      </template>
      <template #default="{ size, dynamicColumns }">
        <div v-if="toolsOpen" class="keys">
          <span>选中活动名称后</span>
          <kbd>↑</kbd><kbd>↓</kbd> 切换记录 <kbd>Enter</kbd> 打开
        </div>
        <form
          v-if="!submitted && (!reviews || !accessNote)"
          class="workspace-search"
          aria-label="筛选活动"
          @submit.prevent="submitName"
        >
          <div class="query-line">
            <el-input
              id="activity-search"
              v-model="nameDraft"
              class="title-search"
              clearable
              maxlength="200"
              :prefix-icon="useRenderIcon(Search)"
              aria-label="活动名称"
              :placeholder="
                reviews
                  ? '搜索送审时的活动名称'
                  : drafts
                    ? '搜索我的草稿'
                    : '搜索活动名称'
              "
              @clear="submitName"
            />
            <el-select
              v-if="!managed && (departments.length || organizationId)"
              v-model="organizationId"
              class="dept-choice"
              aria-label="承办部门"
              placeholder="全部承办部门"
              filterable
              clearable
              @change="submitName"
            >
              <el-option
                v-for="org in departments"
                :key="org.id"
                :value="org.id"
                :label="org.path"
              />
            </el-select>
            <el-select
              v-if="view === 'formal' && !restricted && !pendingCompletion"
              v-model="statusCode"
              aria-label="活动状态"
              :placeholder="formal ? '全部状态' : '活动状态'"
              clearable
              @change="submitName"
            >
              <el-option
                v-for="item in statusOptions"
                :key="item.code"
                :value="item.code"
                :label="item.text"
              />
            </el-select>
            <el-select
              v-if="reviews"
              v-model="requestType"
              aria-label="申请类型"
              placeholder="全部申请类型"
              clearable
              @change="submitName"
            >
              <el-option label="发布申请" value="initial" /><el-option
                label="变更申请"
                value="change"
              />
            </el-select>
            <el-button native-type="submit" class="query-button"
              >查询</el-button
            >
            <el-button text @click="reset">重置</el-button>
            <el-button
              v-if="!managed && (!reviews || departments.length)"
              text
              aria-controls="more-activity-filters"
              :aria-expanded="more"
              @click="more = !more"
            >
              {{ more ? "收起" : "更多条件"
              }}<el-icon><ArrowUp v-if="more" /><ArrowDown v-else /></el-icon>
            </el-button>
            <RouterLink
              v-if="reviews && reviewReadVerified && narrow"
              class="workspace-link end-link"
              :to="approvals"
              >全部申请</RouterLink
            >
            <RouterLink
              v-if="view === 'formal'"
              class="workspace-link end-link"
              :to="{
                path: activityListPath,
                query: pendingCompletion
                  ? { statusCode: 'published' }
                  : { statusCode: 'published', phase: 'ended' }
              }"
              >{{
                pendingCompletion ? "全部已发布活动" : "待完结活动"
              }}</RouterLink
            >
            <span
              v-if="
                scope &&
                (width >= 1070 || (drafts && !narrow) || pendingCompletion)
              "
              class="scope-note"
              >{{ scope }}</span
            >
          </div>
          <div
            v-show="more"
            id="more-activity-filters"
            class="query-line extra-filters"
          >
            <template v-if="!reviews && !managed">
              <el-select
                v-model="activityTypeCode"
                aria-label="活动类型"
                placeholder="全部活动类型"
                clearable
                @change="submitName"
              >
                <el-option
                  v-for="type in activityTypes"
                  :key="type.value"
                  :value="type.value"
                  :label="type.label"
                />
              </el-select>
              <el-date-picker
                v-model="dates"
                type="daterange"
                value-format="YYYY-MM-DD"
                start-placeholder="开始日期从"
                end-placeholder="至"
                aria-label="活动开始日期"
                @change="submitName"
              />
            </template>
            <el-checkbox
              v-if="departments.length"
              v-model="includeDescendants"
              :disabled="!organizationId"
              @change="submitName"
            >
              包含下级部门
            </el-checkbox>
            <el-checkbox
              v-if="!reviews && !personal"
              v-model="initiatedByMe"
              @change="submitName"
              >我发起的</el-checkbox
            >
          </div>
        </form>
        <p
          v-if="formal && missingRow && !loading && !loadFailed"
          class="return-note"
          role="status"
        >
          原活动不在本页，已保留筛选条件。
        </p>
        <span
          v-if="!submitted"
          :class="
            formal && !accessNote && !loadFailed && (loading || dataList.length)
              ? 'formal-results'
              : 'sr-only'
          "
          :tabindex="formal ? -1 : undefined"
          role="status"
          aria-live="polite"
        >
          <template v-if="loading">正在查询…</template>
          <template v-else-if="!loadFailed && !accessNote">
            <span v-if="formal && dataList.length"
              >第 {{ firstResult }}–{{
                firstResult + dataList.length - 1
              }}
              场</span
            >
            <span v-if="formal">共</span>
            {{ pagination.total }}
            {{ reviews ? "份申请" : drafts ? "份草稿" : "场活动" }} {{ scope }}
          </template>
        </span>
        <div v-if="orgFailed && !accessNote" class="org-warning">
          部门名称加载失败
          <el-button link @click="loadOrganizations">重试</el-button>
        </div>
        <SubmittedRequests
          v-if="submitted"
          :narrow="narrow"
          @back="switchView('formal')"
        />
        <div v-else-if="accessNote" class="result-empty" role="status">
          <h2>{{ accessNote }}</h2>
          <template v-if="reviews && reviewReadVerified">
            <p>你仍可查看权限范围内的申请。</p>
            <RouterLink v-slot="{ href, navigate }" :to="approvals" custom>
              <el-button tag="a" type="primary" :href="href" @click="navigate"
                >前往审批工作台</el-button
              >
            </RouterLink>
          </template>
        </div>
        <div v-else-if="loadFailed" class="result-empty" role="alert">
          <h2>{{ reviews ? "暂时无法读取待处理的申请" : "未能读取列表" }}</h2>
          <p>已保留本次筛选条件。请检查网络和访问权限。</p>
          <el-button @click="showResults()">重新加载</el-button>
        </div>
        <div
          v-else-if="!loading && !dataList.length"
          class="result-empty"
          role="status"
        >
          <h2>{{ empty }}</h2>
          <p v-if="formal && activeFilters">换一组条件，或清除筛选再查。</p>
          <p v-else-if="activeFilters">试试缩短活动名称，或清除筛选条件。</p>
          <p v-else-if="drafts && hasMember">保存的新草稿会出现在这里。</p>
          <el-button v-if="activeFilters" @click="reset">清除条件</el-button>
        </div>
        <template v-else>
          <pure-table
            row-key="id"
            table-layout="fixed"
            class="activity-table"
            align-whole="left"
            :aria-busy="loading"
            :show-header="!narrow"
            :loading="loading"
            :data="dataList"
            :size="size"
            :columns="visibleColumns(dynamicColumns)"
            empty-text="正在查询…"
          >
            <template #activity="{ row }">
              <div class="activity-identity">
                <img
                  v-if="row.activity?.coverImageUrl"
                  :src="row.activity.coverImageUrl"
                  alt=""
                  loading="lazy"
                />
                <div>
                  <a
                    :href="destination(row)"
                    class="activity-name"
                    :data-activity-row="row.id"
                    :title="row.title"
                    @click="visit($event, row)"
                    @keydown.up.prevent="
                      move($event, '[data-activity-row]', true)
                    "
                    @keydown.down.prevent="
                      move($event, '[data-activity-row]', false)
                    "
                    >{{ row.title }}</a
                  >
                  <div v-if="row.review" class="activity-sub">
                    {{
                      row.review.requestType === "initial"
                        ? "发布申请"
                        : "变更申请"
                    }}
                    · 第 {{ row.review.requestVersion }} 版
                  </div>
                  <div
                    v-else-if="row.activity"
                    class="activity-sub"
                    :title="row.activity.location"
                  >
                    {{
                      row.activity.location ||
                      (row.activity.isOnline ? "线上活动" : "地点未填写")
                    }}
                  </div>
                </div>
              </div>
              <div v-if="narrow" class="mobile-facts">
                <span v-if="formal" class="formal-time"
                  >{{ schedule(row).day }}　{{ schedule(row).time }}</span
                >
                <span v-if="row.activity"
                  >{{ typeName(row.activity.activityTypeCode) }} ·
                  {{
                    row.activity.isPublicRegistration
                      ? "公开报名"
                      : "非公开报名"
                  }}</span
                >
                <span v-if="department(row)">{{ department(row) }}</span>
                <span v-if="!formal" class="workspace-date"
                  >{{ schedule(row).day }} {{ schedule(row).time }}</span
                >
                <span v-if="row.activity && drafts"
                  >修改于
                  {{ date(row.activity.updatedAt).replace("T", " ") }}</span
                >
              </div>
              <div v-if="narrow" class="mobile-bottom">
                <State :row="row" /><Actions :row="row" />
              </div>
            </template>
            <template #department="{ row }">
              <div class="activity-dept">
                {{ department(row) || "名称暂不可用" }}
              </div>
              <div v-if="row.activity" class="activity-sub">
                {{ typeName(row.activity.activityTypeCode) }} ·
                {{
                  row.activity.isPublicRegistration ? "公开报名" : "非公开报名"
                }}
              </div>
            </template>
            <template #schedule="{ row }">
              <div class="workspace-date">{{ schedule(row).day }}</div>
              <div class="activity-sub workspace-date">
                {{ schedule(row).time }}
              </div>
            </template>
            <template #state="{ row }"><State :row="row" /></template>
            <template #operation="{ row }"><Actions :row="row" /></template>
          </pure-table>
          <el-pagination
            v-if="pagination.total && !loading"
            class="activity-pages"
            :page-size="pagination.pageSize"
            :current-page="pagination.currentPage"
            :total="pagination.total"
            :page-sizes="[10, 20, 50, 100]"
            :layout="
              narrow ? 'prev, pager, next' : 'sizes, prev, pager, next, jumper'
            "
            :pager-count="narrow ? 5 : 7"
            @size-change="handleSizeChange"
            @current-change="showResults"
          />
        </template>
      </template>
    </PureTableBar>
  </div>
</template>
