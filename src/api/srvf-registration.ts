import { businessMessage, missingProfileHint } from "@/api/srvf-error";
import { http } from "@/utils/http";
import { activityBizErrorMessage } from "@/api/srvf-activity";

import { registrationClient } from "./srvf-registration-client";
import { createAdminClient } from "../../.generated/admin/client";
import type {
  ActivityRegistrationListItemDto,
  BulkReviewFailureDto,
  BulkReviewRegistrationsResponseDto
} from "../../.generated/admin/types";
import type {
  ApiEnvelope,
  RegistrationAttachmentDto
} from "../../.generated/shared/types";

export type RegistrationItem = ActivityRegistrationListItemDto;
export type RegistrationListResult = Awaited<
  ReturnType<typeof registrationClient.ActivityRegistrationsAdminControllerList>
>;
export type BulkReviewRegistrationsResult = BulkReviewRegistrationsResponseDto;

export const getActivityRegistrations =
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

type ExportQuery = NonNullable<
  Parameters<
    typeof registrationClient.ActivityRegistrationsAdminControllerExportRegistrations
  >[1]
>;
export type RegistrationExportScope = NonNullable<ExportQuery["scope"]>;

/** 下载仍走生成客户端的路径和查询参数。文件流没有 JSON 信封，必须核验实际响应。 */
export async function exportRegistrations(
  activityId: string,
  scope: RegistrationExportScope,
  signal: AbortSignal
): Promise<Blob> {
  const client = createAdminClient(({ method, path, query }) => {
    if (method !== "GET") throw new Error("不支持的下载方式");
    return http.request("get", path, {
      params: query,
      responseType: "blob",
      signal
    });
  });
  const file: unknown =
    await client.ActivityRegistrationsAdminControllerExportRegistrations(
      encodeURIComponent(activityId),
      { scope }
    );
  // 网关错误也可能是 HTTP 200，或被标成 CSV。仅检查表头开头，不读取整份名单。
  if (
    !(file instanceof Blob) ||
    file.type.split(";")[0].trim().toLowerCase() !== "text/csv" ||
    !(await file.slice(0, 32).text()).startsWith("registration_id,")
  )
    throw new Error("未收到报名名单");
  return file;
}

/* ----------------------------- 报名审核错误码 → 人话 ----------------------------- */

export const REGISTRATION_APPROVAL_HINT =
  "抽签或资格排序活动的场次和岗位，以分配结果为准。";

const allocationApprovalHint =
  "这条报名暂时无法审核。请核对报名记录中的场次和岗位信息。";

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
 *   21038 仍用于缺少当前流程所需报名信息的记录，不能据此推断报名已有分配候选。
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
  const missing = missingProfileHint(code, data?.message);
  if (missing) return missing;
  if (code === 21030) return "报名状态有变化，请核对最新结果";
  if (code === 21033) return "已有考勤记录，无法取消报名，请先核对考勤";
  if (code === 21035) return "这个活动按岗位报名，必须先选岗位";
  if (code === 17030) return "该队员已停用，停用的队员不能报名，也不能通过审核";
  if (code === 21038 && approve) return allocationApprovalHint;
  if (code === 21038)
    return "这场活动需要队员本人从手机端选择场次、岗位并填写报名资料";
  if (code === 21040)
    return "该队员不符合报名要求，请核对等级、证书和保险等条件";
  if (code === 21041) return "无法确认报名资格，请联系活动负责人核对报名条件";
  if (code === 26030)
    return "该队员的保险未覆盖活动日期，请先到队员档案的保险页核对";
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
  const missing = missingProfileHint(failure.code, failure.message);
  if (missing) return missing;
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
      return "请队员从手机端提交报名";
    case 21040:
      return "不符合活动报名条件，请核对资格";
    case 21041:
      return "请联系负责人核对报名条件";
    case 26030:
      return "无覆盖活动日期的有效保险";
    case 30100:
      return "没有该操作的权限";
    default:
      // 批量失败和单条失败使用同一套中文提示。
      return businessMessage(
        failure.code,
        failure.message,
        "未能处理这条报名，请刷新核对"
      );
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
