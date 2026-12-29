import { globalAllowed } from "../../menu-access";
import { hasPerms } from "@/utils/auth";
import { settlementReadPermission } from "../settlement-review/state";

export const APPROVALS_PATH = "/srvf/workbench/approvals";

const approvalQueues = [
  {
    task: "registrations",
    label: "待审报名",
    permission: "activity-registration.read.record",
    kind: "registrations",
    status: "pending"
  },
  {
    task: "publish",
    label: "活动发布审核",
    permission: "activity-review.read.request",
    kind: "publish",
    status: "pending"
  },
  {
    task: "settlements",
    label: "活动结算审核",
    permission: settlementReadPermission,
    kind: "settlements"
  }
] as const;

export type ApprovalTask = (typeof approvalQueues)[number]["task"];

export function visibleApprovalQueues() {
  return approvalQueues.filter(queue =>
    queue.task === "settlements"
      ? globalAllowed(queue.permission)
      : hasPerms(queue.permission)
  );
}
