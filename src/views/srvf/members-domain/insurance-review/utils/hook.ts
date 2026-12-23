import { recoverEmptyPage } from "@/srvf-kit/utils/page-reads";
import { ref, onBeforeUnmount } from "vue";
import { ElMessageBox } from "element-plus";
import { useSrvfList } from "@/srvf-kit";
import { message } from "@/utils/message";
import {
  hasPerms,
  recentSessionEpoch,
  isCurrentSessionEpoch
} from "@/utils/auth";
import {
  getInsuranceReviews,
  memberInsuranceBizErrorMessage,
  reviewMemberInsurance,
  type InsuranceRow,
  type InsuranceQuery,
  type ReviewMemberInsuranceBody
} from "@/api/srvf-member-insurance";
import { maskedPolicy, reviewable } from "./state";

export function useInsuranceReviews() {
  const canRead = hasPerms("member-insurance.read.other");
  const canReview = hasPerms("member-insurance.review.record");
  const status = ref<InsuranceQuery["reviewStatusCode"] | "">("pending");
  const reviewing = ref("");
  const session = recentSessionEpoch.value;
  let disposed = false;
  onBeforeUnmount(() => {
    disposed = true;
  });
  const active = () => !disposed && isCurrentSessionEpoch(session);
  const list = useSrvfList<InsuranceRow, InsuranceQuery>({
    canRead,
    fetch: getInsuranceReviews,
    clearRowsOnLoad: true,
    errorMessage: "保险审核列表加载失败",
    buildParams: () => (status.value ? { reviewStatusCode: status.value } : {}),
    onLoaded(items) {
      recoverEmptyPage(items, list.pagination, list.onSearch);
    }
  });
  const columns: TableColumnList = [
    {
      label: "队员",
      prop: "member",
      minWidth: 175,
      align: "left",
      slot: "member"
    },
    { label: "保险公司", prop: "insurerName", minWidth: 145 },
    {
      label: "保单号（已隐藏部分）",
      prop: "policyNumberMasked",
      minWidth: 170,
      formatter: row => maskedPolicy(row.policyNumberMasked)
    },
    {
      label: "起保日期",
      prop: "coverageStart",
      minWidth: 115,
      formatter: row => row.coverageStart?.slice(0, 10) || "—"
    },
    {
      label: "到期日期",
      prop: "coverageEnd",
      minWidth: 115,
      formatter: row => row.coverageEnd.slice(0, 10)
    },
    {
      label: "审核状态",
      prop: "reviewStatusCode",
      minWidth: 100,
      slot: "status"
    },
    ...(canReview
      ? [
          {
            label: "操作",
            fixed: "right" as const,
            width: 155,
            slot: "operation"
          }
        ]
      : [])
  ];

  async function review(
    row: InsuranceRow,
    decision: ReviewMemberInsuranceBody["decision"]
  ) {
    const ready = () =>
      active() &&
      canRead &&
      canReview &&
      !list.loading.value &&
      hasPerms("member-insurance.read.other") &&
      hasPerms("member-insurance.review.record") &&
      reviewable(row, list.dataList.value);
    if (reviewing.value || !ready()) return;
    reviewing.value = row.id;
    const action = decision === "verified" ? "核验通过" : "驳回";
    try {
      const confirmed = await ElMessageBox.confirm(
        "确认" +
          action +
          "「" +
          row.member.label +
          "」的保单？" +
          row.insurerName +
          " · " +
          maskedPolicy(row.policyNumberMasked) +
          "，到期日 " +
          row.coverageEnd.slice(0, 10) +
          "。",
        action + "保险",
        {
          confirmButtonText: "确定" + action,
          cancelButtonText: "返回",
          type: decision === "verified" ? "info" : "warning"
        }
      ).then(
        () => true,
        () => false
      );
      if (!confirmed || !active()) return;
      if (!ready()) {
        message("保单状态已变化，请重新核对", { type: "warning" });
        return;
      }
      try {
        const result = await reviewMemberInsurance(row.member.id, row.id, {
          decision,
          expectedVersion: row.version
        });
        if (!active()) return;
        if (
          result.code !== 0 ||
          result.data?.id !== row.id ||
          result.data.reviewStatusCode !== decision
        )
          throw Error("未收到确认结果，请刷新列表核对");
        message("已" + action, { type: "success" });
      } catch (error: unknown) {
        if (active())
          message(
            memberInsuranceBizErrorMessage(
              error,
              "未收到确认结果，请刷新列表核对"
            ),
            { type: "warning" }
          );
      }
      if (active()) await list.onSearch();
    } finally {
      reviewing.value = "";
    }
  }
  return { ...list, canRead, canReview, reviewing, status, columns, review };
}
