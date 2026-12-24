import { bizErrorMessage } from "@/api/srvf-error";
import dayjs from "dayjs";
import { h, ref, reactive } from "vue";
import { useRouter } from "vue-router";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { canViewAccess } from "../../../components/access";
import { useSrvfList } from "@/srvf-kit";
import { formatVisibleMember } from "@/srvf-kit/utils/member-label";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import RoleForm, { type RoleFormModel } from "../role-form.vue";
import UserForm, { type UserFormModel } from "../user-form.vue";
import {
  getUserAccounts,
  createUser,
  updateUser,
  resetUserPassword,
  updateUserStatus,
  updateUserRole,
  clearUserPhone,
  clearUserWechat,
  deleteUserAccount,
  type UserAccountItem,
  type UserAccountListQuery,
  type AccountRole,
  type AccountStatus
} from "@/api/srvf-user";

/**
 * 账号身份 code → 中文展示 + tag 颜色。
 * `role` 是 docs-json 固定枚举（SUPER_ADMIN / ADMIN / USER，描述无「字典」）→ 最小展示映射，
 * 非字典、非前端臆造（值取自契约 enum）；颜色为纯展示选择。未知 code 退化为原文 + info 灰。
 */
const ROLE_META: Record<
  string,
  { text: string; type: "primary" | "success" | "info" | "warning" | "danger" }
> = {
  SUPER_ADMIN: { text: "超级管理员", type: "danger" },
  ADMIN: { text: "管理员", type: "warning" },
  USER: { text: "普通用户", type: "info" }
};

