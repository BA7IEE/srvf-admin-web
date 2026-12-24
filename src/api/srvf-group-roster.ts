import { http } from "@/utils/http";
import { createAdminClient } from "../../.generated/admin/client";
import type { ApiEnvelope, FetchRequest } from "../../.generated/shared/types";

export type {
  GroupRosterMemberDto,
  GroupRosterOptionDto
} from "../../.generated/admin/types";

const client = createAdminClient(<T>({ method, path, query }: FetchRequest) => {
  if (method !== "GET") throw new Error("小组名册只可查询");
  return http.request<ApiEnvelope<T>>("get", path, { params: query });
});

export const groupRoster = {
  options: client.GroupRosterControllerOptions,
  list: client.GroupRosterControllerList
};
