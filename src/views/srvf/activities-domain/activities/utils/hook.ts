import { optionLabel } from "@/srvf-kit/utils/option-label";
import { computed, h, ref, watch, onScopeDispose } from "vue";
import { pendingActivities } from "./closeout";
import { useActivityProgress } from "./progress";
import { useApprovalTodos } from "../../../workbench/utils/todos";
import { useRoute, useRouter } from "vue-router";
import { useUserStoreHook } from "@/store/modules/user";
import { listPageNumber } from "./list-context";
import dayjs from "dayjs";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { useSrvfList, useActionStates } from "@/srvf-kit";
import { fetchAllPages } from "@/srvf-kit/composables/fetchAllPages";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import ActivityForm, {
  type ActivityFormModel,
  type ActivityOption
} from "../form.vue";
import {
  getActivities,
  getActivity,
  type ActivityDetail,
  updateActivity,
  deleteActivity,
  activityBizErrorMessage,
  type ActivityItem,
  type ActivityListQuery,
  type UpdateActivityBody
} from "@/api/srvf-activity";
import { markdownBody, beijingInput, beijingIso } from "../simple/state";
import { getSimpleOrganizations } from "@/api/srvf-simple-activity";
import { simpleDraftPath } from "../simple/state";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import {
  openPublishDialog,
  openCompleteDialog,
  openCancelDialog
} from "./lifecycle";

/**
 * 活动状态 code → tag 颜色（仅展示色；状态文案改由 activity_status 字典提供，前端不臆造）。
 * code 取自契约 activity_status 闭集（draft / published / cancelled / completed）+ terminated。
 */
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

// Frozen API lifecycle states; the dictionary can omit terminated/archived.
const STATUS_LABEL_FALLBACK: Record<string, string> = {
  draft: "草稿",
  published: "已发布",
  completed: "已完结",
  cancelled: "已取消",
  terminated: "已终止",
  archived: "已归档"
};