export function useUserAccounts() {
  const router = useRouter();
  const formRef = ref();

  /** 列表筛选（均为契约既有参数：q 模糊 username+nickname+email+phone；role/status 精确枚举） */
  const searchForm = reactive({
    q: "",
    role: "" as "" | AccountRole,
    status: "" as "" | AccountStatus
  });
  /** 读权限（后端真实 RBAC 码）；无权限不请求、不渲染表格 */
  const canRead = hasPerms("user.read.account");
  const canReadMember = hasPerms("member.read.record");
  const canCreate = hasPerms("user.create.account");
  const canUpdateAccount = hasPerms("user.update.account");
  const canResetPassword = hasPerms("user.reset.password");
  /** 生命周期写权限（行内按钮级显隐；role 仅 SUPER_ADMIN 短路可用） */
  const canUpdateStatus = hasPerms("user.update.status");
  const canUpdateRole = hasPerms("user.update.role");
  const canClearPhone = hasPerms("user.phone.clear");
  const canClearWechat = hasPerms("user.wechat.clear");
  const canDelete = hasPerms("user.delete.account");
  const showAccess = canViewAccess();
  const hasAnyAction =
    canUpdateAccount ||
    canResetPassword ||
    canUpdateStatus ||
    canUpdateRole ||
    canClearPhone ||
    canClearWechat ||
    canDelete ||
    showAccess;

  const {
    dataList,
    loading,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<UserAccountItem, UserAccountListQuery>({
    fetch: getUserAccounts,
    buildParams: () => ({
      ...(searchForm.q.trim() ? { q: searchForm.q.trim() } : {}),
      ...(searchForm.role ? { role: searchForm.role } : {}),
      ...(searchForm.status ? { status: searchForm.status } : {})
    }),
    errorMessage: "加载用户列表失败",
    canRead
  });

  const columns: TableColumnList = [
    { label: "用户名", prop: "username", minWidth: 140, align: "left" },
    {
      label: "昵称",
      prop: "nickname",
      minWidth: 120,
      align: "left",
      formatter: ({ nickname }) => nickname ?? "—"
    },
    { label: "账号身份", prop: "role", minWidth: 120, slot: "role" },
    { label: "状态", prop: "status", minWidth: 100, slot: "status" },
    {
      label: "关联队员",
      prop: "member",
      minWidth: 180,
      align: "left",
      slot: "member"
    },
    {
      label: "最近登录",
      prop: "lastLoginAt",
      minWidth: 170,
      align: "left",
      formatter: ({ lastLoginAt }) =>
        lastLoginAt ? dayjs(lastLoginAt).format("YYYY-MM-DD HH:mm:ss") : "—"
    },
    {
      label: "创建时间",
      prop: "createdAt",
      minWidth: 170,
      align: "left",
      formatter: ({ createdAt }) =>
        dayjs(createdAt).format("YYYY-MM-DD HH:mm:ss")
    },
    ...(hasAnyAction
      ? [
          {
            label: "操作",
            fixed: "right" as const,
            width: showAccess ? 228 : 132,
            slot: "operation"
          }
        ]
      : [])
  ];

  /** 账号身份 code → 展示元数据（中文 + 颜色；未知 → 原 code + info 灰） */
  function roleMeta(code: string) {
    return ROLE_META[code] ?? { text: code, type: "info" as const };
  }

  /** 新建 / 编辑用户（create:username/password/email/nickname/role；edit:仅 email/nickname） */
  function openDialog(title: "新建" | "编辑", row?: UserAccountItem) {
    const isEdit = title === "编辑";
    addDialog({
      title: `${title}用户`,
      width: "600px",
      draggable: true,
      fullscreen: deviceDetection(),
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: {
          isEdit,
          username: row?.username ?? "",
          password: "",
          email: row?.email ?? "",
          nickname: row?.nickname ?? "",
          role: row?.role ?? "USER"
        } as UserFormModel
      },
      contentRenderer: () => h(UserForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const cur = options.props.formInline as UserFormModel;
        formRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            if (isEdit && row) {
              await updateUser(row.id, {
                email: cur.email,
                nickname: cur.nickname
              });
              message("修改成功", { type: "success" });
            } else {
              await createUser({
                username: cur.username,
                password: cur.password,
                ...(cur.email ? { email: cur.email } : {}),
                ...(cur.nickname ? { nickname: cur.nickname } : {}),
                role: cur.role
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

  /** 重置密码（PUT；prompt 输入新密码,长度等规则由后端裁决） */
  function handleResetPassword(row: UserAccountItem) {
    ElMessageBox.prompt(`为用户「${row.username}」设置新密码：`, "重置密码", {
      confirmButtonText: "确定",
      cancelButtonText: "取消",
      inputType: "password",
      inputValidator: (val: string) => {
        if (!val || !val.trim()) return "请输入新密码";
        return true;
      }
    })
      .then(async ({ value }) => {
        try {
          await resetUserPassword(row.id, value);
          message("密码已重置", { type: "success" });
        } catch (error: any) {
          message(bizErrorMessage(error, "重置失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 启用 / 禁用（status ACTIVE↔DISABLED；后端拒绝弹其 message） */
  function handleToggleStatus(row: UserAccountItem) {
    const next = row.status === "ACTIVE" ? "DISABLED" : "ACTIVE";
    const action = next === "ACTIVE" ? "启用" : "停用";
    const effect = next === "ACTIVE" ? "可以重新登录" : "将无法登录";
    ElMessageBox.confirm(
      `${action}后，账号「${row.username}」${effect}。`,
      `${action}账号`,
      {
        confirmButtonText: `确认${action}`,
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await updateUserStatus(row.id, { status: next });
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

  /** 改角色（弹单选；仅 SUPER_ADMIN 可用,他者后端拒绝弹 message） */
  function openRoleDialog(row: UserAccountItem) {
    addDialog({
      title: `修改「${row.username}」的账号身份`,
      width: "600px",
      draggable: true,
      fullscreen: deviceDetection(),
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: { formInline: { role: row.role } as RoleFormModel },
      contentRenderer: () => h(RoleForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const curData = options.props.formInline as RoleFormModel;
        (async () => {
          try {
            await updateUserRole(row.id, { role: curData.role });
            message("账号身份已更新", { type: "success" });
            done();
            onSearch();
          } catch (error: any) {
            message(bizErrorMessage(error, "账号身份更新失败"), {
              type: "error"
            });
            closeLoading();
          }
        })();
      }
    });
  }

  /** 清手机（幂等）；后端拒绝弹其 message */
  function handleClearPhone(row: UserAccountItem) {
    ElMessageBox.confirm(
      `确定清除用户「${row.username}」绑定的手机号吗？清除后，已有登录和相关验证码将失效，需用其他方式登录。仅需更换队员登录号，请取消并联系超级管理员在队员详情办理「更换登录手机号」。`,
      "清除手机号",
      {
        confirmButtonText: "确认清除",
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await clearUserPhone(row.id);
          message("已清除", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, "清除失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 清微信（幂等） */
  function handleClearWechat(row: UserAccountItem) {
    ElMessageBox.confirm(
      `确定清除用户「${row.username}」绑定的微信吗？`,
      "清除微信",
      { confirmButtonText: "确定", cancelButtonText: "取消", type: "warning" }
    )
      .then(async () => {
        try {
          await clearUserWechat(row.id);
          message("已清除", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, "清除失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 软删用户（同时禁用） */
  function handleDelete(row: UserAccountItem) {
    ElMessageBox.confirm(
      `确定删除用户「${row.username}」吗？删除后该账号将无法再登录。`,
      "删除用户",
      {
        confirmButtonText: "确定删除",
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await deleteUserAccount(row.id);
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

  function linkedMemberLabel(row: UserAccountItem) {
    if (row.member) {
      return formatVisibleMember({
        nickname: row.member.displayName,
        memberNo: row.member.memberNo
      });
    }
    return row.memberId ? "已关联队员" : "未关联队员";
  }

  function goMemberProfile(row: UserAccountItem) {
    if (!canReadMember || !row.memberId) return;
    const path = `/srvf/members-domain/members/${row.memberId}`;
    useMultiTagsStoreHook().handleTags("push", {
      path,
      name: "SrvfMemberCockpit",
      params: { id: row.memberId },
      meta: { title: linkedMemberLabel(row) }
    });
    router.push(path);
  }

  return {
    canRead,
    canReadMember,
    canCreate,
    canUpdateAccount,
    canResetPassword,
    canUpdateStatus,
    canUpdateRole,
    canClearPhone,
    canClearWechat,
    canDelete,
    showAccess,
    loading,
    columns,
    dataList,
    pagination,
    searchForm,
    roleMeta,
    onSearch,
    onFilterChange,
    linkedMemberLabel,
    goMemberProfile,
    openDialog,
    handleResetPassword,
    handleToggleStatus,
    openRoleDialog,
    handleClearPhone,
    handleClearWechat,
    handleDelete,
    handleSizeChange,
    handleCurrentChange
  };
}
