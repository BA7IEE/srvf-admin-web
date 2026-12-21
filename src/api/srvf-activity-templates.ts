import { http } from "@/utils/http";
import { createAdminClient } from "../../.generated/admin/client";
import type { ApiEnvelope, FetchRequest } from "../../.generated/shared/types";

export type {
  AdminActivityAuthoringOptionDto as ActivityOption,
  AdminActivityTemplateDefinitionV3Dto as SingleTemplateDefinition,
  AdminActivityTemplateVersionSummaryDto as TemplateSummary,
  AdminActivityTemplateVersionResponseDto as TemplateDetails,
  AdminActivityTemplateVersionCommandResultDto as TemplateReceipt,
  AdminCreateActivityTemplateVersionDto as NewTemplate,
  AdminCreateDirectActivityDto,
  AdminTemplateEditorOptionsDto as TemplateOptions
} from "../../.generated/admin/types";

const client = createAdminClient(
  <T>({ method, path, query, body }: FetchRequest) => {
    const verb = method.toLowerCase();
    if (verb !== "get" && verb !== "post" && verb !== "put")
      throw new Error("不支持的活动模板操作");
    return http.request<ApiEnvelope<T>>(verb, path, {
      params: query,
      data: body
    });
  }
);

export const getActivityTypes =
  client.AdminSimpleActivitiesControllerActivityTypes;
export const createDirectActivity =
  client.AdminSimpleActivitiesControllerCreateDirect;
export const templatesApi = {
  options: client.AdminActivityTemplateVersionsControllerEditorOptions,
  list: client.AdminActivityTemplateVersionsControllerList,
  read: client.AdminActivityTemplateVersionsControllerGet,
  create: client.AdminActivityTemplateVersionsControllerCreate,
  save: client.AdminActivityTemplateVersionsControllerUpdate,
  activate: client.AdminActivityTemplateVersionsControllerActivate,
  retire: client.AdminActivityTemplateVersionsControllerRetire
};
