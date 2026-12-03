import { bizErrorMessage } from "@/api/srvf-error";
import dayjs from "dayjs";
import { ref, reactive } from "vue";
import type { PaginationProps } from "@pureadmin/table";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import {
  getActivityAttendanceSheets,
  getAttendanceSheetReviewDetail,
  type AttendanceSheetItem,
  type AttendanceSheetReviewDetail
} from "@/api/srvf-attendance";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import { resolveLabelMap } from "@/api/srvf-meta";

/**
 * 考勤单据审核状态 code → tag 颜色（仅展示色；文案查 attendance_sheet_status 字典，前端不臆造）。
 * code 取自契约 attendance_sheet_status 5 态闭集（approved 语义为终审通过）。
 */
const STATUS_TAG_TYPE: Record<
  string,
  "primary" | "success" | "info" | "warning" | "danger"
> = {
  pending: "warning",
  pending_final_review: "warning",
  approved: "success",
  rejected: "danger",
  final_rejected: "danger",
  // P6 责任闭环才产生的「退回修改」态,先做枚举兜底,避免显示成未知状态
  returned: "warning"
};

/**
 * @param externalActivityId 考勤隶属活动 id（必传，来自活动作战室路由参数）。
 *   作战室是唯一消费方（独立考勤菜单页已退役），故固定该活动、无页内活动下拉。
 */
export function useAttendances(externalActivityId: string) {
  /** 读权限（后端真实 RBAC 码）；无权限不请求、不渲染 */
  const canRead = hasPerms("attendance.read.sheet");
  /** 共享字典标签解析器：考勤审核状态 code → 中文（attendance_sheet_status 字典） */
  const dict = useSrvfDictStoreHook();
  dict.ensureTypes(["attendance_sheet_status"]);
  const dataList = ref<AttendanceSheetItem[]>([]);
  const loading = ref(false);
  /** 提交人 User.id → 展示名（resolve-labels 批量解析；未命中回落原 id） */
  const submitterLabels = ref<Record<string, string>>({});
  /** 审核明细 drawer 状态（查看明细：活动摘要 + 单据 + records，只读） */
  const reviewDetailVisible = ref(false);
  const reviewDetailLoading = ref(false);
  const reviewDetailData = ref<AttendanceSheetReviewDetail | null>(null);
  /** 考勤隶属活动 id：由作战室经路由参数注入并固定。保留 ref 形态，列表加载仍走 activityId.value 不改。 */
  const activityId = ref<string>(externalActivityId);
  const pagination = reactive<PaginationProps>({
    total: 0,
    pageSize: 10,
    currentPage: 1,
    background: true
  });

  const columns: TableColumnList = [
    {
      label: "提交人",
      prop: "submitterUserId",
      minWidth: 140,
      formatter: row => rowSubject(row as AttendanceSheetItem)
    },
    { label: "状态", prop: "statusCode", minWidth: 110, slot: "statusCode" },
    {
      label: "提交时间",
      prop: "submittedAt",
      minWidth: 170,
      formatter: ({ submittedAt }) =>
        submittedAt ? dayjs(submittedAt).format("YYYY-MM-DD HH:mm:ss") : "—"
    },
    {
      label: "审核时间",
      prop: "reviewedAt",
      minWidth: 170,
      formatter: ({ reviewedAt }) =>
        reviewedAt ? dayjs(reviewedAt).format("YYYY-MM-DD HH:mm:ss") : "—"
    },
    {
      label: "创建时间",
      prop: "createdAt",
      minWidth: 170,
      formatter: ({ createdAt }) =>
        createdAt ? dayjs(createdAt).format("YYYY-MM-DD HH:mm:ss") : "—"
    },
    {
      label: "操作",
      fixed: "right" as const,
      width: 106,
      slot: "operation"
    }
  ];

  /** 状态 code → 展示元数据：文案查 attendance_sheet_status 字典，颜色按 code 给展示色（未知 → 原 code + info 灰） */
  function statusMeta(code: string) {
    return {
      text: dict.label("attendance_sheet_status", code),
      type: STATUS_TAG_TYPE[code] ?? ("info" as const)
    };
  }

  async function onSearch() {
    if (!canRead || !activityId.value) {
      dataList.value = [];
      return;
    }
    loading.value = true;
    try {
      const { code, data } = await getActivityAttendanceSheets(
        activityId.value,
        { page: pagination.currentPage, pageSize: pagination.pageSize }
      );
      if (code === 0) {
        dataList.value = data.items;
        pagination.total = data.total;
        pagination.pageSize = data.pageSize;
        pagination.currentPage = data.page;
        const resolved = await resolveLabelMap(
          "user",
          data.items.map(i => i.submitterUserId)
        );
        submitterLabels.value = { ...submitterLabels.value, ...resolved };
      }
    } catch (error: any) {
      message(bizErrorMessage(error, "加载考勤单据失败"), {
        type: "error"
      });
    } finally {
      loading.value = false;
    }
  }

  function handleSizeChange(val: number) {
    pagination.pageSize = val;
    onSearch();
  }

  function handleCurrentChange(val: number) {
    pagination.currentPage = val;
    onSearch();
  }

  /** 行主语：提交人展示名（resolve-labels 命中）；未命中回落原 User.id */
  function rowSubject(row: AttendanceSheetItem) {
    return submitterLabels.value[row.submitterUserId] ?? row.submitterUserId;
  }

  async function openReviewDetail(row: AttendanceSheetItem) {
    reviewDetailVisible.value = true;
    reviewDetailLoading.value = true;
    reviewDetailData.value = null;
    try {
      const { code, data } = await getAttendanceSheetReviewDetail(row.id);
      if (code === 0) reviewDetailData.value = data;
    } catch (error: any) {
      message(bizErrorMessage(error, "加载审核明细失败"), {
        type: "error"
      });
    } finally {
      reviewDetailLoading.value = false;
    }
  }

  return {
    canRead,
    loading,
    columns,
    dataList,
    pagination,
    statusMeta,
    onSearch,
    openReviewDetail,
    reviewDetailVisible,
    reviewDetailLoading,
    reviewDetailData,
    handleSizeChange,
    handleCurrentChange
  };
}
