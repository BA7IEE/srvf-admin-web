import { bizErrorMessage } from "@/api/srvf-error";
import dayjs from "dayjs";
import { ref, reactive, computed } from "vue";
import { useRouter } from "vue-router";
import type { PaginationProps } from "@pureadmin/table";
import { ElMessageBox } from "element-plus";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { useActionStates } from "@/srvf-kit";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import {
  getAllRegistrations,
  getAllAttendanceSheets,
  type AdminRegistrationItem,
  type AdminAttendanceSheetItem
} from "@/api/srvf-approval";
import {
  approveRegistration,
  rejectRegistration,
  cancelRegistration,
  registrationReviewErrorMessage
} from "@/api/srvf-registration";
import {
  approveAttendanceSheet,
  rejectAttendanceSheet,
  finalApproveAttendanceSheet,
  finalRejectAttendanceSheet,
  finalReviewErrorMessage,
  firstReviewErrorMessage
} from "@/api/srvf-attendance";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import { resolveLabelMap } from "@/api/srvf-meta";

type QueueStatus = {
  text: string;
  type: "primary" | "success" | "info" | "warning" | "danger";
};

// 仅供审批队列在字典缺项或不可读时使用；状态码与读请求不变。
const REG_STATUSES: Record<string, QueueStatus> = {
  pending: { text: "待审核", type: "warning" },
  pass: { text: "审核通过", type: "success" },
  reject: { text: "审核未通过", type: "danger" },
  cancelled: { text: "已取消", type: "info" },
  waitlisted: { text: "候补中", type: "primary" }
};

const ATT_STATUSES: Record<string, QueueStatus> = {
  pending: { text: "待一级审核", type: "warning" },
  pending_final_review: { text: "待终审", type: "warning" },
  approved: { text: "终审通过", type: "success" },
  rejected: { text: "一级审核退回", type: "danger" },
  final_rejected: { text: "终审退回", type: "danger" }
};

function queueStatusMeta(
  statuses: Record<string, QueueStatus>,
  code: string,
  dictionaryLabel: string
): QueueStatus {
  if (!Object.hasOwn(statuses, code)) {
    return { text: "未知状态", type: "info" };
  }
  const fallback = statuses[code];
  const label = dictionaryLabel?.trim();
  return label && label !== code ? { ...fallback, text: label } : fallback;
}

/* ============================================================================
 * 审批工作台 · 报名横扫（跨所有活动按 statusCode 横扫"待我处理"）
 * 与活动作战室内的 useRegistrations 区别：脱离单一 activityId,写操作用每行 row.activityId。
 * ========================================================================== */
