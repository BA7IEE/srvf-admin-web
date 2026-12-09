import { registrationClient } from "./srvf-registration-client";
import type { AdminRegistrationListItemDto } from "../../.generated/admin/types";
import type { ApiEnvelope, PageResult } from "../../.generated/shared/types";

export type AdminRegistrationItem = AdminRegistrationListItemDto;
type AdminRegistrationListResult = ApiEnvelope<
  PageResult<AdminRegistrationItem>
>;

/** 审批工作台跨活动横扫；每行携带审批所需的 activityId。 */
export const getAllRegistrations: (
  ...args: Parameters<
    typeof registrationClient.AdminRegistrationsControllerListAll
  >
) => Promise<AdminRegistrationListResult> =
  registrationClient.AdminRegistrationsControllerListAll;
