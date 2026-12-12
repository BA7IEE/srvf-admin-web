import type { ActivityMutationResult } from "@/api/srvf-activity";

type PublishReceipt = Pick<ActivityMutationResult, "code"> & {
  data?: Pick<ActivityMutationResult["data"], "id" | "statusCode"> | null;
};

export function publishReceiptMessage(
  activityId: string,
  receipt?: PublishReceipt | null
): { text: string; type: "success" | "warning" } {
  if (receipt?.code === 0 && receipt.data?.id === activityId) {
    if (receipt.data.statusCode === "draft") {
      return { text: "已提交发布审核，请等待审核结果。", type: "success" };
    }
    if (receipt.data.statusCode === "published") {
      return { text: "活动已发布。", type: "success" };
    }
  }
  return {
    text: "暂时无法确认发布状态，请刷新活动详情后核对。",
    type: "warning"
  };
}