export function useActivities() {
  const { refresh } = useApprovalTodos();
  const router = useRouter();
  const route = useRoute();
  const restricted = computed(() => useUserStoreHook().roles.includes("USER"));
  const saved = window.history.state?.srvfActivityList ?? route.query;
  const keyword = (value: unknown) =>
    typeof value === "string" ? value.trim().slice(0, 200) : "";
  const selectedStatus = (value: unknown) =>
    typeof value === "string" && value.length <= 64 ? value : "";
  const appliedName = ref(keyword(saved.q));
  const nameDraft = ref(appliedName.value);
  const pendingCompletion =
    route.query.statusCode === "published" && route.query.phase === "ended";
  const statusCode = ref(
    pendingCompletion
      ? "published"
      : restricted.value
        ? ""
        : selectedStatus(saved.statusCode)
  );
  const initiatedByMe = ref(saved.initiatedByMe === "true");
  const statusOptions = computed(() => {
    const codes = new Set(Object.keys(STATUS_LABEL_FALLBACK));
    if (statusCode.value) codes.add(statusCode.value);
    return [...codes].map(code => ({ code, text: statusMeta(code).text }));
  });
  /** 共享字典标签解析器：活动类型 / 活动状态 code → 中文 */
  const dict = useSrvfDictStoreHook();
  dict.ensureTypes(["activity_type", "activity_status"]);

  const formRef = ref();

  // 活动列表仅需登录，前端不设 hasPerms 读码门。
  // 后端按组织授权范围过滤，无授权时只列本人发起的活动，并保留 Q-A7 状态限制。
  // 写操作按真实 RBAC 码做按钮级显隐（SUPER_ADMIN 拥有全部码故全部可见）。
  const canUpdate = hasPerms("activity.update.record");
  const canCreate = hasPerms("activity.create.record");
  const canDelete = hasPerms("activity.delete.record");
  const canPublish = hasPerms("activity.publish.record");
  const canCancel = hasPerms("activity.cancel.record");
  const canComplete = hasPerms("activity.complete.record");
  // 列表中可见的活动可通过标题进入详情，办理操作按各自权限显示。
  const canAct =
    canUpdate ||
    canCreate ||
    canDelete ||
    canPublish ||
    canCancel ||
    canComplete;
  const ownDraftIds = ref(new Set<string>());

  function canEdit(row: ActivityItem) {
    return (
      canUpdate ||
      (canCreate && row.statusCode === "draft" && ownDraftIds.value.has(row.id))
    );
  }

  // 列表项没有发起人字段。混合授权下可能看到别人的草稿，按“我发起的”核对。
  async function loadOwnDrafts(rows: ActivityItem[], isCurrent: () => boolean) {
    ownDraftIds.value.clear();
    if (!canCreate || canUpdate) return;
    const visibleDrafts = rows.filter(row => row.statusCode === "draft");
    if (!visibleDrafts.length) return;
    try {
      const onlyMine =
        initiatedByMe.value || !(canPublish || canCancel || canComplete);
      // 只查本页草稿覆盖的开始时间，翻页后不再继续旧查询。
      const starts = visibleDrafts.map(row => row.startAt).sort();
      const [organizations, drafts] = await Promise.all([
        getSimpleOrganizations(),
        onlyMine
          ? { items: visibleDrafts }
          : fetchAllPages((page, pageSize) => {
              if (!isCurrent()) throw Error("筛选条件已改变");
              return getActivities({
                page,
                pageSize,
                initiatedByMe: true,
                statusCode: "draft",
                dateFrom: starts[0],
                dateTo: starts.at(-1),
                q: appliedName.value || undefined
              });
            })
      ]);
      if (!isCurrent() || organizations.code !== 0) return;
      const allowed = new Set(organizations.data.map(o => o.organizationId));
      ownDraftIds.value = new Set(
        drafts.items
          .filter(row => allowed.has(row.organizationId))
          .map(row => row.id)
      );
    } catch {
      // 无法确认发起人或组织范围时，仍可通过标题查看活动。
    }
  }

  /** 下拉选项（懒加载；空数组 = 表单退化为文本输入） */
  const activityTypeOptions = ref<ActivityOption[]>([]);
  const genderRequirementOptions = ref<ActivityOption[]>([]);
  const organizationOptions = ref<ActivityOption[]>([]);

  let matches: ActivityItem[] | undefined;
  let scan = 0;
  onScopeDispose(() => {
    scan++;
  });
  const {
    dataList,
    loading,
    pagination,
    loadFailed,
    onSearch: loadPage,
    retryFailedLoad
  } = useSrvfList<ActivityItem, ActivityListQuery>({
    fetch: async params => {
      if (pendingCompletion) {
        const request = ++scan;
        const page = params.page ?? 1;
        const pageSize = params.pageSize ?? 10;
        if (!matches) {
          const result = await pendingActivities(
            getActivities,
            params,
            () => request === scan
          );
          if (request !== scan) throw Error("筛选条件已改变");
          matches = result;
        }
        return {
          code: 0,
          data: {
            items: matches.slice((page - 1) * pageSize, page * pageSize),
            total: matches.length,
            page,
            pageSize
          }
        };
      }
      const result = await getActivities(params);
      if (
        result.code === 0 &&
        (!Array.isArray(result.data?.items) ||
          !Number.isSafeInteger(result.data.total) ||
          result.data.total < 0 ||
          result.data.page !== params.page ||
          result.data.pageSize !== params.pageSize)
      ) {
        throw new Error("Invalid activity page");
      }
      return result;
    },
    buildParams: () => ({
      q: appliedName.value || undefined,
      initiatedByMe: initiatedByMe.value || undefined,
      statusCode: restricted.value ? undefined : statusCode.value || undefined,
      includeArchived: !restricted.value && !statusCode.value ? true : undefined
    }),
    clearRowsOnLoad: true,
    errorMessage: "加载活动列表失败",
    onLoaded: (rows, isCurrent) => {
      const lastPage = Math.max(
        1,
        Math.ceil(pagination.total / pagination.pageSize)
      );
      if (pagination.currentPage <= lastPage) {
        void loadOwnDrafts(rows, isCurrent);
        return;
      }

      // Only an accepted success can prove the saved page no longer exists.
      pagination.currentPage = lastPage;
      rememberList();
      void loadPage();
    }
  });

  const progress = useActivityProgress(dataList);
  function onSearch() {
    matches = undefined;
    return loadPage();
  }

  pagination.currentPage = listPageNumber(saved.page, 1);
  pagination.pageSize = listPageNumber(saved.pageSize, 10, 100);
  // PureTable mutates its pagination prop before emitting. Keep its copy
  // separate from the authoritative request and history state.
  const tablePagination = computed(() => ({ ...pagination }));

  function listQuery() {
    return {
      q: appliedName.value || undefined,
      statusCode:
        restricted.value && !pendingCompletion
          ? undefined
          : statusCode.value || undefined,
      initiatedByMe: initiatedByMe.value ? "true" : undefined,
      page:
        pagination.currentPage === 1
          ? undefined
          : String(pagination.currentPage),
      pageSize:
        pagination.pageSize === 10 ? undefined : String(pagination.pageSize),
      phase: pendingCompletion ? "ended" : undefined
    };
  }

  // Store the applied state on this history entry, not globally. Changing the
  // route query on every filter/page would remount the whole list in LayFrame.
  function rememberList() {
    window.history.replaceState(
      { ...window.history.state, srvfActivityList: listQuery() },
      ""
    );
  }

  function onFilterChange() {
    pagination.currentPage = 1;
    rememberList();
    onSearch();
  }

  function submitName() {
    appliedName.value = keyword(nameDraft.value);
    nameDraft.value = appliedName.value;
    onFilterChange();
  }

  function clearFilters() {
    nameDraft.value = "";
    appliedName.value = "";
    statusCode.value = pendingCompletion ? "published" : "";
    initiatedByMe.value = false;
    onFilterChange();
  }

  function handleSizeChange(size: number) {
    if (size === pagination.pageSize) return;
    pagination.pageSize = size;
    pagination.currentPage = 1;
    rememberList();
    void loadPage();
  }

  function handleCurrentChange(page: number) {
    // An empty loading/failed table can emit a clamp before its total is known.
    if (loading.value || loadFailed.value || page === pagination.currentPage)
      return;
    pagination.currentPage = page;
    rememberList();
    void loadPage();
  }

  /**
   * 批量按钮态：活动是状态机最重的一张表——已取消的活动「发布/取消」都不该点，
   * 但这不是权限问题（超管也一样被拒，2026-08-01 实测 `state_forbidden`）。
   * 由后端逐条裁决，把「状态不允许」与「没权限」在 tooltip 上分开。
   *
   * 用 watch 而不是改 useSrvfList：列表原语是多页共用的，不为一处需求动它。
   */
  const {
    load: loadStates,
    isBlocked: stateBlocked,
    blockTip: stateTip,
    buildItems: buildStateItems
  } = useActionStates();

  const ACTIVITY_ACTIONS = [
    "activity.publish.record",
    "activity.cancel.record",
    "activity.complete.record"
  ];

  watch(dataList, rows => {
    const ids = (rows as ActivityItem[]).map(r => r.id).filter(Boolean);
    // 空列表也要让上一页尚未返回的查询失效。
    void loadStates(buildStateItems("activity", ids, ACTIVITY_ACTIONS));
  });

  const columns: TableColumnList = [
    {
      label: "标题",
      prop: "title",
      minWidth: 180,
      align: "left",
      slot: "detailEntry"
    },
    {
      label: "状态与进度",
      prop: "statusCode",
      minWidth: 170,
      slot: "statusCode"
    },
    {
      label: "类型",
      prop: "activityTypeCode",
      minWidth: 130,
      align: "left",
      formatter: ({ activityTypeCode }) =>
        optionLabel(dict, "activity_type", activityTypeCode)
    },
    { label: "地点", prop: "location", minWidth: 140, align: "left" },
    {
      label: "开始时间",
      prop: "startAt",
      minWidth: 160,
      align: "left",
      formatter: ({ startAt }) =>
        startAt ? dayjs(startAt).format("YYYY-MM-DD HH:mm") : "—"
    },
    {
      label: "公开报名",
      prop: "isPublicRegistration",
      minWidth: 100,
      slot: "isPublicRegistration"
    },
    ...(canAct
      ? [
          {
            label: "操作",
            fixed: "right" as const,
            width: canComplete ? 206 : 146,
            slot: "operation"
          }
        ]
      : [])
  ];

  /**
   * 状态 code → 展示元数据：文案优先查 activity_status 字典，字典没有的（如 terminated）
   * 落 `STATUS_LABEL_FALLBACK`，仍未知时提示核对；颜色按 code 给展示色（未知 → info 灰）。
   */
  function statusMeta(code: string) {
    const fromDict = dict.label("activity_status", code);
    return {
      text:
        typeof fromDict === "string" && fromDict !== code
          ? fromDict
          : Object.hasOwn(STATUS_LABEL_FALLBACK, code)
            ? STATUS_LABEL_FALLBACK[code]
            : "状态待核对",
      type: Object.hasOwn(STATUS_TAG_TYPE, code)
        ? STATUS_TAG_TYPE[code]
        : ("info" as const)
    };
  }

  async function ensureFormOptions() {
    await dict.ensureTypes(["activity_type", "gender_requirement"]);
    activityTypeOptions.value = dict.options("activity_type");
    genderRequirementOptions.value = dict.options("gender_requirement");
    const result = await getSimpleOrganizations().catch(() => null);
    organizationOptions.value = (result?.data ?? []).map(o => ({
      label: o.pathLabel,
      value: o.organizationId
    }));
  }

  function buildUpdate(
    m: ActivityFormModel,
    original: ActivityFormModel
  ): UpdateActivityBody {
    const update: UpdateActivityBody = {};
    if (m.description !== original.description)
      update.description = m.description;
    if (m.registrationNotes !== original.registrationNotes)
      update.registrationNotes = m.registrationNotes;
    if (["completed", "cancelled", "terminated"].includes(m.statusCode))
      return update;
    const keys = [
      "title",
      "activityTypeCode",
      "organizationId",
      "location",
      "isOnline",
      "locationSupplement",
      "registrationModeCode",
      "visibilityCode",
      "requiresInsurance",
      "defaultLocationRequired"
    ] as const;
    for (const key of keys) {
      if (m[key] !== original[key]) Object.assign(update, { [key]: m[key] });
    }
    if (m.startAt !== original.startAt) update.startAt = beijingIso(m.startAt);
    if (m.endAt !== original.endAt) update.endAt = beijingIso(m.endAt);
    if (m.registrationModeCode !== original.registrationModeCode)
      update.isPublicRegistration = m.registrationModeCode === "open_apply";
    if (m.capacity !== original.capacity) update.capacity = m.capacity ?? null;
    if (m.genderRequirementCode !== original.genderRequirementCode)
      update.genderRequirementCode = m.genderRequirementCode || null;
    if (m.registrationDeadline !== original.registrationDeadline)
      update.registrationDeadline = m.registrationDeadline
        ? beijingIso(m.registrationDeadline)
        : null;
    if (m.defaultCheckInRadiusMeters !== original.defaultCheckInRadiusMeters)
      update.defaultCheckInRadiusMeters = m.defaultCheckInRadiusMeters ?? null;
    if (m.locationMoved) update.location = m.location.trim();
    if (m.locationMoved && !m.isOnline) {
      update.locationLongitude = m.locationLongitude;
      update.locationLatitude = m.locationLatitude;
    }
    return update;
  }

  /** 编辑时读取完整活动详情，按实际变更提交。 */
  async function editActivity(row: ActivityItem) {
    if (!canEdit(row)) return;
    if (row.statusCode === "draft")
      return router.push({
        path: simpleDraftPath(row.id),
        query: { ...listQuery(), edit: "1" }
      });
    await ensureFormOptions();
    let detail: ActivityDetail;
    try {
      const result = await getActivity(row.id);
      if (result.code !== 0) throw new Error("未能读取活动详情");
      detail = result.data;
      if (detail.statusCode === "draft")
        return router.push({
          path: simpleDraftPath(row.id),
          query: { ...listQuery(), edit: "1" }
        });
    } catch (error) {
      message(activityBizErrorMessage(error, "无法读取活动详情"), {
        type: "error"
      });
      return;
    }
    const original: ActivityFormModel = {
      isEdit: true,
      activityId: detail?.id,
      statusCode: detail?.statusCode ?? "",
      title: detail?.title ?? "",
      activityTypeCode: detail?.activityTypeCode ?? "",
      allocationModeCode: "first_come",
      organizationId: detail.organizationId,
      startAt: beijingInput(detail.startAt).slice(0, 19),
      endAt: beijingInput(detail.endAt).slice(0, 19),
      location: detail?.location ?? "",
      isOnline: detail?.isOnline ?? false,
      locationSupplement: detail?.locationSupplement ?? "",
      locationLongitude:
        detail?.locationLongitude == null
          ? undefined
          : Number(detail.locationLongitude),
      locationLatitude:
        detail?.locationLatitude == null
          ? undefined
          : Number(detail.locationLatitude),
      description: detail?.description ?? "",
      capacity: detail?.capacity ?? undefined,
      genderRequirementCode: detail?.genderRequirementCode ?? "",
      registrationDeadline: detail?.registrationDeadline
        ? beijingInput(detail.registrationDeadline).slice(0, 19)
        : "",
      registrationNotes: detail?.registrationNotes ?? "",
      registrationModeCode:
        detail?.registrationModeCode ??
        (detail?.isPublicRegistration === false ? "admin_only" : "open_apply"),
      visibilityCode: detail?.visibilityCode ?? "internal",
      requiresInsurance: detail?.requiresInsurance ?? false,
      defaultLocationRequired: detail?.defaultLocationRequired ?? false,
      defaultCheckInRadiusMeters: detail?.defaultCheckInRadiusMeters ?? null,
      content: markdownBody(detail?.content)
    };
    addDialog({
      title: "编辑活动",
      width: "min(1000px, calc(100vw - 32px))",
      top: "5vh",
      class: "srvf-form-dialog srvf-activity-edit-dialog",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: { ...original },
        activityTypeOptions: activityTypeOptions.value,
        genderRequirementOptions: genderRequirementOptions.value,
        organizationOptions: organizationOptions.value
      },
      contentRenderer: () => h(ActivityForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const formComp = formRef.value;
        const curData = options.props.formInline as ActivityFormModel;
        formComp.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            const isTerminal =
              row.statusCode === "completed" ||
              row.statusCode === "cancelled" ||
              row.statusCode === "terminated";
            try {
              const body = buildUpdate(curData, original);
              if (Object.keys(body).length) {
                await updateActivity(row.id, body);
              }
            } catch (err: any) {
              // 终态被拒时给准确成因,别让人以为是自己填错了哪一项
              if (isTerminal && Number(err?.response?.data?.code) === 20030) {
                message(
                  "活动已完结、取消或终止，不能再修改。如需更正，请联系管理员。",
                  { type: "error", duration: 6000 }
                );
                closeLoading();
                return;
              }
              throw err;
            }
            message("修改成功", { type: "success" });
            done();
            onSearch();
          } catch (error: any) {
            message(activityBizErrorMessage(error, "保存失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  /** 删除（删前 confirm；后端软删，删除 ≠ 取消，cancelled 仍可删） */
  function handleDelete(row: ActivityItem) {
    ElMessageBox.confirm(`确定要删除活动「${row.title}」吗？`, "系统提示", {
      confirmButtonText: "确定",
      cancelButtonText: "取消",
      type: "warning"
    })
      .then(async () => {
        try {
          await deleteActivity(row.id);
          message("删除成功", { type: "success" });
          afterLifecycle();
        } catch (error: any) {
          message(activityBizErrorMessage(error, "删除失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 发布（draft → published；与作战室共用 openPublishDialog：共享确认） */
  function handlePublish(row: ActivityItem) {
    openPublishDialog(
      {
        id: row.id,
        title: row.title,
        visibilityCode: row.visibilityCode,
        requiresInsurance: row.requiresInsurance
      },
      afterLifecycle
    );
  }

  /** 完结（published → completed；唯一完结通路，与作战室共用 openCompleteDialog） */
  function handleComplete(row: ActivityItem) {
    openCompleteDialog({ id: row.id, title: row.title }, afterLifecycle);
  }

  function handleCancel(row: ActivityItem) {
    openCancelDialog(row, afterLifecycle);
  }

  function afterLifecycle() {
    void refresh(true);
    void onSearch();
  }

  /** 进入活动作战室（实体详情页）：行内「管理」入口，router.push 带 activity id（非侧栏菜单）。
   *  页签标题带活动名（动态 params 路由需显式 push 页签，pure-admin 范式）。 */
  function openCockpit(row: ActivityItem) {
    useMultiTagsStoreHook().handleTags("push", {
      path: "/srvf/activities-domain/activities/:id",
      name: "SrvfActivityCockpit",
      params: { id: row.id },
      query: listQuery(),
      meta: { title: `活动 · ${row.title}` }
    });
    router.push({
      name: "SrvfActivityCockpit",
      params: { id: row.id },
      query: listQuery()
    });
  }

  return {
    canEdit,
    canDelete,
    canPublish,
    canCancel,
    canComplete,
    progress,
    stateBlocked,
    stateTip,
    loading,
    columns,
    dataList,
    pagination: tablePagination,
    statusMeta,
    initiatedByMe,
    nameDraft,
    statusCode,
    statusOptions,
    restricted,
    pendingCompletion,
    loadFailed,
    retryFailedLoad,
    submitName,
    clearFilters,
    onSearch,
    onFilterChange,
    editActivity,
    openCockpit,
    handleDelete,
    handlePublish,
    handleComplete,
    handleCancel,
    handleSizeChange,
    handleCurrentChange
  };
}
