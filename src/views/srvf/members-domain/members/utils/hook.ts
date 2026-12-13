import { formatVisibleMember } from "@/srvf-kit/utils/member-label";
import { bizErrorMessage } from "@/api/srvf-error";
import { computed, h, ref, reactive, toRaw, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { listPageNumber } from "../../../activities-domain/activities/utils/list-context";
import {
  memberListName,
  memberListQuery,
  memberListScope
} from "./list-context";
import dayjs from "dayjs";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { useMemberCreateAccess } from "./create-access";
import {
  addDialog,
  dialogStore,
  type DialogOptions
} from "@/components/ReDialog";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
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

export function useMembers() {
  const router = useRouter();
  const route = useRoute();
  const scope = memberListScope();
  const sessionChanged = ref(false);
  const saved = window.history.state?.srvfMemberList;
  const publicFilters = memberListQuery(route.query);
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
  const memberDialogs = new Set<DialogOptions>();
  const sessionIsCurrent = () =>
    !sessionChanged.value && scope === memberListScope();
  function addMemberDialog(options: DialogOptions) {
    memberDialogs.add(options);
    options.closeCallBack = () => memberDialogs.delete(options);
    addDialog(options);
  }
  function closeMemberDialogs() {
    for (const dialog of dialogStore.value) {
      if (memberDialogs.has(toRaw(dialog))) dialog.visible = false;
    }
  }

  /** 读权限（后端真实 RBAC 码）；无权限不请求、不渲染表格 */
  const canRead = hasPerms("member.read.record");
  /** 写权限（按钮级显隐；SUPER_ADMIN 拥有全部码故全部可见） */
  const { canCreate, refreshCreateAccess } = useMemberCreateAccess();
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
  const savedKeyword: unknown = scope && saved?.scope === scope ? saved.q : "";
  const searchForm = reactive<ReturnType<typeof emptyFilters>>({
    q: typeof savedKeyword === "string" ? savedKeyword : "",
    gradeCode: publicFilters.gradeCode ?? "",
    status: publicFilters.status ?? "",
    hasAccount: publicFilters.hasAccount ?? ""
  });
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
    loadFailed,
    retryFailedLoad
  } = useSrvfList<MemberItem, MemberListQuery>({
    fetch: params => {
      if (scope === memberListScope()) return getMembers(params);
      return Promise.reject(new Error("登录状态已变化，请重新加载页面"));
    },
    clearRowsOnLoad: true,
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
    canRead,
    onLoaded: () => {
      const lastPage = Math.max(
        1,
        Math.ceil(pagination.total / pagination.pageSize)
      );
      const page = Math.min(pagination.currentPage, lastPage);
      if (
        page !== listPageNumber(route.query.page, 1) ||
        pagination.pageSize !== listPageNumber(route.query.pageSize, 10, 100)
      ) {
        changeList(page, pagination.pageSize);
      }
    }
  });

  pagination.currentPage = listPageNumber(publicFilters.page, 1);
  pagination.pageSize = listPageNumber(publicFilters.pageSize, 10, 100);
  // PureTable changes its pagination prop before emitting page events.
  const tablePagination = computed(() => ({ ...pagination }));

  watch(
    memberListScope,
    current => {
      if (current === scope) return;
      sessionChanged.value = true;
      closeMemberDialogs();
      searchForm.q = appliedFilters.q = "";
      selectedRows.value = [];
      onSearch();
    },
    { flush: "sync" }
  );

  function changeList(page: number, pageSize: number) {
    if (route.name !== memberListName || scope !== memberListScope()) return;
    const query = memberListQuery({
      gradeCode: appliedFilters.gradeCode,
      status: appliedFilters.status,
      hasAccount: appliedFilters.hasAccount,
      page: page === 1 ? null : String(page),
      pageSize: pageSize === 10 ? null : String(pageSize)
    });
    const state = scope ? { scope, q: appliedFilters.q } : null;
    const target = { name: memberListName, query };
    if (router.resolve(target).fullPath !== route.fullPath) {
      // The layout keys the list by fullPath; the destination mounts with
      // the new URL and private state already on its history entry.
      return router.replace({
        ...target,
        state: { srvfMemberList: state, srvfMemberScroll: null }
      });
    }
    window.history.replaceState(
      { ...window.history.state, srvfMemberList: state },
      ""
    );
    pagination.currentPage = page;
    pagination.pageSize = pageSize;
    return onSearch();
  }

  function handleSizeChange(size: number) {
    if (size !== pagination.pageSize) return changeList(1, size);
  }

  function handleCurrentChange(page: number) {
    if (loading.value || loadFailed.value || page === pagination.currentPage)
      return;
    return changeList(page, pagination.pageSize);
  }

  function applyFilters() {
    searchForm.q = searchForm.q.trim();
    Object.assign(appliedFilters, searchForm);
    return changeList(1, pagination.pageSize);
  }

  function resetFilters() {
    Object.assign(searchForm, emptyFilters());
    return applyFilters();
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

  /** 新建 / 编辑弹窗（编辑时 memberNo 置灰只读，仅提交后端白名单 realName / nickname / gradeCode） */
  async function openDialog(title: "新建" | "编辑", row?: MemberItem) {
    if (preparingDialog || !sessionIsCurrent()) return;
    preparingDialog = true;
    const isEdit = title === "编辑";
    try {
      if (!isEdit && (!(await refreshCreateAccess()) || !sessionIsCurrent()))
        return;
      await Promise.all([
        ensureGradeOptions(),
        isEdit ? undefined : dict.ensureType("join_source")
      ]);
    } finally {
      preparingDialog = false;
    }
    if (!sessionIsCurrent()) return;
    addMemberDialog({
      title: `${title}队员`,
      width: "600px",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: {
          isEdit,
          memberNo: row?.memberNo ?? "",
          realName: row?.realName ?? "",
          nickname: row?.nickname ?? "",
          memberSinceDate: "",
          memberOriginCode: "",
          gradeCode: row?.gradeCode ?? ""
        } as MemberFormModel,
        gradeOptions: gradeOptions.value
      },
      contentRenderer: () => h(MemberForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        if (!sessionIsCurrent()) {
          closeLoading();
          return;
        }
        const formComp = formRef.value;
        const curData = options.props.formInline as MemberFormModel;
        formComp.getRef().validate(async (valid: boolean) => {
          if (!sessionIsCurrent()) {
            closeLoading();
            return;
          }
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            if (isEdit && row) {
              const nickname = curData.nickname.trim();
              await updateMember(row.id, {
                realName: curData.realName.trim(),
                ...(nickname !== (row.nickname ?? "")
                  ? { nickname: nickname || null }
                  : {}),
                ...(curData.gradeCode ? { gradeCode: curData.gradeCode } : {})
              });
              if (!sessionIsCurrent()) return;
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
              if (!sessionIsCurrent()) return;
              message("新建成功", { type: "success" });
            }
            done();
            onSearch();
          } catch (error: any) {
            if (!sessionIsCurrent()) return;
            message(bizErrorMessage(error, "保存失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  /** 仅管理本页确认框，切换账号时不影响其他页面的弹窗。 */
  function confirmMemberAction(
    title: string,
    text: string,
    confirmText: string,
    action: () => Promise<unknown>,
    successText: string,
    failureText: string
  ) {
    if (!sessionIsCurrent()) return;
    addMemberDialog({
      title,
      width: "420px",
      closeOnClickModal: false,
      sureBtnLoading: true,
      confirmButtonText: confirmText,
      contentRenderer: () => h("p", text),
      beforeSure: async (done, { closeLoading }) => {
        if (!sessionIsCurrent()) {
          closeLoading();
          return;
        }
        try {
          await action();
          if (!sessionIsCurrent()) return;
          message(successText, { type: "success" });
          done();
          onSearch();
        } catch (error: any) {
          if (!sessionIsCurrent()) return;
          message(bizErrorMessage(error, failureText), { type: "error" });
          done();
        }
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
    confirmMemberAction(
      action,
      `确认对「${formatVisibleMember(row)}」办理「${action}」？${effect}`,
      `确认${action}`,
      () => updateMemberStatus(row.id, next),
      `${action}成功`,
      `${action}失败`
    );
  }

  /** 删除（删前 confirm；后端软删，有 active 部门 / 绑定 user 会拒绝并回传 message） */
  function handleDelete(row: MemberItem) {
    confirmMemberAction(
      "删除队员档案",
      `删除后，「${formatVisibleMember(row)}」将从队员列表移除。`,
      "删除档案",
      () => deleteMember(row.id),
      "删除成功",
      "删除失败"
    );
  }

  /**
   * 批量开通账号（勾选多行队员，逐行填手机号后一次提交；单行失败不影响其余行）。
   * 勾选中若含已开通队员，直接提示让用户先取消勾选——不替他们静默剔除，避免"怎么少了几个"的困惑。
   */
  function openBulkGrantDialog() {
    if (!sessionIsCurrent()) return;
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
    addMemberDialog({
      title: `批量开通账号（${rows.length} 人）`,
      width: "960px",
      draggable: true,
      fullscreen: deviceDetection(),
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: { formInline: { rows } as BulkGrantFormModel },
      contentRenderer: () => h(BulkGrantForm, { ref: bulkFormRef }),
      beforeSure: (done, { options, closeLoading }) => {
        if (!sessionIsCurrent()) {
          closeLoading();
          return;
        }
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
            if (!sessionIsCurrent()) return;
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
            if (!sessionIsCurrent()) return;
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
    useMultiTagsStoreHook().handleTags("push", {
      path: `/srvf/members-domain/members/${row.id}`,
      name: "SrvfMemberCockpit",
      params: { id: row.id },
      meta: { title: `队员 · ${formatVisibleMember(row)}` }
    });
    router.push({
      name: "SrvfMemberCockpit",
      params: { id: row.id },
      state: { memberListSource: route.fullPath }
    });
  }

  return {
    canRead,
    canCreate,
    refreshCreateAccess,
    canUpdate,
    canDelete,
    canUpdateStatus,
    canBulkGrant,
    loading,
    columns,
    dataList,
    pagination: tablePagination,
    loadFailed,
    retryFailedLoad,
    sessionChanged,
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
