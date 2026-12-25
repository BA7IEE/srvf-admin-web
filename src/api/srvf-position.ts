import { http } from "@/utils/http";
import { organizationClient } from "./srvf-organization-client";
import type {
  CreatePositionDto,
  PositionOptionItemDto,
  PositionResponseDto,
  UpdatePositionDto
} from "../../.generated/admin/types";

type Envelope<T> = { code: number; message: string; data: T };
type PageResult<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export type PolicyStatus = "ACTIVE" | "INACTIVE";
export type PositionCategory = PositionResponseDto["categoryCode"];
export type PositionItem = PositionResponseDto;

export type PositionListQuery = {
  page?: number;
  pageSize?: number;
  categoryCode?: PositionCategory;
  status?: PolicyStatus;
};
export type PositionListResult = Envelope<PageResult<PositionItem>>;

/** 职务定义分页列表 `GET /api/admin/v1/positions`（rbac: `position.read.definition`） */
export const getPositions = (
  params?: PositionListQuery
): Promise<PositionListResult> =>
  organizationClient.PositionsControllerList(params);

export type CreatePositionBody = CreatePositionDto;
export type UpdatePositionBody = UpdatePositionDto;
export type PositionMutationResult = Envelope<PositionItem>;

export const createPosition = organizationClient.PositionsControllerCreate;
export const updatePosition = organizationClient.PositionsControllerUpdate;

/** 软删职务定义 `DELETE /api/admin/v1/positions/{id}`（rbac: `position.delete.definition`；被职务规则引用时后端拒绝） */
export const deletePosition = (id: string) =>
  http.request<void>("delete", `/api/admin/v1/positions/${id}`);

/** 职务规则（后端 PositionRuleResponseDto；字段以 /api/docs-json 为准） */
export type PositionRuleItem = {
  id: string;
  nodeTypeCode: string;
  positionId: string;
  required: boolean;
  minCount: number | null;
  maxCount: number | null;
  requireMembership: boolean;
  allowConcurrent: boolean;
  status: PolicyStatus;
  createdAt: string;
  updatedAt: string;
};

export type PositionRuleListQuery = {
  page?: number;
  pageSize?: number;
  nodeTypeCode?: string;
  positionId?: string;
  status?: PolicyStatus;
};
export type PositionRuleListResult = Envelope<PageResult<PositionRuleItem>>;

/** 职务规则分页列表 `GET /api/admin/v1/position-rules`（rbac: `position-rule.read.record`） */
export const getPositionRules = (params?: PositionRuleListQuery) =>
  http.request<PositionRuleListResult>("get", "/api/admin/v1/position-rules", {
    params
  });

export type CreatePositionRuleBody = {
  nodeTypeCode: string;
  positionId: string;
  required?: boolean;
  minCount?: number | null;
  maxCount?: number | null;
  requireMembership?: boolean;
  allowConcurrent?: boolean;
  status?: PolicyStatus;
};

/** 更新职务规则；后端 PATCH 白名单不含 nodeTypeCode / positionId，唯一键创建后不可改。 */
export type UpdatePositionRuleBody = {
  required?: boolean;
  minCount?: number | null;
  maxCount?: number | null;
  requireMembership?: boolean;
  allowConcurrent?: boolean;
  status?: PolicyStatus;
};

export type PositionRuleMutationResult = Envelope<PositionRuleItem>;

/** 创建职务规则 `POST /api/admin/v1/position-rules`（rbac: `position-rule.create.record`） */
export const createPositionRule = (body: CreatePositionRuleBody) =>
  http.request<PositionRuleMutationResult>(
    "post",
    "/api/admin/v1/position-rules",
    { data: body }
  );

/** 更新职务规则 `PATCH /api/admin/v1/position-rules/{id}`（rbac: `position-rule.update.record`） */
export const updatePositionRule = (id: string, body: UpdatePositionRuleBody) =>
  http.request<PositionRuleMutationResult>(
    "patch",
    `/api/admin/v1/position-rules/${id}`,
    { data: body }
  );

/** 软删职务规则 `DELETE /api/admin/v1/position-rules/{id}`（rbac: `position-rule.delete.record`） */
export const deletePositionRule = (id: string) =>
  http.request<void>("delete", `/api/admin/v1/position-rules/${id}`);

/* -------- 职务选择器（v0.36 F1 新增;fork 打包早于此,移植时补) -------- */

/** 选择器项（后端 `PositionOptionItemDto`） */
export type PositionOptionItem = PositionOptionItemDto;

/** 选择器按具体组织过滤，结果数上限 100。 */
export const getPositionOptions = organizationClient.PositionsControllerOptions;

/** 职务类别文案与后端闭集保持同步。 */
export const POSITION_CATEGORY_LABEL: Record<string, string> = {
  LEADER: "正职",
  DEPUTY: "副职",
  STAFF: "干事",
  TECHNICAL: "专业技术"
} satisfies Record<PositionCategory, string>;
