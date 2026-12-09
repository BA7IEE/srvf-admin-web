import { http } from "@/utils/http";
import { activityBizErrorMessage } from "@/api/srvf-activity";

import { registrationClient } from "./srvf-registration-client";
import type {
  ActivityRegistrationListItemDto,
  BulkReviewFailureDto,
  BulkReviewRegistrationsResponseDto
} from "../../.generated/admin/types";
import type {
  ApiEnvelope,
  PageResult,
  RegistrationAttachmentDto
} from "../../.generated/shared/types";

export type RegistrationItem = ActivityRegistrationListItemDto;
export type RegistrationListResult = ApiEnvelope<
  PageResult<ActivityRegistrationListItemDto>
>;
export type BulkReviewRegistrationsResult = BulkReviewRegistrationsResponseDto;

export const getActivityRegistrations: (
  ...args: Parameters<
    typeof registrationClient.ActivityRegistrationsAdminControllerList
  >
) => Promise<RegistrationListResult> =
  registrationClient.ActivityRegistrationsAdminControllerList;

export const approveRegistration =
  registrationClient.ActivityRegistrationsAdminControllerApprove;
export const rejectRegistration =
  registrationClient.ActivityRegistrationsAdminControllerReject;
export const cancelRegistration =
  registrationClient.ActivityRegistrationsAdminControllerCancel;
export const createRegistration =
  registrationClient.ActivityRegistrationsAdminControllerCreate;
export const reopenRegistration =
  registrationClient.ActivityRegistrationsAdminControllerReopen;

/** 后端单次批量审批的 id 上限（1~100，去重）。 */
export const REGISTRATION_BULK_MAX = 100;

/** 逐条独立事务；即使 HTTP 200 也须逐条检查 failed。 */
export const bulkApproveRegistrations =
  registrationClient.ActivityRegistrationsAdminControllerBulkApprove;
export const bulkRejectRegistrations =
  registrationClient.ActivityRegistrationsAdminControllerBulkReject;

/** 导出范围（后端 Q-A6：默认 `pass`,可选 `all`；XLSX 不支持 → 后端 400）。 */
export type RegistrationExportScope = "pass" | "all";

/**
 * 报名名单 CSV 导出 `GET /api/admin/v1/activities/{activityId}/registrations/export`
 * （rbac: `activity-registration.read.record`）。
 * 返 CSV 文本(`responseType: blob`,响应拦截透传 `response.data` 为 Blob,不触 auth http 主线)。
 * 省略 scope = 后端默认 pass（仅通过名单）；scope=all = 全部状态。
 */
export const exportRegistrations = (
  activityId: string,
  scope?: RegistrationExportScope
) =>
  http.request<Blob>(
    "get",
    `/api/admin/v1/activities/${activityId}/registrations/export`,
    { params: scope ? { scope } : {}, responseType: "blob" }
  );

/* ----------------------------- 报名审核错误码 → 人话 ----------------------------- */

const allocationApprovalHint =
  "后台不能直接通过（21038）。已有场次报名的，请办理资格排序或抽签分配，无需重新报名；旧报名缺少场次信息的，请走 App 报名主链。";

/**
 * 报名审核失败的专用文案。码源 = 后端 `biz-code.constant.ts` + handoff §2.1：
 * - 21030 `ACTIVITY_REGISTRATION_STATUS_INVALID`：报名状态不允许——v0.44 起并发审批
 *   只有一个赢家，输家就落在这里（UX 十条第 5 条：说「已被他人处理」并刷新，不静默重试）
 * - 20126 / 20124：活动本身不允许再通过报名（草稿 / 已取消·已完结·已结束）——
 *   由 `activityBizErrorMessage` 统一翻译，两处文案不各写一份
 * - 21038 / 21040 / 21041：活动 v1.1 报名主链与资格 runtime 的三个终止码（后端
 *   `ACTIVITY_REGISTRATION_V11_FLOW_REQUIRED` / `ACTIVITY_QUALIFICATION_NOT_MET` /
 *   `ACTIVITY_QUALIFICATION_CONFIGURATION_INVALID`）。三者**都是 409 且零写**——
 *   ⚠️ UI 不得自动重试，也不得把它们当成「参数填错了」引导用户改表单重来。
 *   21038 当前**没有后台替代入口**（后端也没给可判定字段让前端提前灰掉按钮，已登记
 *   v066 蓝图 Q3-1 等后端答复），所以文案只能是解释性的，不给可点路径。
 * - 26030 `INSURANCE_REQUIRED`：活动要求保险而队员无覆盖活动日期的有效保险。
 *   ⚠️ 后端明确不得手选历史证据，所以文案指向队员档案而**不是**在这里做凭证选择器。
 */