export function useApprovalRegistrations() {
  const router = useRouter();
  /** 共享字典标签解析器：报名状态 code → 中文（registration_status 字典） */
  const dict = useSrvfDictStoreHook();
  dict.ensureTypes(["registration_status"]);

  /** 读权限（后端真实 RBAC 码）；无权限不请求、不渲染 */
  const canRead = hasPerms("activity-registration.read.record");
  /** 写权限（行内按钮级显隐；SUPER_ADMIN 拥有全部码故全部可见） */
  const canApprove = hasPerms("activity-registration.approve.record");
  const canReject = hasPerms("activity-registration.reject.record");
  const canCancel = hasPerms("activity-registration.cancel.record");

  const dataList = ref<AdminRegistrationItem[]>([]);
  const loading = ref(false);
  const error = ref("");
  /** statusCode 横扫过滤（默认 pending = 待审；空串 = 全部状态） */
  const statusFilter = ref<string>("pending");
  /** q 综合关键词（契约 F2；空串不传参） */
  const keyword = ref<string>("");
  const pagination = reactive<PaginationProps>({
    total: 0,
    pageSize: 10,
    currentPage: 1,
    background: true
  });

  const statusMeta = (code: string) =>
    queueStatusMeta(
      REG_STATUSES,
      code,
      dict.label("registration_status", code)
    );

  const statusOptions = computed(() => [
    { value: "", label: "全部状态" },
    ...Object.keys(REG_STATUSES).map(code => ({
      value: code,
      label: statusMeta(code).text
    }))
  ]);

  const columns: TableColumnList = [
    {
      label: "活动",
      prop: "activityTitle",
      minWidth: 180,
      align: "left",
      slot: "registrationActivity"
    },
    {
      label: "队员",
      prop: "memberDisplayName",
      minWidth: 140,
      align: "left",
      formatter: row => rowSubject(row)
    },
    {
      label: "队员编号",
      prop: "memberNo",
      minWidth: 130,
      formatter: ({ memberNo }) => memberNo ?? "—"
    },
    { label: "状态", prop: "statusCode", minWidth: 100, slot: "statusCode" },
    {
      label: "报名时间",
      prop: "registeredAt",
      minWidth: 165,
      align: "left",
      formatter: ({ registeredAt }) =>
        registeredAt ? dayjs(registeredAt).format("YYYY-MM-DD HH:mm") : "—"
    },
    {
      label: "操作",
      fixed: "right",
      align: "right",
      width: 140,
      slot: "operation"
    }
  ];

  const compactColumns: TableColumnList = [
    {
      label: "报名信息",
      prop: "activityTitle",
      minWidth: 145,
      align: "left",
      slot: "registrationActivity"
    },
    { label: "操作", align: "right", width: 118, slot: "operation" }
  ];

  let latestRead = 0;

  async function onSearch() {
    if (!canRead) {
      dataList.value = [];
      return;
    }
    const read = ++latestRead;
    loading.value = true;
    error.value = "";
    dataList.value = [];
    try {
      const { code, data } = await getAllRegistrations({
        page: pagination.currentPage,
        pageSize: pagination.pageSize,
        ...(statusFilter.value ? { statusCode: statusFilter.value } : {}),
        ...(keyword.value.trim() ? { q: keyword.value.trim() } : {})
      });
      if (read !== latestRead) return;
      if (code !== 0 || !Array.isArray(data?.items)) {
        throw new Error("未取得有效审批列表");
      }
      dataList.value = data.items;
      pagination.total = data.total;
      pagination.pageSize = data.pageSize;
      pagination.currentPage = data.page;
    } catch (cause: unknown) {
      if (read !== latestRead) return;
      dataList.value = [];
      // 读取失败未改变已知页数；清零会让分页控件自动跳回首页。
      error.value = bizErrorMessage(cause, "加载待审报名失败");
      message(error.value, { type: "error" });
    } finally {
      if (read === latestRead) loading.value = false;
    }
  }

  /** 切换状态过滤 → 回到第 1 页重查 */
  function onFilterChange() {
    dataList.value = [];
    pagination.total = 0;
    pagination.currentPage = 1;
    onSearch();
  }
  function handleSizeChange(val: number) {
    pagination.pageSize = val;
    onSearch();
  }
  function handleCurrentChange(val: number) {
    pagination.currentPage = val;
    onSearch();
  }

  /** 行主语：显示名 → 编号 → id（与队员列同口径） */
  function rowSubject(row: AdminRegistrationItem) {
    return (
      row.memberDisplayName?.trim() || row.memberNo?.trim() || row.memberId
    );
  }

  /** 审核通过（pending → pass；reviewNote 可空；写操作用每行 activityId；后端拒绝/名额满弹其 message） */
  function handleApprove(row: AdminRegistrationItem) {
    ElMessageBox.prompt(
      `确定通过「${rowSubject(row)}」在「${row.activityTitle ?? row.activityId}」的报名吗？可填写审核备注（可空）。`,
      "审核通过",
      {
        confirmButtonText: "确定通过",
        cancelButtonText: "返回",
        type: "info",
        inputType: "textarea",
        inputPlaceholder: "审核备注（可空；≤ 500）",
        inputValidator: (val: string) => {
          if (val && val.length > 500) return "审核备注不能超过 500 字";
          return true;
        }
      }
    )
      .then(async ({ value }) => {
        try {
          await approveRegistration(
            row.activityId,
            row.id,
            value ? { reviewNote: value } : {}
          );
          message("已通过", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(registrationReviewErrorMessage(error, "审核通过失败"), {
            type: "error"
          });
          // 并发审批的输家（21030）状态已变：重拉一次，别让用户对着过期行再点
          onSearch();
        }
      })
      .catch(() => {});
  }

  /** 审核拒绝（pending → reject；reviewNote 必填；后端拒绝弹其 message） */
  function handleReject(row: AdminRegistrationItem) {
    ElMessageBox.prompt(
      `确定拒绝「${rowSubject(row)}」在「${row.activityTitle ?? row.activityId}」的报名吗？请填写拒绝理由。`,
      "审核拒绝",
      {
        confirmButtonText: "确定拒绝",
        cancelButtonText: "返回",
        type: "warning",
        inputType: "textarea",
        inputPlaceholder: "拒绝理由（必填；≤ 500）",
        inputValidator: (val: string) => {
          if (!val || !val.trim()) return "拒绝理由为必填项";
          if (val.length > 500) return "拒绝理由不能超过 500 字";
          return true;
        }
      }
    )
      .then(async ({ value }) => {
        try {
          await rejectRegistration(row.activityId, row.id, {
            reviewNote: value
          });
          message("已拒绝", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(registrationReviewErrorMessage(error, "审核拒绝失败"), {
            type: "error"
          });
          // 同上：并发冲突时重拉
          onSearch();
        }
      })
      .catch(() => {});
  }

  /** 代取消（pending|pass → cancelled；cancelReason 可空；后端拒绝弹其 message） */
  function handleCancel(row: AdminRegistrationItem) {
    ElMessageBox.prompt(
      `确定把「${rowSubject(row)}」在「${row.activityTitle ?? row.activityId}」的报名改为已取消吗？`,
      "代取消报名",
      {
        confirmButtonText: "确定取消",
        cancelButtonText: "返回",
        type: "warning",
        inputType: "textarea",
        inputPlaceholder: "取消原因（可空；≤ 500）",
        inputValidator: (val: string) => {
          if (val && val.length > 500) return "取消原因不能超过 500 字";
          return true;
        }
      }
    )
      .then(async ({ value }) => {
        try {
          await cancelRegistration(
            row.activityId,
            row.id,
            value ? { cancelReason: value } : {}
          );
          message("已取消", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, "取消失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 跳进该报名所属活动的作战室（跨轴横扫 → 沿轴下钻）；页签标题带活动名 */
  function goCockpit(row: AdminRegistrationItem) {
    useMultiTagsStoreHook().handleTags("push", {
      path: "/srvf/activities-domain/activities/:id",
      name: "SrvfActivityCockpit",
      params: { id: row.activityId },
      meta: { title: `活动 · ${row.activityTitle ?? row.activityId}` }
    });
    router.push(`/srvf/activities-domain/activities/${row.activityId}`);
  }

  return {
    canRead,
    canApprove,
    canReject,
    canCancel,
    loading,
    error,
    statusFilter,
    keyword,
    statusOptions,
    columns,
    compactColumns,
    dataList,
    pagination,
    statusMeta,
    rowSubject,
    onSearch,
    onFilterChange,
    handleApprove,
    handleReject,
    handleCancel,
    goCockpit,
    handleSizeChange,
    handleCurrentChange
  };
}

/* ============================================================================
 * 审批工作台 · 考勤单据横扫（跨所有活动按 statusCode 横扫）
 * 考勤写端点本就扁平（仅需 sheet id）,故 handler 直接复用 srvf-attendance。
 * ========================================================================== */
export function useApprovalAttendance() {
  const router = useRouter();
  const dict = useSrvfDictStoreHook();
  dict.ensureTypes(["attendance_sheet_status"]);

  const canRead = hasPerms("attendance.read.sheet");
  /**
   * 批量按钮态：把「有码但超范围」与「状态不允许」提前问清楚，
   * 并让这两种情况在 tooltip 上区分开（前者找管理员，后者等状态流转）。
   */
  const {
    load: loadStates,
    isBlocked: stateBlocked,
    blockTip: stateTip,
    buildItems: buildStateItems
  } = useActionStates();

  /** 这一页四个动作各问一次（同一张单子四个按钮） */
  const SHEET_ACTIONS = [
    "attendance.approve.sheet",
    "attendance.reject.sheet",
    "attendance.final-approve.sheet",
    "attendance.final-reject.sheet"
  ];
  function loadActionStates(sheetIds: string[]) {
    loadStates(buildStateItems("attendance_sheet", sheetIds, SHEET_ACTIONS));
  }

  const canApprove = hasPerms("attendance.approve.sheet");
  const canReject = hasPerms("attendance.reject.sheet");
  const canFinalApprove = hasPerms("attendance.final-approve.sheet");
  const canFinalReject = hasPerms("attendance.final-reject.sheet");

  const dataList = ref<AdminAttendanceSheetItem[]>([]);
  const loading = ref(false);
  const error = ref("");
  /** 提交人 User.id → 展示名（resolve-labels 批量解析；未命中回落原 id） */
  const submitterLabels = ref<Record<string, string>>({});
  const submitterName = (row: AdminAttendanceSheetItem) =>
    submitterLabels.value[row.submitterUserId] ?? row.submitterUserId;
  /** statusCode 横扫过滤（默认 pending = 待一级审；可切 pending_final_review = 待终审） */
  const statusFilter = ref<string>("pending");
  /** q 综合关键词（契约 F2；空串不传参） */
  const keyword = ref<string>("");
  const pagination = reactive<PaginationProps>({
    total: 0,
    pageSize: 10,
    currentPage: 1,
    background: true
  });

  const statusMeta = (code: string) =>
    queueStatusMeta(
      ATT_STATUSES,
      code,
      dict.label("attendance_sheet_status", code)
    );

  const statusOptions = computed(() => [
    { value: "", label: "全部状态" },
    ...Object.keys(ATT_STATUSES).map(code => ({
      value: code,
      label: statusMeta(code).text
    }))
  ]);

  const operationColumn = {
    label: "办理",
    className: "attendance-operation",
    slot: "operation"
  };

  const columns: TableColumnList = [
    {
      label: "活动",
      prop: "activityTitle",
      minWidth: 180,
      slot: "attendanceActivity"
    },
    {
      label: "提交人",
      prop: "submitterUserId",
      minWidth: 140,
      formatter: row => submitterName(row as AdminAttendanceSheetItem)
    },
    { label: "状态", prop: "statusCode", minWidth: 110, slot: "statusCode" },
    {
      label: "提交时间",
      prop: "submittedAt",
      minWidth: 165,
      formatter: ({ submittedAt }) =>
        submittedAt ? dayjs(submittedAt).format("YYYY-MM-DD HH:mm") : "—"
    },
    { ...operationColumn, fixed: "right", width: 220 }
  ];

  const compactColumns: TableColumnList = [
    { label: "考勤单据", prop: "activityTitle", slot: "attendanceActivity" },
    { ...operationColumn, width: 110 }
  ];

  let latestRead = 0;

  async function onSearch() {
    if (!canRead) {
      dataList.value = [];
      return;
    }
    const read = ++latestRead;
    loading.value = true;
    error.value = "";
    dataList.value = [];
    try {
      const { code, data } = await getAllAttendanceSheets({
        page: pagination.currentPage,
        pageSize: pagination.pageSize,
        ...(statusFilter.value ? { statusCode: statusFilter.value } : {}),
        ...(keyword.value.trim() ? { q: keyword.value.trim() } : {})
      });
      if (read !== latestRead) return;
      if (code !== 0 || !Array.isArray(data?.items)) {
        throw new Error("未取得有效审批列表");
      }
      dataList.value = data.items;
      pagination.total = data.total;
      pagination.pageSize = data.pageSize;
      pagination.currentPage = data.page;
      const resolved = await resolveLabelMap(
        "user",
        data.items.map(i => i.submitterUserId)
      );
      if (read !== latestRead) return;
      submitterLabels.value = { ...submitterLabels.value, ...resolved };
      // 一次问清这一页按钮该亮该灰：hasPerms 答不了 scope 与状态机两件事，
      // 由后端逐条裁决。失败/查不到一律降级为「不拦」，见 useActionStates 注释。
      loadActionStates(data.items.map(i => i.id));
    } catch (cause: unknown) {
      if (read !== latestRead) return;
      dataList.value = [];
      // 读取失败未改变已知页数；清零会让分页控件自动跳回首页。
      error.value = bizErrorMessage(cause, "加载待审考勤失败");
      message(error.value, { type: "error" });
    } finally {
      if (read === latestRead) loading.value = false;
    }
  }

  function onFilterChange() {
    dataList.value = [];
    pagination.total = 0;
    pagination.currentPage = 1;
    onSearch();
  }
  function handleSizeChange(val: number) {
    pagination.pageSize = val;
    onSearch();
  }
  function handleCurrentChange(val: number) {
    pagination.currentPage = val;
    onSearch();
  }

  /** 一级通过（pending → pending_final_review；reviewNote 可空；前置校验由后端裁决 → 弹其 message） */
  function handleApprove(row: AdminAttendanceSheetItem) {
    ElMessageBox.prompt(
      `确定一级通过「${submitterName(row)}」在「${row.activityTitle ?? row.activityId}」提交的考勤单据吗？可填写审核备注（可空）。`,
      "一级通过",
      {
        confirmButtonText: "确定通过",
        cancelButtonText: "返回",
        type: "info",
        inputType: "textarea",
        inputPlaceholder: "审核备注（可空；≤ 500）",
        inputValidator: (val: string) => {
          if (val && val.length > 500) return "审核备注不能超过 500 字";
          return true;
        }
      }
    )
      .then(async ({ value }) => {
        try {
          await approveAttendanceSheet(
            row.id,
            value ? { reviewNote: value } : {}
          );
          message("已一级通过", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(firstReviewErrorMessage(error, "一级通过失败"), {
            type: "error"
          });
          // 失败可能是并发审批的输家（22030）：状态已被他人改过，重拉一次让界面回到真实状态
          onSearch();
        }
      })
      .catch(() => {});
  }

  /** 一级驳回（pending → rejected；reviewNote 必填；后端拒绝弹其 message） */
  function handleReject(row: AdminAttendanceSheetItem) {
    ElMessageBox.prompt(
      `确定一级驳回「${submitterName(row)}」提交的考勤单据吗？请填写驳回理由（必填）。`,
      "一级驳回",
      {
        confirmButtonText: "确定驳回",
        cancelButtonText: "返回",
        type: "warning",
        inputType: "textarea",
        inputPlaceholder: "驳回理由（必填；≤ 500）",
        inputValidator: (val: string) => {
          if (!val || !val.trim()) return "驳回理由为必填项";
          if (val.length > 500) return "驳回理由不能超过 500 字";
          return true;
        }
      }
    )
      .then(async ({ value }) => {
        try {
          await rejectAttendanceSheet(row.id, { reviewNote: value });
          message("已一级驳回", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(firstReviewErrorMessage(error, "一级驳回失败"), {
            type: "error"
          });
          // 同上：并发冲突时重拉，避免用户对着过期状态再点一次
          onSearch();
        }
      })
      .catch(() => {});
  }

  /** 终审通过（pending_final_review → approved；finalReviewNote 可空；贡献值正式生效；后端拒绝弹其 message） */
  function handleFinalApprove(row: AdminAttendanceSheetItem) {
    ElMessageBox.prompt(
      `确定终审通过「${submitterName(row)}」提交的考勤单据吗？贡献值将正式生效。可填写终审备注（可空）。`,
      "终审通过",
      {
        confirmButtonText: "确定终审通过",
        cancelButtonText: "返回",
        type: "info",
        inputType: "textarea",
        inputPlaceholder: "终审备注（可空；≤ 500）",
        inputValidator: (val: string) => {
          if (val && val.length > 500) return "终审备注不能超过 500 字";
          return true;
        }
      }
    )
      .then(async ({ value }) => {
        try {
          await finalApproveAttendanceSheet(
            row.id,
            value ? { finalReviewNote: value } : {}
          );
          message("已终审通过", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(finalReviewErrorMessage(error, "终审通过失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 终审驳回（pending_final_review → final_rejected；finalReviewNote 必填；后端拒绝弹其 message） */
  function handleFinalReject(row: AdminAttendanceSheetItem) {
    ElMessageBox.prompt(
      `确定终审驳回「${submitterName(row)}」提交的考勤单据吗？请填写终审驳回理由（必填）。`,
      "终审驳回",
      {
        confirmButtonText: "确定终审驳回",
        cancelButtonText: "返回",
        type: "warning",
        inputType: "textarea",
        inputPlaceholder: "终审驳回理由（必填；≤ 500）",
        inputValidator: (val: string) => {
          if (!val || !val.trim()) return "终审驳回理由为必填项";
          if (val.length > 500) return "终审驳回理由不能超过 500 字";
          return true;
        }
      }
    )
      .then(async ({ value }) => {
        try {
          await finalRejectAttendanceSheet(row.id, { finalReviewNote: value });
          message("已终审驳回", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(finalReviewErrorMessage(error, "终审驳回失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 跳进该单据所属活动的作战室（含考勤审核详情等深操作）；页签标题带活动名 */
  function goCockpit(row: AdminAttendanceSheetItem) {
    useMultiTagsStoreHook().handleTags("push", {
      path: "/srvf/activities-domain/activities/:id",
      name: "SrvfActivityCockpit",
      params: { id: row.activityId },
      meta: { title: `活动 · ${row.activityTitle ?? row.activityId}` }
    });
    router.push(`/srvf/activities-domain/activities/${row.activityId}`);
  }

  return {
    canRead,
    canApprove,
    canReject,
    canFinalApprove,
    canFinalReject,
    stateBlocked,
    stateTip,
    loading,
    error,
    statusFilter,
    keyword,
    statusOptions,
    columns,
    compactColumns,
    submitterName,
    dataList,
    pagination,
    statusMeta,
    onSearch,
    onFilterChange,
    handleApprove,
    handleReject,
    handleFinalApprove,
    handleFinalReject,
    goCockpit,
    handleSizeChange,
    handleCurrentChange
  };
}
