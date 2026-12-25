import { http } from "@/utils/http";
import { createAdminClient } from "../../.generated/admin/client";
import type { ApiEnvelope, FetchRequest } from "../../.generated/shared/types";

/** 组织、职务共用后端生成的请求定义，保留后台登录态与统一错误处理。 */
export const organizationClient = createAdminClient(
  <T>({ method, path, query, body }: FetchRequest) => {
    const verb = method.toLowerCase();
    if (verb !== "get" && verb !== "post" && verb !== "patch")
      throw new Error("不支持的组织或职务操作");
    return http.request<ApiEnvelope<T>>(verb, path, {
      params: query,
      data: body
    });
  }
);
