import { formatVisibleMember } from "@/srvf-kit/utils/member-label";
import { bizErrorMessage } from "@/api/srvf-error";
import { h, ref, reactive } from "vue";
import { useRouter } from "vue-router";
import dayjs from "dayjs";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import { useUserStoreHook } from "@/store/modules/user";
import { useSrvfList } from "@/srvf-kit";
import MemberForm, {
  type MemberFormModel,
  type MemberGradeOption
} from "../form.vue";
import BulkGrantForm, { type BulkGrantFormModel } from "../bulk-grant-form.vue";
import {
  getMembers,
  createMember,
  updateMember,
  deleteMember,
  updateMemberStatus,
  bulkGrantMemberAccounts,
  type MemberItem,
  type MemberListQuery,
  type MemberStatus
} from "@/api/srvf-member";
import { getDictTypes, getDictItems } from "@/api/srvf-dict";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";

function emptyFilters() {
  return {
    q: "",
    gradeCode: "",
    status: "" as "" | MemberStatus,
    hasAccount: "" as "" | "true" | "false"
  };
}

type MemberListState = {
  username: string;
  filters: ReturnType<typeof emptyFilters>;
  page?: number;
  pageSize?: number;
};

export function useMembers() {
  const router = useRouter();
  /** 共享字典标签解析器：等级 code → 中文（member_grade 字典） */
  const dict = useSrvfDictStoreHook();
  dict.ensureTypes(["member_grade"]);

  const formRef = ref();
  const bulkFormRef = ref();
  /** 等级下拉选项（来自 type=member_grade 字典；空数组 = 退化为文本输入） */
  const gradeOptions = ref<MemberGradeOption[]>([]);
  let gradeResolved = false;
  let gradeOptionsRequest: Promise<void> | undefined;
  let preparingDialog = false;

  /** 读权限（后端真实 RBAC 码）；无权限不请求、不渲染表格 */
  const canRead = hasPerms("member.read.record");
  /** 写权限（按钮级显隐；SUPER_ADMIN 拥有全部码故全部可见） */
  const canCreate = hasPerms("member.create.record");
  const canUpdate = hasPerms("member.update.record");
  const canDelete = hasPerms("member.delete.record");
  const canUpdateStatus = hasPerms("member.update.status");
  /** 批量开号码（复用单条开号码，绑 ops-admin） */
  const canBulkGrant = hasPerms("member.grant.account");

  /** 勾选行（供批量开号用；选择列仅在有批量开号权限时渲染） */
  const selectedRows = ref<MemberItem[]>([]);
  function handleSelectionChange(rows: MemberItem[]) {
    selectedRows.value = rows;
  }

  /** 列表筛选（均为契约既有参数：q 模糊命中姓名、昵称或编号；gradeCode / status 精确；hasAccount 布尔） */
  const user = useUserStoreHook();
  const stored = window.history.state?.srvfMemberList as
    | MemberListState
    | undefined;
  const saved =
    canRead && user.username === stored?.username ? stored : undefined;
  const searchForm = reactive({ ...(saved?.filters ?? emptyFilters()) });
  const appliedFilters = { ...searchForm };

  const columns: TableColumnList = [
    // 勾选列仅供「批量开通账号」用；无该权限时不渲染，避免摆一列没有对应动作的空勾选框
    ...(canBulkGrant
      ? [{ type: "selection" as const, width: 50, align: "center" as const }]
      : []),
    {
      label: "队员",
      prop: "realName",
      minWidth: 150,
      align: "left",
      slot: "name"
    },
    {
      label: "队员编号",
      prop: "memberNo",
      minWidth: 120,
      align: "left",
      formatter: ({ memberNo }) => memberNo?.trim() || "—"
    },
    {
      label: "等级",
      prop: "gradeCode",
      minWidth: 110,
      align: "left",
      formatter: ({ gradeCode }) => dict.label("member_grade", gradeCode)
    },
    {
      label: "状态",
      prop: "status",
      minWidth: 100,
      align: "left",
      slot: "status"
    },
    {
      label: "账号",
      prop: "hasAccount",
      minWidth: 110,
      align: "left",
      slot: "account"
    },
    {
      label: "创建时间",
      prop: "createdAt",
      minWidth: 170,
      align: "left",
      formatter: ({ createdAt }) =>
        dayjs(createdAt).format("YYYY-MM-DD HH:mm:ss")
    },
    ...(canUpdate || canUpdateStatus || canDelete
      ? [
          {
            label: "操作",
            fixed: "right" as const,
            align: "right" as const,
            width: 94,
            slot: "operation"
          }
        ]
      : [])
  ];

  const {
    dataList,
    loading,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<MemberItem, MemberListQuery>({
    fetch: getMembers,
    buildParams: () => ({
      ...(appliedFilters.q ? { q: appliedFilters.q } : {}),
      ...(appliedFilters.gradeCode
        ? { gradeCode: appliedFilters.gradeCode }
        : {}),
      ...(appliedFilters.status ? { status: appliedFilters.status } : {}),
      ...(appliedFilters.hasAccount
        ? { hasAccount: appliedFilters.hasAccount === "true" }
        : {})
    }),
    errorMessage: "加载队员列表失败",
    canRead
  });

  if (saved) {
    pagination.currentPage = saved.page ?? 1;
    pagination.pageSize = saved.pageSize ?? 10;
  }

  function applyFilters() {
    searchForm.q = searchForm.q.trim();
    Object.assign(appliedFilters, searchForm);
    onFilterChange();
  }

  function resetFilters() {
    Object.assign(searchForm, emptyFilters());
    applyFilters();
  }

  /**
   * 懒加载 member_grade 字典做等级下拉。
   * 无 dict 读权限 / 查不到 type / 后端不可达 → 静默保持空 → 表单退化为文本输入。
   */
  function ensureGradeOptions() {
    if (gradeResolved) return Promise.resolve();
    gradeOptionsRequest ??= loadGradeOptions().finally(() => {
      gradeOptionsRequest = undefined;
    });
    return gradeOptionsRequest;
  }

  async function loadGradeOptions() {
    try {
      const { code, data } = await getDictTypes({
        status: "ACTIVE",
        pageSize: 100
      });
      if (code !== 0) return;
      const gradeType = data.items.find(t => t.code === "member_grade");
      if (!gradeType) {
        gradeResolved = true;
        return;
      }
      const res = await getDictItems({
        typeId: gradeType.id,
        status: "ACTIVE",
        pageSize: 100
      });
      if (res.code === 0) {
        gradeOptions.value = res.data.items.map(i => ({
          label: i.label,
          value: i.code
        }));
        gradeResolved = true;
      }
    } catch {
      // 保留已有选项；临时失败时，下次打开可重试。
    }
  }

  /** 新建 / 编辑弹窗（编辑时 memberNo 置灰只读，仅提交后端白名单 displayName / gradeCode） */
  async function openDialog(title: "新建" | "编辑", row?: MemberItem) {
    if (preparingDialog) return;
    preparingDialog = true;
    const isEdit = title === "编辑";
    try {
      await Promise.all([
        ensureGradeOptions(),
        isEdit ? undefined : dict.ensureType("join_source")
      ]);
    } finally {
      preparingDialog = false;
    }
    addDialog({
      title: `${title}队员`,
      width: "42%",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: {
          isEdit,
          memberNo: row?.memberNo ?? "",
          displayName: row?.realName ?? "",
          realName: "",
          nickname: "",
          memberSinceDate: "",
          memberOriginCode: "",
          gradeCode: row?.gradeCode ?? ""
        } as MemberFormModel,
        gradeOptions: gradeOptions.value
      },
      contentRenderer: () => h(MemberForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const formComp = formRef.value;
        const curData = options.props.formInline as MemberFormModel;
        formComp.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            if (isEdit && row) {
              // 后端 PATCH 白名单：仅 displayName / gradeCode（memberNo / status 禁改）
              await updateMember(row.id, {
                displayName: curData.displayName,
                ...(curData.gradeCode ? { gradeCode: curData.gradeCode } : {})
              });
              message("修改成功", { type: "success" });
            } else {
              const nickname = curData.nickname.trim();
              await createMember({
                memberNo: curData.memberNo,
                realName: curData.realName,
                ...(nickname ? { nickname } : {}),
                memberSinceDate: curData.memberSinceDate,
                memberOriginCode: curData.memberOriginCode,
                ...(curData.gradeCode ? { gradeCode: curData.gradeCode } : {})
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

  /** 启用 / 停用（专用 status 端点 + member.update.status；ACTIVE↔INACTIVE） */
  function handleToggleStatus(row: MemberItem) {
    const next = row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    const action = next === "ACTIVE" ? "恢复在队" : "办理离队";
    const effect =
      next === "ACTIVE"
        ? "原组织归属、任职、授权和账号状态需要另行处理。"
        : "在有效期内的组织归属、任职和授权将结束，关联的队员账号将停用。";
    ElMessageBox.confirm(
      `确认对「${formatVisibleMember(row)}」办理「${action}」？${effect}`,
      action,
      {
        confirmButtonText: `确认${action}`,
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await updateMemberStatus(row.id, next);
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

  /** 删除（删前 confirm；后端软删，有 active 部门 / 绑定 user 会拒绝并回传 message） */
  function handleDelete(row: MemberItem) {
    ElMessageBox.confirm(
      `删除后，「${formatVisibleMember(row)}」将从队员列表移除。`,
      "删除队员档案",
      {
        confirmButtonText: "删除档案",
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await deleteMember(row.id);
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

  /**
   * 批量开通账号（勾选多行队员，逐行填手机号后一次提交；单行失败不影响其余行）。
   * 勾选中若含已开通队员，直接提示让用户先取消勾选——不替他们静默剔除，避免"怎么少了几个"的困惑。
   */
  function openBulkGrantDialog() {
    if (!selectedRows.value.length) {
      message("请先在列表左侧勾选要开通账号的队员", { type: "warning" });
      return;
    }
    const alreadyHasAccount = selectedRows.value.filter(r => r.hasAccount);
    if (alreadyHasAccount.length) {
      message(
        `勾选中有 ${alreadyHasAccount.length} 名队员已开通账号，请先取消勾选后重试`,
        { type: "warning" }
      );
      return;
    }
    const rows = selectedRows.value.map(r => ({
      memberId: r.id,
      memberNo: r.memberNo,
      displayName: formatVisibleMember(r),
      phone: ""
    }));
    addDialog({
      title: `批量开通账号（${rows.length} 人）`,
      width: "50%",
      draggable: true,
      fullscreen: deviceDetection(),
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: { formInline: { rows } as BulkGrantFormModel },
      contentRenderer: () => h(BulkGrantForm, { ref: bulkFormRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const cur = options.props.formInline as BulkGrantFormModel;
        const invalid = cur.rows.filter(r => !/^1[3-9]\d{9}$/.test(r.phone));
        if (invalid.length) {
          message(
            `有 ${invalid.length} 名队员的手机号未填或格式不对（需 11 位手机号）`,
            { type: "warning" }
          );
          closeLoading();
          return;
        }
        (async () => {
          try {
            const { data } = await bulkGrantMemberAccounts(
              cur.rows.map(r => ({ memberId: r.memberId, phone: r.phone }))
            );
            const blockedDetail = data.items
              .filter(i => i.status === "blocked")
              .map(i => i.reason)
              .join("；");
            message(
              `完成：成功 ${data.summary.ok} / 共 ${data.summary.total}` +
                (data.summary.blocked
                  ? `，失败 ${data.summary.blocked} 个（${blockedDetail}）`
                  : ""),
              {
                type: data.summary.blocked ? "warning" : "success",
                duration: 6000
              }
            );
            done();
            selectedRows.value = [];
            onSearch();
          } catch (error: any) {
            message(bizErrorMessage(error, "批量开通失败"), { type: "error" });
            closeLoading();
          }
        })();
      }
    });
  }

  /** 进入队员档案（实体详情页）：行内「管理」入口，router.push 带 member id（非侧栏菜单）。
   *  动态 params 路由需显式 push 页签（pure-admin 范式，参考完整版 tabs/params-detail），
   *  页签标题带队员名，多开档案页可区分。 */
  function openCockpit(row: MemberItem) {
    const saved: MemberListState = {
      username: user.username,
      filters: { ...appliedFilters },
      page: pagination.currentPage,
      pageSize: pagination.pageSize
    };
    window.history.replaceState(
      { ...window.history.state, srvfMemberList: saved },
      ""
    );
    useMultiTagsStoreHook().handleTags("push", {
      path: `/srvf/members-domain/members/${row.id}`,
      name: "SrvfMemberCockpit",
      params: { id: row.id },
      meta: { title: `队员 · ${formatVisibleMember(row)}` }
    });
    router.push({ name: "SrvfMemberCockpit", params: { id: row.id } });
  }

  return {
    canRead,
    canCreate,
    canUpdate,
    canDelete,
    canUpdateStatus,
    canBulkGrant,
    loading,
    columns,
    dataList,
    pagination,
    searchForm,
    gradeOptions,
    ensureGradeOptions,
    onSearch,
    applyFilters,
    resetFilters,
    handleSelectionChange,
    openBulkGrantDialog,
    openDialog,
    openCockpit,
    handleDelete,
    handleToggleStatus,
    handleSizeChange,
    handleCurrentChange
  };
}
