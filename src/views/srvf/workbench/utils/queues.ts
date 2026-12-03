import { hasPerms } from "@/utils/auth";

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
    task: "attendance-first",
    label: "历史考勤待一级审核",
    permission: "attendance.read.sheet",
    kind: "attendances",
    status: "pending"
  },
  {
    task: "attendance-final",
    label: "历史考勤待终审",
    permission: "attendance.read.sheet",
    kind: "attendances",
    status: "pending_final_review"
  },
  {
    task: "publish",
    label: "活动发布审核",
    permission: "activity-review.read.request",
    kind: "publish",
    status: "pending"
  }
] as const;

export type ApprovalTask = (typeof approvalQueues)[number]["task"];

export function visibleApprovalQueues() {
  return approvalQueues.filter(queue => hasPerms(queue.permission));
}
