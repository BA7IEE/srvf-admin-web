import { http } from "@/utils/http";
import { createAdminClient } from "../../.generated/admin/client";
import type { ApiEnvelope, FetchRequest } from "../../.generated/shared/types";

/** 报名 JSON 端点沿用后台现有认证、拦截器和错误处理。 */
export const registrationClient = createAdminClient(
  <T>({ method, path, query, body }: FetchRequest) => {
    const verb = method.toLowerCase();
    if (verb !== "get" && verb !== "post" && verb !== "patch") {
      throw new Error(`Unsupported registration HTTP method: ${method}`);
    }
    return http.request<ApiEnvelope<T>>(verb, path, {
      params: query,
      data: body
    });
  }
);
