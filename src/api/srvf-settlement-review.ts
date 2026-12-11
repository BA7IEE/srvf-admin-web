import type { AxiosError } from "axios";
import { http } from "@/utils/http";
import { createAdminClient } from "../../.generated/admin/client";
import type { ApiEnvelope, FetchRequest } from "../../.generated/shared/types";

export const settlementReviewClient = createAdminClient(
  <T>({ method, path, query, body }: FetchRequest) => {
    if (method !== "GET" && method !== "POST")
      throw new Error(`Unsupported settlement HTTP method: ${method}`);
    return http.request<ApiEnvelope<T>>(
      method === "GET" ? "get" : "post",
      path,
      {
        params: query,
        data: body
      }
    );
  }
);

export function settlementDecisionMayHaveSucceeded(error: unknown): boolean {
  const status = (error as AxiosError)?.response?.status;
  return status === undefined || status >= 500;
}
