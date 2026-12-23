import dayjs from "dayjs";
import { h, ref, reactive, shallowRef } from "vue";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { useSrvfList } from "@/srvf-kit";
import { permissionModules, permissionResources } from "./filter-choices";
import { getPermissionCatalogLabels } from "./catalog";
import PermissionForm, { type PermissionFormModel } from "../form.vue";
import {
  getPermissions,
  updatePermission,
  deletePermission,
  permissionBizErrorMessage,
  type PermissionListItem,
  type PermissionListQuery
} from "@/api/srvf-permission";

export function usePermissions() {
  const formRef = ref();
  /** 读权限（后端真实 RBAC 码）；无权限不请求、不渲染表格 */
  const canRead = hasPerms("rbac.permission.read");
  const canUpdate = hasPerms("rbac.permission.update");
  const canDelete = hasPerms("rbac.permission.delete");
  const hasAnyAction = canUpdate || canDelete;

  const catalogLabels =
    shallowRef<Awaited<ReturnType<typeof getPermissionCatalogLabels>>>();
  const catalogLoading = ref(false);
  const catalogFailed = ref(false);

  async function loadCatalog() {
    if (!canRead || catalogLoading.value) return;

    catalogLoading.value = true;
    catalogFailed.value = false;
    try {
      catalogLabels.value = await getPermissionCatalogLabels();
    } catch {
      catalogFailed.value = true;
    } finally {
      catalogLoading.value = false;
    }
  }

  const filterForm = reactive<{ module: string; resourceType: string }>({
    module: "",
    resourceType: ""
  });

  const {
    dataList,
    loading,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<PermissionListItem, PermissionListQuery>({
    fetch: getPermissions,
    buildParams: () => ({
      ...(filterForm.module
        ? { module: permissionModules.codeFor(filterForm.module) }
        : {}),
      ...(filterForm.resourceType
        ? { resourceType: permissionResources.codeFor(filterForm.resourceType) }
        : {})
    }),
    errorMessage: "加载权限列表失败",
    canRead
  });

  const columns: TableColumnList = [
    {
      label: "权限名称和说明",
      prop: "code",
      minWidth: 232,
      align: "left",
      slot: "permission"
    },
    {
      label: "创建时间",
      align: "left",
      prop: "createdAt",
      minWidth: 170,
      formatter: ({ createdAt }) =>
        dayjs(createdAt).format("YYYY-MM-DD HH:mm:ss")
    },
    ...(hasAnyAction
      ? [
          {
            label: "操作",
            width: 144,
            slot: "operation"
          }
        ]
      : [])
  ];

  function handleFilterReset() {
    filterForm.module = "";
    filterForm.resourceType = "";
    onSearch();
  }

  /** 应用新筛选条件时回到第 1 页——否则停留在旧页码，筛选后结果页数变少时表格会误显示"暂无数据"。 */
  function handleFilterSearch() {
    onFilterChange();
  }

  function openDialog(row: PermissionListItem) {
    if (!canUpdate || row.isSeedPermission !== false) return;
    const isEdit = true;
    addDialog({
      title: "编辑权限",
      width: "600px",
      draggable: true,
      fullscreen: deviceDetection(),
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        isEdit,
        formInline: {
          code: row?.code ?? "",
          module: row?.module ?? "",
          action: row?.action ?? "",
          resourceType: row?.resourceType ?? "",
          description: row?.description ?? ""
        } as PermissionFormModel
      },
      contentRenderer: () => h(PermissionForm, { ref: formRef, isEdit }),
      beforeSure: (done, { options, closeLoading }) => {
        const cur = options.props.formInline as PermissionFormModel;
        formRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            await updatePermission(row.id, { description: cur.description });
            message("修改成功", { type: "success" });
            done();
            onSearch();
          } catch (error: any) {
            message(permissionBizErrorMessage(error, "保存失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  /** 物理删除权限（不可逆；RolePermission 外键级联清理，见 srvf-permission.ts deletePermission 注释） */
  function handleDelete(row: PermissionListItem) {
    if (!canDelete || row.isSeedPermission !== false) return;
    ElMessageBox.confirm(
      `确定删除「${catalogLabels.value?.get(row.code)?.displayName ?? "所选权限"}」吗？删除后无法恢复，相关角色会立即失去这项权限。`,
      "删除权限",
      {
        confirmButtonText: "确定删除",
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await deletePermission(row.id);
          message("删除成功", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(permissionBizErrorMessage(error, "删除失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  return {
    canRead,
    canUpdate,
    canDelete,
    loading,
    columns,
    dataList,
    pagination,
    filterForm,
    catalogLabels,
    catalogLoading,
    catalogFailed,
    loadCatalog,
    onSearch,
    handleFilterReset,
    handleFilterSearch,
    handleSizeChange,
    handleCurrentChange,
    openDialog,
    handleDelete
  };
}
