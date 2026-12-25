import { bizErrorMessage } from "@/api/srvf-error";
import { h, ref } from "vue";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import {
  hasPerms,
  recentSessionEpoch,
  isCurrentSessionEpoch
} from "@/utils/auth";
import { getOrgTree } from "@/api/srvf-organization";
import {
  positionScopeOptions,
  positionScopePatch,
  type ScopeOption
} from "../scope";
import { addDialog } from "@/components/ReDialog";
import { useSrvfList } from "@/srvf-kit";
import PositionForm, { type PositionFormModel } from "../form.vue";
import {
  getPositions,
  createPosition,
  updatePosition,
  deletePosition,
  POSITION_CATEGORY_LABEL,
  type PositionItem,
  type PositionCategory,
  type PositionListQuery,
  type PolicyStatus
} from "@/api/srvf-position";

/**
 * 职务定义（全局复用配置,自 7.11.0 fork 移植并按三件套范式重排）。
 * code 创建后不可改（PATCH 白名单不含）;被职务规则引用时删除由后端拒绝(32003)。
 */
export function usePositions() {
  const canRead = hasPerms("position.read.definition");
  const canCreate = hasPerms("position.create.definition");
  const canUpdate = hasPerms("position.update.definition");
  const canDelete = hasPerms("position.delete.definition");

  const categoryFilter = ref<"" | PositionCategory>("");
  const statusFilter = ref<"" | PolicyStatus>("");
  const formRef = ref();
  const scopes = ref<ScopeOption[]>([]);
  const scopeState = ref<"missing" | "loading" | "failed" | "ready">("missing");
  let generation = 0;
  async function loadScopes() {
    const request = ++generation;
    const epoch = recentSessionEpoch.value;
    scopes.value = [];
    scopeState.value = "missing";
    if (!hasPerms("org.read.node")) return;
    scopeState.value = "loading";
    try {
      const result = await getOrgTree();
      if (generation !== request || !isCurrentSessionEpoch(epoch)) return;
      if (result.code !== 0 || !Array.isArray(result.data))
        throw Error("未能核对组织范围");
      scopes.value = positionScopeOptions(result.data);
      scopeState.value = "ready";
    } catch {
      if (generation === request && isCurrentSessionEpoch(epoch))
        scopeState.value = "failed";
    }
  }
  function scopeLabel(scope: string | null | undefined) {
    if (scope === null) return "按组织类型规则";
    if (!scope) return "范围待核对";
    return (
      scopes.value.find(item => item.id === scope)?.label ??
      (scopeState.value === "missing" ? "已指定组织" : "指定组织待核对")
    );
  }

  const {
    dataList,
    loading,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<PositionItem, PositionListQuery>({
    fetch: getPositions,
    beforeFetch: loadScopes,
    buildParams: () => ({
      ...(categoryFilter.value ? { categoryCode: categoryFilter.value } : {}),
      ...(statusFilter.value ? { status: statusFilter.value } : {})
    }),
    errorMessage: "加载职务定义失败",
    canRead
  });

  const categoryOptions = [
    { value: "", label: "全部类别" },
    ...Object.keys(POSITION_CATEGORY_LABEL).map(code => ({
      value: code,
      label: POSITION_CATEGORY_LABEL[code]
    }))
  ];
  const statusOptions = [
    { value: "", label: "全部状态" },
    { value: "ACTIVE", label: "启用" },
    { value: "INACTIVE", label: "停用" }
  ];

  const columns: TableColumnList = [
    { label: "名称", align: "left", prop: "name", minWidth: 120 },
    {
      label: "类别",
      align: "left",
      prop: "categoryCode",
      minWidth: 90,
      formatter: ({ categoryCode }) =>
        POSITION_CATEGORY_LABEL[categoryCode] ?? "待核对"
    },
    {
      label: "适用组织",
      prop: "applicableOrganizationId",
      minWidth: 260,
      formatter: ({ applicableOrganizationId }) =>
        scopeLabel(applicableOrganizationId)
    },
    { label: "职级排序", align: "right", prop: "rank", minWidth: 90 },
    {
      label: "领导职务",
      prop: "isLeadership",
      minWidth: 90,
      slot: "isLeadership"
    },
    {
      label: "多人在任",
      prop: "allowMultiple",
      minWidth: 90,
      slot: "allowMultiple"
    },
    {
      label: "允许兼任",
      prop: "allowConcurrent",
      minWidth: 90,
      slot: "allowConcurrent"
    },
    { label: "排序", align: "right", prop: "sortOrder", minWidth: 70 },
    { label: "状态", prop: "status", minWidth: 90, slot: "status" },
    {
      label: "备注",
      align: "left",
      prop: "description",
      minWidth: 160,
      formatter: ({ description }) => description ?? "—"
    },
    { label: "排查信息", align: "left", slot: "technical", minWidth: 190 },
    { label: "操作", fixed: "right" as const, width: 220, slot: "operation" }
  ];

  function openDialog(title: "新建" | "编辑", row?: PositionItem) {
    const isEdit = title === "编辑";
    const epoch = recentSessionEpoch.value;
    const scopeEditable =
      scopeState.value === "ready" &&
      (!row || row.applicableOrganizationId !== undefined);
    const initial: PositionFormModel = {
      code: row?.code ?? "",
      applicableOrganizationId: row?.applicableOrganizationId ?? "",
      name: row?.name ?? "",
      categoryCode: row?.categoryCode ?? "STAFF",
      rank: row?.rank ?? 0,
      isLeadership: row?.isLeadership ?? false,
      allowMultiple: row?.allowMultiple ?? true,
      allowConcurrent: row?.allowConcurrent ?? false,
      sortOrder: row?.sortOrder ?? 0,
      status: row?.status ?? "ACTIVE",
      description: row?.description ?? ""
    };
    addDialog({
      title: `${title}职务`,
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
        isEdit,
        scopeEditable,
        scopeOptions: scopes.value,
        scopeLabel: scopeLabel(row ? row.applicableOrganizationId : null),
        scopeFailed: scopeState.value === "failed"
      },
      contentRenderer: () => h(PositionForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const curData = options.props.formInline as PositionFormModel;
        formRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          if (!isCurrentSessionEpoch(epoch)) {
            message("登录已变化，请重新打开职务", { type: "warning" });
            closeLoading();
            return;
          }
          try {
            if (isEdit && row) {
              // code 创建后不可改（PATCH 白名单不含）
              await updatePosition(row.id, {
                ...(scopeEditable
                  ? positionScopePatch(
                      row.applicableOrganizationId,
                      curData.applicableOrganizationId
                    )
                  : {}),
                name: curData.name,
                categoryCode: curData.categoryCode,
                rank: curData.rank,
                isLeadership: curData.isLeadership,
                allowMultiple: curData.allowMultiple,
                allowConcurrent: curData.allowConcurrent,
                sortOrder: curData.sortOrder,
                status: curData.status,
                description:
                  curData.description === "" ? null : curData.description
              });
              message("修改成功", { type: "success" });
            } else {
              await createPosition({
                ...(scopeEditable && curData.applicableOrganizationId
                  ? {
                      applicableOrganizationId: curData.applicableOrganizationId
                    }
                  : {}),
                code: curData.code,
                name: curData.name,
                categoryCode: curData.categoryCode,
                rank: curData.rank,
                isLeadership: curData.isLeadership,
                allowMultiple: curData.allowMultiple,
                allowConcurrent: curData.allowConcurrent,
                sortOrder: curData.sortOrder,
                status: curData.status,
                ...(curData.description
                  ? { description: curData.description }
                  : {})
              });
              message("新建成功", { type: "success" });
            }
            done();
            onSearch();
          } catch (error: any) {
            message(bizErrorMessage(error, "保存失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  /** 启停（无专用 status 端点,走 PATCH 白名单字段 status） */
  function handleToggleStatus(row: PositionItem) {
    const next: PolicyStatus = row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const action = next === "ACTIVE" ? "启用" : "停用";
    ElMessageBox.confirm(`确定${action}职务「${row.name}」吗？`, "系统提示", {
      confirmButtonText: "确定",
      cancelButtonText: "取消",
      type: "warning"
    })
      .then(async () => {
        try {
          await updatePosition(row.id, { status: next });
          message(`${action}成功`, { type: "success" });
          onSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, `${action}失败`), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 软删（被职务规则引用时后端拒绝 → 弹其 message） */
  function handleDelete(row: PositionItem) {
    ElMessageBox.confirm(
      `确定删除职务「${row.name}」吗？如果任职规则还在使用这个职务，将无法删除。`,
      "删除职务",
      {
        confirmButtonText: "确定删除",
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await deletePosition(row.id);
          message("删除成功", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, "删除失败"), {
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
    categoryFilter,
    categoryOptions,
    statusFilter,
    statusOptions,
    columns,
    dataList,
    pagination,
    onSearch,
    onFilterChange,
    openDialog,
    handleToggleStatus,
    handleDelete,
    handleSizeChange,
    handleCurrentChange
  };
}
