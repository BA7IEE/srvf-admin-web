import { computed, nextTick, onScopeDispose, ref, watch } from "vue";
import { useEventListener } from "@vueuse/core";
import { ElMessageBox } from "element-plus";
import { useRoute, useRouter } from "vue-router";
import { useUserStoreHook } from "@/store/modules/user";
import {
  getRecentAccountId,
  hasPerms,
  recentSessionEpoch,
  isCurrentSessionEpoch
} from "@/utils/auth";
import { getAdminMe } from "@/api/user";
import {
  getActivities,
  type ActivityListQuery,
  type ActivityItem
} from "@/api/srvf-activity";
import { formalStatuses } from "@/api/srvf-activity-scope";
import {
  getMyManagedDrafts,
  type PendingReviewFilter
} from "@/api/srvf-activity-publish-review";
import {
  getOrgTreeOptions,
  type OrgTreeOptionItem
} from "@/api/srvf-organization";
import { getSimpleOrganizations } from "@/api/srvf-simple-activity";
import { useSrvfList } from "@/srvf-kit";
import { readPermission } from "../../../workbench/publish-review/state";
import {
  activityListPath,
  activityListQuery,
  listContext,
  listPageNumber
} from "./list-context";
import { beijingIso, simpleDraftPath, recoveryStore } from "../simple/state";
import { pendingActivities } from "./closeout";
import { reviewQueue } from "./review-queue";
import {
  departmentChoices,
  ownDrafts,
  scopedRows,
  type WorkspaceRow
} from "./workspace";

type Query = ActivityListQuery & Pick<PendingReviewFilter, "requestType">;
const word = (value: unknown, max = 200) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
const day = (value: unknown) => {
  const date = word(value, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))
    ? date
    : "";
};

