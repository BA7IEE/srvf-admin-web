import { http } from "@/utils/http";
import { createAdminClient } from "../../.generated/admin/client";
import type { ApiEnvelope, FetchRequest } from "../../.generated/shared/types";

// 只保存这次撤回响应的判定依据，不把预检、续期或后续查单的错误算作撤回回执。
export class WithdrawalResponseError extends Error {
  constructor(
    readonly status: number,
    readonly code: unknown,
    readonly hasResult: boolean
  ) {
    super("无法确认本次撤回结果");
  }
}

const client = createAdminClient(
  <T>({ method, path, query, body }: FetchRequest) => {
    if (method === "GET")
      return http.request<ApiEnvelope<T>>("get", path, { params: query });
    if (method !== "POST") throw Error("不支持的申请操作");
    // 仅此写操作自行核对原始响应，避免 401 触发自动重发。
    // 请求仍走正常的登录校验。后续只读核对沿用原有续期机制。
    return http.request<ApiEnvelope<T>>(
      "post",
      path,
      { data: body },
      {
        validateStatus: status =>
          [401, 403, 404, 409].includes(status) ||
          (status >= 200 && status < 300),
        beforeResponseCallback({ status, data }) {
          if (status !== 200 || data?.code !== 0)
            throw new WithdrawalResponseError(
              status,
              data?.code,
              data?.data != null
            );
        }
      }
    );
  }
);

export const getMySubmittedRequests = (page: number, pageSize: number) =>
  client.AdminMyActivityPublishReviewsControllerPending({ page, pageSize });

export const withdrawMySubmittedRequest = (
  reviewId: string,
  activityId: string
) =>
  client.AdminMyActivityPublishReviewsControllerWithdraw(
    encodeURIComponent(reviewId),
    {
      activityId
    }
  );
