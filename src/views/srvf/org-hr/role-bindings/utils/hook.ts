import dayjs from "dayjs";
import { formatVisibleMember } from "@/srvf-kit/utils/member-label";
import { h, reactive, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { useSrvfList } from "@/srvf-kit";
import { getRoleOptions, type RoleOptionItem } from "@/api/srvf-role";
import { getUserOptions, type UserOptionItem } from "@/api/srvf-user";
import {
  getMemberOptions,
  getPositionAssignments,
  type MemberOptionItem,
  type PositionAssignmentItem
} from "@/api/srvf-position-assignment";
import { getOrgOptions, type OrgOptionItem } from "@/api/srvf-organization";
import {
  getActivities,
  getActivityOptions,
  type ActivityOptionItem
} from "@/api/srvf-activity";
import {
  getRoleBindingsPage,
  createRoleBinding,
  updateRoleBinding,
  deleteRoleBinding,
  previewRoleBinding,
  PRINCIPAL_TYPE_LABEL,
  SCOPE_TYPE_LABEL,
  BINDING_STATUS_LABEL,
  BINDING_STATUS_TAG,
  ROLE_BINDING_EFFECTIVE_META,
  roleBindingEffectiveState,
  roleBindingBizErrorMessage,
  type RoleBindingItem,
  type PrincipalType,
  type ScopeType,
  type BindingStatus,
  type RoleBindingListQuery
} from "@/api/srvf-role-binding";
import RoleBindingForm, { type RoleBindingFormModel } from "../form.vue";

/** 任职选择器候选项形状（principalType=POSITION_ASSIGNMENT 时的下拉,标签自拼"队员-职务@组织"）。 */
type PositionAssignmentOption = { id: string; label: string };

function bindingPrincipalLabel(row: RoleBindingItem) {
  const typeLabel =
    PRINCIPAL_TYPE_LABEL[row.principalType] ?? row.principalType;
  const principal = row.principal;
  if (!principal || principal.type !== row.principalType) {
    return row.principalType === "SYSTEM"
      ? typeLabel
      : [typeLabel, "主体信息不可用"].join(" · ");
  }
  if (principal.type === "MEMBER" || principal.type === "POSITION_ASSIGNMENT") {
    const member = formatVisibleMember({
      label: principal.memberLabel,
      realName: principal.realName,
      memberNo: principal.memberNo
    });
    if (principal.type === "MEMBER") return member;
    return [typeLabel, member, principal.id?.trim()]
      .filter(Boolean)
      .join(" · ");
  }
  if (principal.type === "USER") {
    return (
      [principal.username?.trim(), principal.nickname?.trim()]
        .filter(Boolean)
        .join(" · ") || typeLabel
    );
  }
  return typeLabel;
}

function bindingRoleLabel(row: RoleBindingItem) {
  return row.role?.displayName?.trim() || row.roleId;
}

/**
 * 角色绑定（主体 → 角色 @ scope 的实际授予，是 scoped-authz 判权的数据源；
 * 与「角色权限」页(system/rbac，角色→权限码静态定义)是两个不同心智，见蓝图 §7）。
 */
export function useRoleBindings() {
  const route = useRoute();
  const canRead = hasPerms("role-binding.read.record");
  const canCreate = hasPerms("role-binding.create.record");
  const canUpdate = hasPerms("role-binding.update.record");
  const canDelete = hasPerms("role-binding.delete.record");

  const principalTypeFilter = ref<"" | PrincipalType>("");
  const scopeTypeFilter = ref<"" | ScopeType>("");
  const statusFilter = ref<"" | BindingStatus>("");
  const includeExpired = ref(false);
  const keyword = ref("");

  /**
   * 按某主体精确预筛（自「用户管理 → 查看授权」等下钻入口经 route.query 传入）。
   * principalId 精确匹配、principalLabel 仅供顶部提示条展示"正在查看谁的授权"。
   * 从下拉筛选区独立出来——它是"从别处带上下文进来"的锚，不是常规过滤项。
   */
  const principalIdFilter = ref("");
  const principalLabel = ref("");
  /** 是否处于按主体锁定态（顶部提示条 + 清除入口据此显隐） */
  const principalLocked = ref(false);

  /** 从 route.query 吸收下钻锚（首挂载 + keep-alive 缓存导航都覆盖） */
  function seedFromQuery() {
    const pid = route.query.principalId;
    const ptype = route.query.principalType;
    const plabel = route.query.principalLabel;
    if (typeof pid === "string" && pid) {
      principalIdFilter.value = pid;
      principalLabel.value = typeof plabel === "string" ? plabel : pid;
      principalLocked.value = true;
      if (typeof ptype === "string") {
        principalTypeFilter.value = ptype as PrincipalType;
      }
    }
  }
  seedFromQuery();
  // keep-alive 缓存下再次带 query 进来不会重跑 setup → watch principalId 变化补搜
  watch(
    () => route.query.principalId,
    () => {
      seedFromQuery();
      pagination.currentPage = 1;
      onSearch();
    }
  );
  const visibleActivityTitles = ref(new Map<string, string>());
  const pendingActivityIds = ref(new Set<string>());

  function isActivityLabelPending(row: RoleBindingItem) {
    return (
      row.scopeType === "ACTIVITY" &&
      pendingActivityIds.value.has(row.scopeActivityId ?? "")
    );
  }

  function bindingScopeLabel(row: RoleBindingItem) {
    const typeLabel = SCOPE_TYPE_LABEL[row.scopeType] ?? row.scopeType;
    if (row.scopeType !== "ACTIVITY") return typeLabel;
    if (!row.scopeActivityId?.trim()) return typeLabel + "：未提供活动";
    if (isActivityLabelPending(row)) return typeLabel + "：正在读取活动名称";
    const visibleTitle = visibleActivityTitles.value.get(row.scopeActivityId);
    if (visibleTitle === undefined) {
      return typeLabel + "：活动名称不可用";
    }
    const title = visibleTitle || "活动未命名";
    return typeLabel + "：" + title;
  }

  function bindingIdentity(row: RoleBindingItem) {
    return (
      [
        bindingPrincipalLabel(row),
        bindingRoleLabel(row),
        bindingScopeLabel(row)
      ].join(" / ") +
      "（绑定编号：" +
      row.id +
      "）"
    );
  }

  async function loadVisibleActivityTitles(
    items: RoleBindingItem[],
    isCurrent: () => boolean
  ) {
    visibleActivityTitles.value = new Map();
    const pending = reactive(
      new Set(
        items.flatMap(row =>
          row.scopeType === "ACTIVITY" && row.scopeActivityId?.trim()
            ? [row.scopeActivityId]
            : []
        )
      )
    );
    pendingActivityIds.value = pending;
    // 详情和通用标签解析没有活动列表的组织范围过滤；只从正常可见列表取名称。
    // 绑定可能指向较早或已归档的活动，不限于选择器的前 100 项。
    try {
      const pageSize = 100;
      for (let page = 1; pending.size > 0; page += 1) {
        const { code, data } = await getActivities({
          page,
          pageSize,
          includeArchived: true
        });
        if (!isCurrent() || code !== 0) return;
        for (const activity of data.items) {
          if (!pending.delete(activity.id)) continue;
          visibleActivityTitles.value.set(
            activity.id,
            activity.title?.trim() ?? ""
          );
        }
        if (!data.items.length || page * data.pageSize >= data.total) break;
      }
    } catch {
      // 名称读取失败不阻断绑定列表，不改用更宽的查询。
    } finally {
      // 仅释放本次扫描的待解析项；过期扫描不触碰新页面的集合。
      pending.clear();
    }
  }

  const formRef = ref();
  const {
    dataList,
    loading,
    loadFailed,
    pagination,
    onSearch,
    retryFailedLoad,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<RoleBindingItem, RoleBindingListQuery>({
    fetch: getRoleBindingsPage,
    clearRowsOnLoad: true,
    onLoaded: loadVisibleActivityTitles,
    buildParams: () => ({
      expand: "role,principal",
      ...(principalTypeFilter.value
        ? { principalType: principalTypeFilter.value }
        : {}),
      ...(principalIdFilter.value
        ? { principalId: principalIdFilter.value }
        : {}),
      ...(scopeTypeFilter.value ? { scopeType: scopeTypeFilter.value } : {}),
      ...(statusFilter.value ? { status: statusFilter.value } : {}),
      ...(includeExpired.value ? { includeExpired: true } : {}),
      ...(keyword.value.trim() ? { q: keyword.value.trim() } : {})
    }),
    errorMessage: "加载角色绑定失败",
    canRead
  });

  const principalTypeOptions = [
    { value: "", label: "全部主体类型" },
    ...Object.keys(PRINCIPAL_TYPE_LABEL).map(code => ({
      value: code,
      label: PRINCIPAL_TYPE_LABEL[code]
    }))
  ];
  const scopeTypeOptions = [
    { value: "", label: "全部范围" },
    ...Object.keys(SCOPE_TYPE_LABEL).map(code => ({
      value: code,
      label: SCOPE_TYPE_LABEL[code]
    }))
  ];
  const statusOptions = [
    { value: "", label: "全部状态" },
    ...Object.keys(BINDING_STATUS_LABEL).map(code => ({
      value: code,
      label: BINDING_STATUS_LABEL[code]
    }))
  ];

  /** 表单用下拉候选（各自懒加载一次;失败则对应选择器为空,不阻塞页面其余功能） */
  const roleOptions = ref<RoleOptionItem[]>([]);
  const userOptions = ref<UserOptionItem[]>([]);
  const memberOptions = ref<MemberOptionItem[]>([]);
  const positionAssignmentOptions = ref<PositionAssignmentOption[]>([]);
  const orgOptions = ref<OrgOptionItem[]>([]);
  const activityOptions = ref<ActivityOptionItem[]>([]);
  let formOptionsResolved = false;

  async function ensureFormOptions() {
    if (formOptionsResolved) return;
    formOptionsResolved = true;
    const tasks: Array<Promise<void>> = [
      getRoleOptions({ limit: 100 })
        .then(({ code, data }) => {
          if (code === 0) roleOptions.value = data.items;
        })
        .catch(() => {}),
      getUserOptions({ limit: 100 })
        .then(({ code, data }) => {
          if (code === 0) userOptions.value = data.items;
        })
        .catch(() => {}),
      getMemberOptions({ limit: 100 })
        .then(({ code, data }) => {
          if (code === 0) memberOptions.value = data.items;
        })
        .catch(() => {}),
      getPositionAssignments({
        status: "ACTIVE",
        pageSize: 100,
        expand: "member,position,organization"
      })
        .then(({ code, data }) => {
          if (code === 0) {
            positionAssignmentOptions.value = data.items.map(
              (it: PositionAssignmentItem) => ({
                id: it.id,
                label: `${formatVisibleMember(it.member)} · ${it.position?.name ?? it.positionId} @ ${it.organization?.name ?? it.organizationId}`
              })
            );
          }
        })
        .catch(() => {}),
      getOrgOptions({ limit: 100 })
        .then(({ code, data }) => {
          if (code === 0) orgOptions.value = data.items;
        })
        .catch(() => {}),
      getActivityOptions({ limit: 100 })
        .then(({ code, data }) => {
          if (code === 0) activityOptions.value = data.items;
        })
        .catch(() => {})
    ];
    await Promise.allSettled(tasks);
  }

  const columns: TableColumnList = [
    {
      label: "主体",
      align: "left",
      prop: "principal",
      minWidth: 160,
      formatter: bindingPrincipalLabel
    },
    {
      label: "角色",
      align: "left",
      prop: "role",
      minWidth: 130,
      formatter: bindingRoleLabel
    },
    {
      label: "生效范围",
      align: "left",
      prop: "scopeType",
      minWidth: 110,
      slot: "scopeType"
    },
    { label: "状态", prop: "status", minWidth: 90, slot: "status" },
    {
      // 「状态」是绑定自己的字段,这一列回答的是另一个问题:它此刻到底产不产生权限。
      // status=ACTIVE 但范围组织被停用 / 任期没到 / 任期已过时,后端一律不授权。
      label: "当前是否生效",
      prop: "effectiveState",
      minWidth: 120,
      slot: "effectiveState"
    },
    {
      label: "起始",
      align: "left",
      prop: "startedAt",
      minWidth: 110,
      formatter: ({ startedAt }) =>
        startedAt ? dayjs(startedAt).format("YYYY-MM-DD") : "—"
    },
    {
      label: "结束",
      align: "left",
      prop: "endedAt",
      minWidth: 110,
      formatter: ({ endedAt }) =>
        endedAt ? dayjs(endedAt).format("YYYY-MM-DD") : "—"
    },
    { label: "操作", fixed: "right" as const, width: 160, slot: "operation" }
  ];

  function statusMeta(code: string) {
    return {
      text: BINDING_STATUS_LABEL[code] ?? code,
      type: BINDING_STATUS_TAG[code] ?? ("info" as const)
    };
  }

  /** 该行此刻是否真的在产生权限（合并状态 / 范围失效 / 任期未到或已过四种成因）。 */
  function effectiveMeta(row: RoleBindingItem) {
    const state = roleBindingEffectiveState(row);
    return {
      state,
      meta: ROLE_BINDING_EFFECTIVE_META[state]
    };
  }

  /**
   * 范围已失效的绑定不给「恢复生效」入口：它所指的组织已停用 / 已删，
   * 恢复了也照样不产生权限，点一次只会让人以为修好了。
   * 正确做法是先恢复组织，或另建一条指向有效组织的绑定。
   */
  function canResume(row: RoleBindingItem) {
    return row.status === "SUSPENDED" && !row.scopeInactive;
  }

  /** 解除按主体锁定，回到全量角色绑定列表 */
  function clearPrincipalFilter() {
    principalIdFilter.value = "";
    principalLabel.value = "";
    principalLocked.value = false;
    principalTypeFilter.value = "";
    onFilterChange();
  }

  /** 新建：预检不通过时把 conflicts 写回同一份 ReDialog options.props（P1-C 同款两段式）。 */
  async function openCreateDialog() {
    await ensureFormOptions();
    const initial: RoleBindingFormModel = {
      principalType: "MEMBER",
      principalId: "",
      roleId: "",
      scopeType: "GLOBAL",
      scopeOrgId: "",
      scopeActivityId: "",
      scopeResourceType: "",
      scopeResourceId: "",
      startedAt: dayjs().format("YYYY-MM-DD"),
      endedAt: "",
      note: ""
    };
    addDialog({
      title: "新建角色绑定",
      width: "800px",
      top: "5vh",
      class: "srvf-form-dialog",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: initial,
        roleOptions: roleOptions.value,
        userOptions: userOptions.value,
        memberOptions: memberOptions.value,
        positionAssignmentOptions: positionAssignmentOptions.value,
        orgOptions: orgOptions.value,
        activityOptions: activityOptions.value,
        conflicts: []
      },
      contentRenderer: () => h(RoleBindingForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const curData = options.props.formInline as RoleBindingFormModel;
        formRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          const body = {
            principalType: curData.principalType,
            ...(curData.principalId
              ? { principalId: curData.principalId }
              : {}),
            roleId: curData.roleId,
            scopeType: curData.scopeType,
            ...(curData.scopeOrgId ? { scopeOrgId: curData.scopeOrgId } : {}),
            ...(curData.scopeActivityId
              ? { scopeActivityId: curData.scopeActivityId }
              : {}),
            ...(curData.scopeResourceType
              ? { scopeResourceType: curData.scopeResourceType }
              : {}),
            ...(curData.scopeResourceId
              ? { scopeResourceId: curData.scopeResourceId }
              : {}),
            ...(curData.startedAt ? { startedAt: curData.startedAt } : {}),
            ...(curData.endedAt ? { endedAt: curData.endedAt } : {}),
            ...(curData.note ? { note: curData.note } : {})
          };
          try {
            const preview = await previewRoleBinding(body);
            if (preview.code === 0 && !preview.data.valid) {
              options.props.conflicts = preview.data.conflicts;
              closeLoading();
              return;
            }
          } catch (error: any) {
            message(roleBindingBizErrorMessage(error, "预检失败"), {
              type: "error"
            });
            closeLoading();
            return;
          }
          try {
            await createRoleBinding(body);
            message("新建成功", { type: "success" });
            done();
            onSearch();
          } catch (error: any) {
            message(roleBindingBizErrorMessage(error, "新建失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  /** 编辑：仅状态/任期/备注可改。 */
  function openEditDialog(row: RoleBindingItem) {
    if (isActivityLabelPending(row)) return;
    ElMessageBox.prompt(
      `绑定：${bindingIdentity(row)}。修改备注（可空）。`,
      `编辑绑定 · ${row.role?.displayName ?? row.roleId}`,
      {
        confirmButtonText: "保存",
        cancelButtonText: "取消",
        inputValue: row.note ?? "",
        inputType: "textarea"
      }
    )
      .then(async ({ value }) => {
        try {
          await updateRoleBinding(row.id, { note: value || undefined });
          message("修改成功", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(roleBindingBizErrorMessage(error, "修改失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 暂停/恢复（status 在 ACTIVE/SUSPENDED 间切换）。 */
  function handleToggleSuspend(row: RoleBindingItem) {
    if (isActivityLabelPending(row)) return;
    const next: BindingStatus =
      row.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    const action = next === "SUSPENDED" ? "暂停" : "恢复";
    const effect =
      next === "SUSPENDED"
        ? "暂停期间，此绑定不再授予权限。"
        : "恢复后，仅在任期和范围有效时授予权限。";
    ElMessageBox.confirm(
      `${bindingIdentity(row)}。${effect}`,
      `${action}角色绑定`,
      {
        confirmButtonText: "确定",
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await updateRoleBinding(row.id, { status: next });
          message(`${action}成功`, { type: "success" });
          onSearch();
        } catch (error: any) {
          message(roleBindingBizErrorMessage(error, `${action}失败`), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 软删（status→ENDED，保历史）。 */
  function handleDelete(row: RoleBindingItem) {
    if (isActivityLabelPending(row)) return;
    ElMessageBox.confirm(
      `${bindingIdentity(row)}。收回后，此绑定不再授予权限，绑定记录标记为结束并保留历史。`,
      "收回角色绑定",
      {
        confirmButtonText: "确认收回",
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await deleteRoleBinding(row.id);
          message("删除成功", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(roleBindingBizErrorMessage(error, "删除失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  return {
    canRead,
    canCreate,
    canUpdate,
    canDelete,
    loading,
    loadFailed,
    principalTypeFilter,
    principalTypeOptions,
    scopeTypeFilter,
    scopeTypeOptions,
    statusFilter,
    statusOptions,
    includeExpired,
    keyword,
    principalLabel,
    principalLocked,
    clearPrincipalFilter,
    columns,
    dataList,
    pagination,
    bindingScopeLabel,
    isActivityLabelPending,
    statusMeta,
    effectiveMeta,
    canResume,
    onSearch,
    retryFailedLoad,
    onFilterChange,
    openCreateDialog,
    openEditDialog,
    handleToggleSuspend,
    handleDelete,
    handleSizeChange,
    handleCurrentChange
  };
}