export function useWorkspace() {
  const route = useRoute();
  const router = useRouter();
  const root = ref<HTMLElement>();
  const stored = listContext(route.query);
  const view =
    stored.view === "submitted"
      ? "submitted"
      : stored.view === "reviews"
        ? "reviews"
        : stored.view === "drafts" || stored.statusCode === "draft"
          ? "drafts"
          : "formal";
  const drafts = view === "drafts",
    reviews = view === "reviews",
    submitted = view === "submitted";
  const pendingCompletion =
    view === "formal" &&
    stored.statusCode === "published" &&
    stored.phase === "ended";
  const restricted = computed(() => useUserStoreHook().roles.includes("USER"));
  const canReadReviews = computed(() => hasPerms(readPermission));
  const managed = computed(() => drafts && restricted.value);
  const statusCode = ref(
    view === "formal" &&
      (!restricted.value || pendingCompletion) &&
      [...formalStatuses, "archived", "cancelled"].includes(
        word(stored.statusCode)
      )
      ? word(stored.statusCode)
      : ""
  );
  const requestType = ref<"initial" | "change" | "">(
    reviews &&
      (stored.requestType === "initial" || stored.requestType === "change")
      ? stored.requestType
      : ""
  );
  const personal = computed(
    () => drafts || ["archived", "cancelled"].includes(statusCode.value)
  );
  const initiatedByMe = ref(
    !drafts && !reviews && stored.initiatedByMe === "true"
  );
  const organizationId = ref(
    managed.value ? "" : word(stored.organizationId, 64)
  );
  const includeDescendants = ref(stored.includeDescendants === "true");
  const activityTypeCode = ref(
    !reviews && !managed.value ? word(stored.activityTypeCode, 64) : ""
  );
  const dates = ref<string[] | null>(
    !reviews && !managed.value && day(stored.dateFrom) && day(stored.dateTo)
      ? [day(stored.dateFrom), day(stored.dateTo)]
      : null
  );
  const missingRow = ref(false);
  const appliedName = ref(word(stored.q));
  const nameDraft = ref(appliedName.value);
  const epoch = recentSessionEpoch.value;
  const invalid = ref(!isCurrentSessionEpoch(epoch));
  const accessNote = ref("");
  const reviewFailed = ref(false);
  const reviewReadVerified = ref(false);
  const userId = ref("");
  const memberId = ref("");
  const hasMember = computed(() => !!memberId.value);
  const organizations = ref<OrgTreeOptionItem[]>([]);
  const orgFailed = ref(false);
  const recent = ref<string[]>([]);
  const departments = computed(() => departmentChoices(organizations.value));
  const orgNames = computed(
    () => new Map(departments.value.map(option => [option.id, option.label]))
  );
  let generation = 0;
  let active = true;
  const current = () =>
    active && !invalid.value && isCurrentSessionEpoch(epoch);
  onScopeDispose(() => {
    active = false;
  });
  async function loadOrganizations() {
    if (managed.value) return;
    orgFailed.value = false;
    try {
      if (hasPerms("org.read.node")) {
        const { code, data } = await getOrgTreeOptions();
        if (code !== 0 || !Array.isArray(data)) throw Error();
        if (current()) organizations.value = data;
      } else if (hasPerms("activity.create.record") && !reviews) {
        const { code, data } = await getSimpleOrganizations();
        if (code !== 0 || !Array.isArray(data)) throw Error();
        if (current())
          organizations.value = data.map(row => ({
            id: row.organizationId,
            label: row.pathLabel,
            code: null,
            children: []
          }));
      }
    } catch {
      if (current()) orgFailed.value = true;
    }
  }
  function invalidate() {
    generation++;
    missingRow.value = false;
    invalid.value = true;
    userId.value = "";
    memberId.value = "";
    organizations.value = [];
    recent.value = [];
    dataList.value = [];
    pagination.total = 0;
    appliedName.value = nameDraft.value = "";
  }
  function recovery() {
    return recoveryStore(
      localStorage,
      sessionStorage,
      location.origin,
      userId.value
    );
  }
  async function forget(id: string) {
    if (!current() || !userId.value) return;
    const confirmed = await ElMessageBox.confirm(
      "仅移除本机访问记录，草稿仍保留在我的草稿中。",
      "从最近打开中移除",
      { confirmButtonText: "确定", cancelButtonText: "取消" }
    ).catch(() => false);
    if (!confirmed || !current() || !userId.value) return;
    recovery().forget(id);
    recent.value = recent.value.filter(key => key !== id);
  }
  const {
    dataList,
    loading,
    pagination,
    loadFailed: listFailed,
    onSearch: loadPage,
    retryFailedLoad: retryList
  } = useSrvfList<WorkspaceRow, Query>({
    clearRowsOnLoad: true,
    errorMessage: "未能读取活动，请重试",
    buildParams: () => ({
      q: appliedName.value || undefined,
      statusCode: drafts ? "draft" : statusCode.value || undefined,
      initiatedByMe: personal.value || initiatedByMe.value || undefined,
      requestType: requestType.value || undefined,
      organizationId: organizationId.value || undefined,
      includeDescendants:
        organizationId.value && includeDescendants.value ? true : undefined,
      activityTypeCode: activityTypeCode.value || undefined,
      dateFrom: dates.value?.[0]
        ? beijingIso(dates.value[0] + "T00:00:00")
        : undefined,
      dateTo: dates.value?.[1]
        ? beijingIso(dates.value[1] + "T23:59:59.999")
        : undefined
    }),
    fetch: async params => {
      const token = ++generation;
      const valid = () => current() && token === generation;
      const check = () => {
        if (!valid()) throw Error("账号或条件已改变");
      };
      const { page = 1, pageSize = 10, requestType: kind, ...filters } = params;
      const from = (page - 1) * pageSize;
      const local = (items: WorkspaceRow[]) => ({
        code: 0,
        data: {
          page,
          pageSize,
          items: items.slice(from, from + pageSize),
          total: items.length
        }
      });
      accessNote.value = "";
      reviewFailed.value = false;
      reviewReadVerified.value = false;
      // 查验失败时不展示部分结果。待办只在原处解释失败，避免通用列表再弹一次错误。
      const reviewFailure = () => {
        check();
        reviewFailed.value = true;
        return local([]);
      };
      check();
      const me = await getAdminMe().catch(error => {
        if (!reviews) throw error;
        return null;
      });
      check();
      const account = getRecentAccountId();
      if (!me || me.code !== 0 || !me.data?.userId) {
        if (reviews) return reviewFailure();
        throw Error("身份未核实");
      }
      if (
        (account && me.data.userId !== account) ||
        (userId.value &&
          (userId.value !== me.data.userId ||
            memberId.value !== (me.data.memberId?.trim() || "")))
      ) {
        invalidate();
        throw Error("登录账号已变化");
      }
      userId.value = me.data.userId;
      memberId.value = me.data.memberId?.trim() || "";
      if (personal.value && !hasMember.value) {
        accessNote.value =
          "当前账号未绑定队员，无法核对发起人。请联系管理员核对账号。";
        return local([]);
      }
      if (drafts) {
        try {
          recent.value = recovery().recent();
        } catch {
          recent.value = [];
        }
      }
      if (managed.value) {
        return local(
          await scopedRows(
            getMyManagedDrafts,
            row => row.activityId,
            async rows => ownDrafts(rows, params.q),
            valid
          )
        );
      }
      if (reviews) {
        const list = canReadReviews.value
          ? await reviewQueue(
              userId.value,
              {
                requestType: kind,
                organizationId: params.organizationId,
                includeDescendants: params.includeDescendants
              },
              params.q,
              valid,
              () => {
                reviewReadVerified.value = true;
              }
            ).catch(() => undefined)
          : null;
        check();
        if (list === undefined) return reviewFailure();
        if (!list)
          accessNote.value = reviewReadVerified.value
            ? "无法核实哪些申请可由你处理"
            : "当前账号没有查看发布申请的权限。";
        return local(list ?? []);
      }
      const item = (activity: ActivityItem): WorkspaceRow => ({
        id: activity.id,
        title: activity.title,
        activity
      });
      if (pendingCompletion) {
        const result = await pendingActivities(getActivities, filters, valid);
        check();
        return local(result.map(item));
      }
      const result = await getActivities({ ...filters, page, pageSize });
      check();
      return {
        code: result.code,
        data: { ...result.data, items: result.data.items.map(item) }
      };
    },
    onLoaded: (_, isCurrent) => {
      if (reviewFailed.value || accessNote.value) return;
      const last = Math.max(
        1,
        Math.ceil(pagination.total / pagination.pageSize)
      );
      if (pagination.currentPage > last) {
        pagination.currentPage = last;
        rememberList();
        void loadPage();
      } else if (restore) {
        restore = false;
        void nextTick(() => {
          if (!current() || !isCurrent() || !root.value) return;
          const nodes = [
            ...root.value.querySelectorAll<HTMLElement>("[data-activity-row]")
          ];
          const match = nodes.find(
            node => node.dataset.activityRow === stored.focus
          );
          if (view === "formal") {
            missingRow.value = !match;
            if (moved || document.activeElement !== document.body) return;
            if (!match) {
              root.value
                .querySelector<HTMLElement>("#activity-search")
                ?.focus();
              return;
            }
            // 只恢复同一条目的阅读位置，列表重排后以原活动为准。
            if (
              scroller.value &&
              stored.account === getRecentAccountId() &&
              nodes.indexOf(match) + 1 === listPageNumber(stored.position, 0)
            ) {
              scroller.value.scrollTop = listPageNumber(stored.scrollTop, 0);
            }
            match.focus();
            return;
          }
          const row =
            match ??
            nodes[
              Math.min(nodes.length - 1, listPageNumber(stored.position, 1) - 1)
            ];
          (
            row ?? document.querySelector<HTMLElement>("#activity-search")
          )?.focus();
        });
      }
    }
  });
  const loadFailed = computed(() => listFailed.value || reviewFailed.value);
  const retryFailedLoad = () => (reviewFailed.value ? loadPage() : retryList());
  let restore = !!stored.focus;
  const scroller = computed(
    () =>
      root.value?.closest<HTMLElement>(".el-scrollbar__wrap") ??
      document.scrollingElement
  );
  let moved = false;
  if (view === "formal" && restore) {
    // 慢读期间用户已接手滚动，不再移动焦点或滚动条。
    useEventListener(
      scroller,
      ["wheel", "touchmove"],
      () => {
        moved = true;
      },
      { passive: true }
    );
    useEventListener(scroller, "scroll", () => {
      if (scroller.value?.scrollTop) moved = true;
    });
  }
  pagination.currentPage = listPageNumber(stored.page, 1);
  pagination.pageSize = listPageNumber(stored.pageSize, 10, 100);
  watch(recentSessionEpoch, invalidate, { flush: "sync" });
  watch(
    canReadReviews,
    allowed => {
      if (reviews && !allowed) invalidate();
    },
    { flush: "sync" }
  );
  const activities = computed(() =>
    dataList.value.flatMap(row => (row.activity ? [row.activity] : []))
  );
  function listQuery() {
    return {
      view,
      q: appliedName.value || undefined,
      statusCode: statusCode.value || undefined,
      phase: pendingCompletion ? "ended" : undefined,
      requestType: requestType.value || undefined,
      organizationId: organizationId.value || undefined,
      includeDescendants:
        organizationId.value && includeDescendants.value ? "true" : undefined,
      initiatedByMe: initiatedByMe.value ? "true" : undefined,
      activityTypeCode: activityTypeCode.value || undefined,
      dateFrom: dates.value?.[0],
      dateTo: dates.value?.[1],
      page: String(pagination.currentPage),
      pageSize: String(pagination.pageSize)
    };
  }
  function rememberList(focus?: string) {
    missingRow.value = false;
    const state = {
      srvfActivityList: {
        ...listQuery(),
        account: getRecentAccountId(),
        focus,
        scrollTop:
          view === "formal" && focus
            ? String(Math.round(scroller.value?.scrollTop ?? 0))
            : undefined,
        position: String(dataList.value.findIndex(row => row.id === focus) + 1)
      }
    };
    window.history.replaceState({ ...window.history.state, ...state }, "");
    return state;
  }
  function openRow(row: WorkspaceRow, edit = false) {
    if (!current() || loading.value || !dataList.value.includes(row)) return;
    const state = rememberList(row.id);
    const query = activityListQuery(listQuery());
    if (row.review)
      return router.push({
        name: "SrvfPublishReviewDetail",
        params: { reviewId: row.id },
        query: { ...query, from: "activities" },
        state
      });
    if (drafts)
      return router.push({
        path: simpleDraftPath(row.id),
        query: { ...query, edit: edit ? "1" : undefined },
        state
      });
    return router.push({
      name: "SrvfActivityCockpit",
      params: { id: row.id },
      query,
      state
    });
  }
  function switchView(next: string | number) {
    if (next !== view || pendingCompletion) {
      generation++;
      dataList.value = [];
      pagination.total = 0;
      loading.value = true;
      if (!submitted) rememberList();
      return router.push({
        path: activityListPath,
        query: { view: String(next) },
        state: { focusActivityView: true }
      });
    }
  }
  function submitName() {
    if (view === "formal") restore = false;
    appliedName.value = nameDraft.value = word(nameDraft.value);
    pagination.currentPage = 1;
    rememberList();
    void loadPage();
  }
  function clearFilters() {
    nameDraft.value =
      requestType.value =
      organizationId.value =
      activityTypeCode.value =
        "";
    dates.value = null;
    includeDescendants.value = initiatedByMe.value = false;
    statusCode.value = pendingCompletion ? "published" : "";
    submitName();
  }
  function handleSizeChange(size: number) {
    if (size === pagination.pageSize) return;
    pagination.pageSize = size;
    pagination.currentPage = 1;
    rememberList();
    void loadPage();
  }
  function handleCurrentChange(page: number) {
    if (loading.value || loadFailed.value || page === pagination.currentPage)
      return;
    pagination.currentPage = page;
    rememberList();
    return loadPage();
  }
  return {
    root,
    view,
    drafts,
    submitted,
    reviews,
    restricted,
    managed,
    pendingCompletion,
    canReadReviews,
    reviewReadVerified,
    personal,
    invalid,
    activities,
    dataList,
    loading,
    loadFailed,
    missingRow,
    pagination,
    onSearch: loadPage,
    retryFailedLoad,
    handleSizeChange,
    handleCurrentChange,
    switchView,
    openRow,
    clearFilters,
    submitName,
    statusCode,
    nameDraft,
    initiatedByMe,
    requestType,
    organizationId,
    includeDescendants,
    activityTypeCode,
    dates,
    userId,
    memberId,
    hasMember,
    recent,
    forget,
    departments,
    orgNames,
    loadOrganizations,
    orgFailed,
    accessNote
  };
}
