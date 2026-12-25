import { http } from "@/utils/http";
import { createAdminClient } from "../../.generated/admin/client";
import type { ApiEnvelope, FetchRequest } from "../../.generated/shared/types";

export type {
  GroupRosterMemberDto,
  GroupRosterOptionDto,
  SupervisedRosterMemberDto,
  SupervisedRosterOptionDto
} from "../../.generated/admin/types";

const client = createAdminClient(
  <T>({ method, path, query, body }: FetchRequest) => {
    if (method === "GET") {
      return http.request<ApiEnvelope<T>>("get", path, { params: query });
    }
    if (method === "POST" && path.endsWith("/contact")) {
      return http.request<ApiEnvelope<T>>("post", path, { data: body });
    }
    throw new Error("不支持的名册操作");
  }
);

export const groupRoster = {
  options: client.GroupRosterControllerOptions,
  list: client.GroupRosterControllerList,
  contact: client.GroupRosterControllerContact
};

export const supervisedRoster = {
  options: client.SupervisedRosterControllerOptions,
  list: client.SupervisedRosterControllerList,
  contact: client.SupervisedRosterControllerContact
};
