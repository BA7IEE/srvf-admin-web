import { bizErrorMessage } from "@/api/srvf-error";
import dayjs from "dayjs";
import { computed, h, ref } from "vue";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { getMyPermissions } from "@/api/user";
import { initRouter } from "@/router/utils";
import { useUserStoreHook } from "@/store/modules/user";
import { globalAllowed } from "@/views/srvf/menu-access";
import { addDialog } from "@/components/ReDialog";
import { addDrawer } from "@/components/ReDrawer";
import { useSrvfList } from "@/srvf-kit";
import RoleForm, { type RoleFormModel } from "../form.vue";
import PermissionsDrawer from "../permissions-drawer.vue";
import {
  getRoles,
  createRole,
  updateRole,
  deleteRole,
  roleBizErrorMessage,
  type RoleItem,
  type RoleListQuery
} from "@/api/srvf-role";

export function useRoles() {
  const formRef = ref();
  const canRead = computed(() => globalAllowed("rbac.role.read"));
  const canCreate = computed(() => globalAllowed("rbac.role.create"));
  const canUpdate = computed(() => globalAllowed("rbac.role.update"));
  const canDelete = computed(() => globalAllowed("rbac.role.delete"));
  const refreshingPermissions = ref(false);

  const {
    dataList,
    loading,
    pagination,
    onSearch,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<RoleItem, RoleListQuery>({
    fetch: getRoles,
    buildParams: () => ({}),
    errorMessage: "加载角色列表失败",
    get canRead() {
      return canRead.value;
    }
  });

  const columns: TableColumnList = [
    { label: "角色名称", prop: "displayName", minWidth: 170, align: "left" },
    {
      label: "用途",
      prop: "description",
      minWidth: 260,
      align: "left",
      slot: "purpose"
    },
    {
      label: "创建时间",
      prop: "createdAt",
      minWidth: 170,
      align: "left",
      formatter: ({ createdAt }) =>
        dayjs(createdAt).format("YYYY-MM-DD HH:mm:ss")
    },
    { label: "操作", fixed: "right", width: 152, slot: "operation" }
  ];

  async function refreshCurrentPermissions() {
    if (refreshingPermissions.value) return;
    const user = useUserStoreHook();
    const previousPermissions = user.permissions;
    refreshingPermissions.value = true;
    try {
      const result = await getMyPermissions();
      // 登出或切换会话后，不把旧请求的结果写进新会话。
      if (user.permissions !== previousPermissions) return;
      if (result.code !== 0 || !Array.isArray(result.data?.permissions)) {
        message("读取当前账号的权限失败", { type: "error" });
        return;
      }
      user.SET_PERMS(result.data.permissions);
      await initRouter();
      message("已重新读取当前账号的权限", { type: "success" });
    } catch (error) {
      message(bizErrorMessage(error, "刷新当前账号的权限失败"), {
        type: "error"
      });
    } finally {
      refreshingPermissions.value = false;
    }
  }

  /** 新建 / 编辑角色（create：code+displayName+description；edit：code 只读） */
  function openDialog(title: "新建" | "编辑", row?: RoleItem) {
    const isEdit = title === "编辑";
    addDialog({
      title: `${title}角色`,
      width: "600px",
      draggable: true,
      fullscreen: deviceDetection(),
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        isEdit,
        formInline: {
          code: row?.code ?? "",
          displayName: row?.displayName ?? "",
          description: row?.description ?? ""
        } as RoleFormModel
      },
      contentRenderer: () => h(RoleForm, { ref: formRef, isEdit }),
      beforeSure: (done, { options, closeLoading }) => {
        const cur = options.props.formInline as RoleFormModel;
        formRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            if (isEdit && row) {
              await updateRole(row.id, {
                displayName: cur.displayName,
                description: cur.description
              });
              message("修改成功", { type: "success" });
            } else {
              await createRole({
                code: cur.code,
                displayName: cur.displayName,
                ...(cur.description ? { description: cur.description } : {})
              });
              message("新建成功", { type: "success" });
            }
            done();
            onSearch();
          } catch (error: any) {
            message(roleBizErrorMessage(error, "保存失败"), { type: "error" });
            closeLoading();
          }
        });
      }
    });
  }

  /** 软删角色（role_permissions / user_roles 不联动清理，见 srvf-role.ts deleteRole 注释） */
  function handleDelete(row: RoleItem) {
    ElMessageBox.confirm(
      `确定删除角色「${row.displayName}」吗？删除后获授这个角色的账号会立即失去相应权限。`,
      "删除角色",
      {
        confirmButtonText: "确定删除",
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await deleteRole(row.id);
          message("删除成功", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(roleBizErrorMessage(error, "删除失败"), { type: "error" });
        }
      })
      .catch(() => {});
  }

  function openPermissionsDrawer(row: RoleItem) {
    if (!canRead.value) return;
    const drawer = ref<InstanceType<typeof PermissionsDrawer>>();
    addDrawer({
      title: `角色权限 · ${row.displayName}`,
      size: "min(92vw, 860px)",
      sureBtnLoading: true,
      beforeClose: done => {
        if (!drawer.value?.saving) done();
      },
      beforeCancel: done => {
        if (!drawer.value?.saving) done();
      },
      contentRenderer: () => h(PermissionsDrawer, { ref: drawer, role: row }),
      beforeSure: async (done, { closeLoading }) => {
        if (drawer.value?.saving) return;
        try {
          const saved = await drawer.value?.save();
          if (saved === undefined) return;
          done();
          if (saved) onSearch();
        } finally {
          closeLoading();
        }
      }
    });
  }

  return {
    canRead,
    refreshingPermissions,
    canCreate,
    canUpdate,
    canDelete,
    loading,
    columns,
    dataList,
    pagination,
    onSearch,
    refreshCurrentPermissions,
    handleSizeChange,
    handleCurrentChange,
    openDialog,
    handleDelete,
    openPermissionsDrawer
  };
}
