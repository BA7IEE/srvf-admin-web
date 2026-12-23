import { optionLabel } from "@/srvf-kit/utils/option-label";
import { bizErrorMessage } from "@/api/srvf-error";
import dayjs from "dayjs";
import { ref, reactive, computed } from "vue";
import type { PaginationProps } from "@pureadmin/table";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import {
  getMemberRegistrations,
  getMemberContributionSummary,
  type AdminRegistrationItem
} from "@/api/srvf-member-participation";
import {
  getMemberParticipationSummary,
  type MemberParticipationSummary
} from "@/api/srvf-member";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";

/** 报名状态 code → tag 颜色（契约 registration_status 闭集；文案查字典）。 */
const REG_STATUS_TAG: Record<
  string,
  "primary" | "success" | "info" | "warning" | "danger"
> = {
  pending: "warning",
  pass: "success",
  reject: "danger",
  cancelled: "info"
};

/* ============================================================================
 * 队员 360 · 活动履历（某队员跨活动报名,只读;沿队员轴下钻）
 * ========================================================================== */
export function useMemberRegistrations(memberId: string) {
  const dict = useSrvfDictStoreHook();
  dict.ensureTypes(["registration_status"]);

  const canRead = hasPerms("activity-registration.read.record");
  const dataList = ref<AdminRegistrationItem[]>([]);
  const loading = ref(false);
  /** statusCode 过滤（默认空 = 全部履历） */
  const statusFilter = ref<string>("");
  const pagination = reactive<PaginationProps>({
    total: 0,
    pageSize: 10,
    currentPage: 1,
    background: true
  });

  const statusOptions = computed(() => [
    { value: "", label: "全部状态" },
    ...Object.keys(REG_STATUS_TAG).map(code => ({
      value: code,
      label: optionLabel(dict, "registration_status", code)
    }))
  ]);

  const columns: TableColumnList = [
    {
      label: "活动",
      prop: "activityTitle",
      minWidth: 200,
      formatter: ({ activityTitle }) => activityTitle ?? "活动名称暂不可用"
    },
    { label: "状态", prop: "statusCode", minWidth: 110, slot: "statusCode" },
    {
      label: "报名时间",
      prop: "registeredAt",
      minWidth: 165,
      formatter: ({ registeredAt }) =>
        registeredAt ? dayjs(registeredAt).format("YYYY-MM-DD HH:mm") : "—"
    },
    {
      label: "审核时间",
      prop: "reviewedAt",
      minWidth: 165,
      formatter: ({ reviewedAt }) =>
        reviewedAt ? dayjs(reviewedAt).format("YYYY-MM-DD HH:mm") : "—"
    }
  ];

  function statusMeta(code: string) {
    return {
      text: optionLabel(dict, "registration_status", code),
      type: REG_STATUS_TAG[code] ?? ("info" as const)
    };
  }

  async function onSearch() {
    if (!canRead || !memberId) {
      dataList.value = [];
      return;
    }
    loading.value = true;
    try {
      const { code, data } = await getMemberRegistrations(memberId, {
        page: pagination.currentPage,
        pageSize: pagination.pageSize,
        ...(statusFilter.value ? { statusCode: statusFilter.value } : {})
      });
      if (code === 0) {
        dataList.value = data.items;
        pagination.total = data.total;
        pagination.pageSize = data.pageSize;
        pagination.currentPage = data.page;
      }
    } catch (error: any) {
      message(bizErrorMessage(error, "加载活动履历失败"), {
        type: "error"
      });
    } finally {
      loading.value = false;
    }
  }

  function onFilterChange() {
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

  return {
    canRead,
    loading,
    statusFilter,
    statusOptions,
    columns,
    dataList,
    pagination,
    statusMeta,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  };
}

/* ============================================================================
 * 队员 360 · 贡献值（生涯累计 capped 总分,只读单值;直接展示别再算）
 * ========================================================================== */
export function useMemberContribution(memberId: string) {
  const canRead = hasPerms("attendance.read.sheet");
  const loading = ref(false);
  const partialRead = ref(false);
  const contributionPoints = ref<string | null>(null);
  const participation = ref<MemberParticipationSummary | null>(null);

  async function onSearch() {
    if (!canRead || !memberId || loading.value) return;

    loading.value = true;
    partialRead.value = false;
    participation.value = null;
    contributionPoints.value = null;
    try {
      // 参与汇总已包含后端确认的贡献值。
      const result = await getMemberParticipationSummary(memberId).catch(
        () => null
      );
      if (result?.code === 0 && result.data) {
        participation.value = result.data;
        contributionPoints.value = result.data.contributionPoints;
        return;
      }

      partialRead.value = true;
      const fallback = await getMemberContributionSummary(memberId).catch(
        () => null
      );
      if (fallback?.code === 0 && fallback.data) {
        contributionPoints.value = fallback.data.contributionPoints;
      }
    } finally {
      loading.value = false;
    }
  }

  return {
    canRead,
    loading,
    partialRead,
    contributionPoints,
    participation,
    onSearch
  };
}