export function registrationReviewErrorMessage(
  error: unknown,
  fallback: string,
  approve = false
): string {
  const data = (
    error as { response?: { data?: { code?: unknown; message?: string } } }
  )?.response?.data;
  const code = Number(data?.code);
  if (code === 21030)
    return "这条报名刚被其他人处理过（21030），当前状态已经变了；列表已刷新，请按最新状态再决定";
  if (code === 21033)
    return "这条报名已经有考勤记录了，不能取消（21033）：如确需撤销，请先到「考勤」页签把对应的考勤记录删掉";
  if (code === 21035) return "这个活动按岗位报名，必须先选岗位（21035）";
  if (code === 17030)
    return "该队员已停用（17030）：停用的队员不能报名，也不能通过审核";
  if (code === 21038 && approve) return allocationApprovalHint;
  if (code === 21038)
    return "这个活动只能由队员自己在 App 里报名（21038）：它启用了新版报名主链（有场次 / 报名表 / 岗位资格规则），后台没有代报名和代审批的通路，请引导队员自行提交";
  if (code === 21040)
    return "这名队员不满足该活动的资格条件（21040）：这不是填错了，改参数重试没用；需要先把等级 / 证书 / 保险等事实补齐再来";
  if (code === 21041)
    return "活动的资格规则配置有问题，系统无法安全判定（21041）：这不是操作问题，请联系运营检查该活动的资格规则配置";
  if (code === 26030)
    return "该活动要求保险，这名队员当前没有覆盖活动日期的有效保险（26030）：请先到队员档案的「保险」页签处理，不要在这里挑选历史凭证";
  return activityBizErrorMessage(error, fallback);
}

/**
 * 批量审批里单条失败的 BizCode → 人话（结果对话框逐行用）。
 * 与单条审批共用一套码义，这里只是换成不带「列表已刷新」这类整页话术的短句。
 */
export function bulkFailureText(
  failure: BulkReviewFailureDto,
  approve = false
): string {
  switch (failure.code) {
    case 21001:
      return "这条报名不存在（可能刚被删除）";
    case 21030:
      return "状态已变（可能已被他人处理）";
    case 21033:
      return "已有考勤记录";
    case 17030:
      return "队员已停用";
    case 20124:
      return "活动已取消 / 已完结 / 已结束，不能再通过";
    case 20126:
      return "活动还是草稿，需先发布";
    case 21038:
      if (approve) return allocationApprovalHint;
      return "该活动只能由队员在 App 自行报名，后台无代批通路";
    case 21040:
      return "不满足活动资格条件（重试无用）";
    case 21041:
      return "活动资格规则配置有问题，需运营检查";
    case 26030:
      return "无覆盖活动日期的有效保险";
    case 30100:
      return "没有该操作的权限";
    default:
      // 后端已给安全提示,拿不到映射时直出它比显示裸码强
      return failure.message || `失败（${failure.code}）`;
  }
}

export type RegistrationAttachment = RegistrationAttachmentDto;

function registrationAttachmentPath(
  activityId: string,
  registrationId: string
) {
  return (
    "/api/admin/v1/activities/" +
    encodeURIComponent(activityId) +
    "/registrations/" +
    encodeURIComponent(registrationId) +
    "/attachments"
  );
}

export const listRegistrationAttachments = (
  activityId: string,
  registrationId: string,
  signal: AbortSignal
) =>
  http.request<ApiEnvelope<RegistrationAttachment[]>>(
    "get",
    registrationAttachmentPath(activityId, registrationId),
    { signal }
  );

export const downloadRegistrationAttachment = (
  activityId: string,
  registrationId: string,
  answerId: string,
  signal: AbortSignal
) =>
  http.request<Blob>(
    "get",
    registrationAttachmentPath(activityId, registrationId) +
      "/" +
      encodeURIComponent(answerId) +
      "/download",
    { responseType: "blob", signal }
  );
