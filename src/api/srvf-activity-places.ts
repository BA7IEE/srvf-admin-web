import { http } from "@/utils/http";
import { createAdminClient } from "../../.generated/admin/client";
import type { ApiEnvelope, FetchRequest } from "../../.generated/shared/types";

export const activityPlaceClient = createAdminClient(
  <T>({ method, path, body }: FetchRequest) => {
    const verb = method.toLowerCase();
    if (verb !== "get" && verb !== "post" && verb !== "delete")
      throw new Error("不支持的常用地点操作");
    return http.request<ApiEnvelope<T>>(verb, path, { data: body });
  }
);
export type { AdminSavedActivityPlaceDto } from "../../.generated/admin/types";
