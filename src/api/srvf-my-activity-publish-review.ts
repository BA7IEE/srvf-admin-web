import { http } from "@/utils/http";
import { createAdminClient } from "../../.generated/admin/client";
import type { ApiEnvelope, FetchRequest } from "../../.generated/shared/types";

class WithdrawalResponseError extends Error {
  constructor(readonly response: { status: number }) {
    super("无法确认本次撤回结果");
  }
}

const client = createAdminClient(
  <T>({ method, path, query, body }: FetchRequest) => {
    if (method === "GET")
      return http.request<ApiEnvelope<T>>("get", path, { params: query });
    if (method !== "POST") throw Error("不支持的申请操作");
    // 仅此写操作将 401 直接交给业务判为拒绝，避免续期成功后自动重发。
    // 请求仍走正常的登录校验。后续只读核对沿用原有续期机制。
    return http.request<ApiEnvelope<T>>(
      "post",
      path,
      { data: body },
      {
        validateStatus: status =>
          status === 401 || (status >= 200 && status < 300),
        beforeResponseCallback({ status }) {
          if (status !== 200) throw new WithdrawalResponseError({ status });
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
