import dayjs from "dayjs";
import { ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { hasPerms } from "@/utils/auth";
import { useSrvfList } from "@/srvf-kit";
import {
  getMemberships,
  MEMBERSHIP_TYPE_LABEL,
  MEMBERSHIP_STATUS_LABEL,
  MEMBERSHIP_STATUS_TAG,
  type MembershipItem,
  type MembershipListQuery
} from "@/api/srvf-membership";

/**
 * 会籍总表（跨队员跨组织横扫,F4「D组」,只读）。
 * 默认只看在册：总表缺省 = 全部未软删含 ENDED 历史 → 显式 status=ACTIVE；
 * expand=member,organization 直接出队员/组织摘要,无需二次解析；
 * q 模糊命中队员 memberNo+realName 与组织 name+code（组织过滤靠 q 已够用,
 * orgId 精确过滤场景在组织架构页「成员」面板承载）。
 */
export function useMembershipList() {
  const route = useRoute();
  const router = useRouter();
  const canRead = hasPerms("membership.list.record");
  const canReadMember = hasPerms("member.read.record");

  const historyState = router.options.history.state.membershipListState;
  const saved =
    historyState &&
    typeof historyState === "object" &&
    !Array.isArray(historyState)
      ? historyState
      : {};
  const initialStatus = saved.status;
  const initialType = saved.membershipType;
  const statusFilter = ref(
    typeof initialStatus === "string" &&
      (initialStatus === "" ||
        Object.hasOwn(MEMBERSHIP_STATUS_LABEL, initialStatus))
      ? initialStatus
      : "ACTIVE"
  );
  const typeFilter = ref(
    typeof initialType === "string" &&
      Object.hasOwn(MEMBERSHIP_TYPE_LABEL, initialType)
      ? initialType
      : ""
  );
  const keyword = ref(typeof saved.keyword === "string" ? saved.keyword : "");

  const {
    dataList,
    loading,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<MembershipItem, MembershipListQuery>({
    fetch: getMemberships,
    buildParams: () => ({
      expand: "member,organization",
      ...(statusFilter.value ? { status: statusFilter.value } : {}),
      ...(typeFilter.value ? { membershipType: typeFilter.value } : {}),
      ...(keyword.value.trim() ? { q: keyword.value.trim() } : {})
    }),
    errorMessage: "加载归属总表失败",
    canRead
  });

  const initialPage = Number(saved.page);
  if (Number.isSafeInteger(initialPage) && initialPage > 0) {
    pagination.currentPage = initialPage;
  }
  const initialSize = Number(saved.pageSize);
  if (Number.isInteger(initialSize) && initialSize > 0 && initialSize <= 100) {
    pagination.pageSize = initialSize;
  }

  const statusOptions = [
    { value: "", label: "全部（含历史）" },
    ...Object.keys(MEMBERSHIP_STATUS_LABEL).map(code => ({
      value: code,
      label: MEMBERSHIP_STATUS_LABEL[code]
    }))
  ];
  const typeOptions = [
    { value: "", label: "全部类型" },
    ...Object.keys(MEMBERSHIP_TYPE_LABEL).map(code => ({
      value: code,
      label: MEMBERSHIP_TYPE_LABEL[code]
    }))
  ];

  const columns: TableColumnList = [
    {
      label: "队员",
      prop: "member",
      minWidth: 160,
      align: "left",
      slot: "member"
    },
    {
      label: "组织",
      prop: "organization",
      minWidth: 180,
      align: "left",
      formatter: ({ organization, organizationId }) =>
        organization?.name ?? organizationId
    },
    {
      label: "类型",
      prop: "membershipType",
      minWidth: 90,
      slot: "membershipType"
    },
    { label: "状态", prop: "status", minWidth: 90, slot: "status" },
    {
      label: "起始",
      prop: "startedAt",
      width: 112,
      align: "left",
      formatter: ({ startedAt }) =>
        startedAt ? dayjs(startedAt).format("YYYY-MM-DD") : "—"
    },
    {
      label: "结束",
      prop: "endedAt",
      width: 112,
      align: "left",
      formatter: ({ endedAt }) =>
        endedAt ? dayjs(endedAt).format("YYYY-MM-DD") : "—"
    },
    {
      label: "原因",
      prop: "reason",
      minWidth: 150,
      align: "left",
      showOverflowTooltip: true,
      formatter: ({ reason }) => reason ?? "—"
    }
  ];

  function typeLabel(code: string) {
    return MEMBERSHIP_TYPE_LABEL[code] ?? code;
  }
  function statusMeta(code: string) {
    return {
      text: MEMBERSHIP_STATUS_LABEL[code] ?? code,
      type: MEMBERSHIP_STATUS_TAG[code] ?? ("info" as const)
    };
  }

  async function goMember(row: MembershipItem) {
    if (!canReadMember) return;
    await router.replace({
      force: true,
      state: {
        membershipListState: {
          keyword: keyword.value,
          status: statusFilter.value,
          membershipType: typeFilter.value,
          page: pagination.currentPage,
          pageSize: pagination.pageSize
        }
      }
    });
    if (route.name !== "SrvfMemberships") return;
    await router.push({
      name: "SrvfMemberCockpit",
      params: { id: row.memberId },
      query: { tab: "memberships" },
      state: { membershipListSource: true, selectedMembershipId: row.id }
    });
  }
  /** 跳归属体检页 */
  function goConflicts() {
    router.push("/srvf/org-hr/membership-conflicts");
  }

  return {
    canRead,
    canReadMember,
    loading,
    statusFilter,
    statusOptions,
    typeFilter,
    typeOptions,
    keyword,
    columns,
    dataList,
    pagination,
    typeLabel,
    statusMeta,
    onSearch,
    onFilterChange,
    goMember,
    goConflicts,
    handleSizeChange,
    handleCurrentChange
  };
}
