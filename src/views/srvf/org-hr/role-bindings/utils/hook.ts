import dayjs from "dayjs";
import { formatVisibleMember } from "@/srvf-kit/utils/member-label";
import { ref, watch } from "vue";
import { useRoute } from "vue-router";
import { ElMessageBox } from "element-plus";
import { useBindingScopeLabels } from "./scope-labels";
import { useBindingCreation } from "./create-binding";
import { principalSearch } from "./role-binding-view";
import { message } from "@/utils/message";
import {
  hasPerms,
  isCurrentSessionEpoch,
  recentSessionEpoch
} from "@/utils/auth";
import { useSrvfList } from "@/srvf-kit";
import {
  getRoleBindingsPage,
  updateRoleBinding,
  deleteRoleBinding,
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
  const initialSessionEpoch = recentSessionEpoch.value;
  const sessionChanged = ref(!isCurrentSessionEpoch(initialSessionEpoch));
  const isCurrentSession = () =>
    !sessionChanged.value && isCurrentSessionEpoch(initialSessionEpoch);
  const messageBoxClass = `srvf-role-binding-${Math.random().toString(36).slice(2)}`;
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
      principalLabel.value =
        typeof plabel === "string"
          ? plabel
          : ptype === "USER"
            ? "所选账号"
            : ptype === "MEMBER"
              ? "所选队员"
              : "所选主体";
      principalLocked.value = true;
      if (
        typeof ptype === "string" &&
        Object.hasOwn(PRINCIPAL_TYPE_LABEL, ptype)
      ) {
        principalTypeFilter.value = ptype as PrincipalType;
      }
    }
  }
  seedFromQuery();
  // keep-alive 缓存下再次带 query 进来不会重跑 setup → watch principalId 变化补搜
  watch(
    () => [route.query.principalId, route.query.principalType],
    () => {
      if (route.name !== "SrvfRoleBindings") return;
      principalLocked.value = false;
      principalIdFilter.value = "";
      principalTypeFilter.value = "";
      principalLabel.value = "";
      seedFromQuery();
      pagination.currentPage = 1;
      onSearch();
    }
  );
  const {
    clearLabels,
    loadLabels,
    bindingScopeLabel,
    isScopeActionBlocked,
    organizationActionNotice
  } = useBindingScopeLabels();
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
    fetch: async params => {
      const empty = () => ({
        code: 0,
        data: {
          items: [],
          total: 0,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 10
        }
      });
      if (!isCurrentSession()) return empty();
      try {
        const result = await getRoleBindingsPage(params);
        return isCurrentSession() ? result : empty();
      } catch (error) {
        if (!isCurrentSession()) return empty();
        throw error;
      }
    },
    clearRowsOnLoad: true,
    onLoaded: (items, isCurrent) => {
      const current = () => isCurrent() && isCurrentSession();
      if (!current()) return;
      loadLabels(items, current);
    },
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
      ...principalSearch(keyword.value)
    }),
    errorMessage: "加载角色绑定失败",
    canRead
  });

  // 切换账号后旧页面可能仍挂载；隐藏旧列表并作废待解析名称。
  watch(
    recentSessionEpoch,
    epoch => {
      if (epoch === initialSessionEpoch) return;
      sessionChanged.value = true;
      dataList.value = [];
      clearLabels();
      document
        .querySelectorAll<HTMLButtonElement>(
          `.${messageBoxClass} .el-message-box__headerbtn`
        )
        .forEach(button => button.click());
    },
    { flush: "sync" }
  );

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

  const { openCreateDialog } = useBindingCreation(isCurrentSession, onSearch);
  /** 编辑：仅状态/任期/备注可改。 */
  function openEditDialog(row: RoleBindingItem) {
    if (sessionChanged.value || isScopeActionBlocked(row)) return;
    ElMessageBox.prompt(
      `绑定：${bindingIdentity(row)}。修改备注（可空）。`,
      `编辑绑定 · ${row.role?.displayName ?? row.roleId}`,
      {
        confirmButtonText: "保存",
        cancelButtonText: "取消",
        inputValue: row.note ?? "",
        inputType: "textarea",
        customClass: messageBoxClass
      }
    )
      .then(async ({ value }) => {
        if (sessionChanged.value) return;
        try {
          await updateRoleBinding(row.id, { note: value || undefined });
          if (!isCurrentSession()) return;
          message("修改成功", { type: "success" });
          onSearch();
        } catch (error: unknown) {
          if (!isCurrentSession()) return;
          message(roleBindingBizErrorMessage(error, "修改失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 暂停/恢复（status 在 ACTIVE/SUSPENDED 间切换）。 */
  function handleToggleSuspend(row: RoleBindingItem) {
    if (sessionChanged.value || isScopeActionBlocked(row)) return;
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
        type: "warning",
        customClass: messageBoxClass
      }
    )
      .then(async () => {
        if (sessionChanged.value) return;
        try {
          await updateRoleBinding(row.id, { status: next });
          if (!isCurrentSession()) return;
          message(`${action}成功`, { type: "success" });
          onSearch();
        } catch (error: unknown) {
          if (!isCurrentSession()) return;
          message(roleBindingBizErrorMessage(error, `${action}失败`), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 软删（status→ENDED，保历史）。 */
  function handleDelete(row: RoleBindingItem) {
    if (sessionChanged.value || isScopeActionBlocked(row)) return;
    ElMessageBox.confirm(
      `${bindingIdentity(row)}。收回后，此绑定不再授予权限，绑定记录标记为结束并保留历史。`,
      "收回角色绑定",
      {
        confirmButtonText: "确认收回",
        cancelButtonText: "取消",
        type: "warning",
        customClass: messageBoxClass
      }
    )
      .then(async () => {
        if (sessionChanged.value) return;
        try {
          await deleteRoleBinding(row.id);
          if (!isCurrentSession()) return;
          message("删除成功", { type: "success" });
          onSearch();
        } catch (error: unknown) {
          if (!isCurrentSession()) return;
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
    isScopeActionBlocked,
    organizationActionNotice,
    sessionChanged,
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
