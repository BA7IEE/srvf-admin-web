import { http } from "@/utils/http";
import { createAdminClient } from "../../.generated/admin/client";
import type { ApiEnvelope, FetchRequest } from "../../.generated/shared/types";

export type {
  MemberPhoneChangeDto,
  MemberPhoneReviewResponseDto
} from "../../.generated/admin/types";

const client = createAdminClient(
  <T>({ method, path, body, query }: FetchRequest) => {
    if (method !== "POST" && method !== "DELETE")
      throw new Error("不支持的换号操作");
    return http.request<ApiEnvelope<T>>(
      method === "POST" ? "post" : "delete",
      path,
      {
        data: body,
        params: query
      }
    );
  }
);

export const phoneChange = {
  review: client.MemberLoginPhoneControllerReview,
  isolate: client.MemberLoginPhoneControllerIsolate,
  request: client.MemberLoginPhoneControllerRequestCode,
  confirm: client.MemberLoginPhoneControllerApply,
  clearWechat: client.UsersControllerClearUserWechat,
  clearWecom: client.UsersControllerClearUserWecom,
  stepUp(password: string) {
    return http.request<
      ApiEnvelope<{ stepUpToken: string; expiresAt: string }>
    >("post", "/api/auth/v1/step-up/password", {
      data: { action: "MEMBER_PHONE_CHANGE", password }
    });
  }
};
