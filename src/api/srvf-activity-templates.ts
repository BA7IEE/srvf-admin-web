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
      throw new Error("不支持的活动操作");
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

// 部门草稿缺少成果选择时，仅使用后台已有的读写权限和版本检查。
export const departmentMetrics = {
  read: client.AdminActivityMetricSelectionControllerGet,
  save: client.AdminActivityMetricSelectionControllerSelect,
  options: client.AdminActivityMetricSetsControllerList
};
export type {
  AdminActivityMetricSelectionResponseDto as DepartmentMetric,
  AdminActivityMetricSetResponseDto as DepartmentMetricSet
} from "../../.generated/admin/types";
