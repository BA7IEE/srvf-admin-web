import { http } from "@/utils/http";
import { isCurrentSessionEpoch, recentSessionEpoch } from "@/utils/auth";
import { useUserStoreHook } from "@/store/modules/user";
import { getAdminMe } from "./user";
import {
  activityScopes,
  canOpenActivity,
  readActivityPage,
  verifiedStatus,
  wasPublished
} from "./srvf-activity-scope";
import { bizErrorMessage } from "@/api/srvf-error";

export type ActivityMarkdownContent = { format: "markdown"; body: string };
export type ActivityRegistrationMode =
  | "open_apply"
  | "invitation_only"
  | "admin_only"
  | "paused";
export type ActivityVisibility = "internal" | "department" | "invitation";

type Envelope<T> = { code: number; message: string; data: T };
type PageResult<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

/** 活动列表项（后端 `ActivityListItemDto`）。字段以 `/api/docs-json` 为准，勿前端臆造。 */
export type ActivityItem = {
  id: string;
  title: string;
  activityTypeCode: string;
  organizationId: string;
  startAt: string;
  endAt: string;
  location: string;
  isOnline: boolean;
  locationSupplement: string | null;
  description: string | null;
  capacity: number | null;
  genderRequirementCode: string | null;
  registrationDeadline: string | null;
  statusCode: string;
  /**
   * 按当前时间派生的阶段(后端算,前端直读不自算)。
   * 与 `statusCode` 是**两根轴**:`statusCode` 是生命周期(draft/published/completed/cancelled),
   * `phase` 只讲时间(活动还没开始 / 正在进行 / 已经结束)。判断「该提醒去完结了」用 `phase === "ended"`。
   */
  phase: "upcoming" | "ongoing" | "ended";
  isPublicRegistration: boolean;
  visibilityCode: ActivityVisibility | null;
  requiresInsurance: boolean;
  coverImageUrl: string | null;
  locationLongitude: string | null;
  locationLatitude: string | null;
  createdAt: string;
  updatedAt: string;
  /** 报名人数（仅 includeStats=true 时返回） */
  registrationCount?: number;
};

export type ActivityListQuery = {
  page?: number;
  pageSize?: number;
  statusCode?: string;
  activityTypeCode?: string;
  organizationId?: string;
  isPublicRegistration?: boolean;
  q?: string;
  /** 起始时间过滤（ISO 8601，含） */
  dateFrom?: string;
  /** 截止时间过滤（ISO 8601，含） */
  dateTo?: string;
  includeDescendants?: boolean;
  initiatedByMe?: boolean;
  /** true 时列表项附带 registrationCount */
  includeStats?: boolean;
  /** 纳入可见的已归档活动；不改变组织范围及 USER 状态白名单。 */
  includeArchived?: boolean;
};
export type ActivityListResult = Envelope<PageResult<ActivityItem>>;

/**
 * 活动分页列表 `GET /api/admin/v1/activities`。
 * 该端点仅需登录，后端按组织授权范围过滤，无授权时只列本人发起的活动。
 * USER 仍只见 published/completed。前端不另设 hasPerms 读码门。
 */
export function getActivities(query: ActivityListQuery = {}) {
  const epoch = recentSessionEpoch.value;
  return readActivityPage(
    query,
    useUserStoreHook().roles.includes("USER"),
    params =>
      http.request<ActivityListResult>("get", "/api/admin/v1/activities", {
        params
      }),
    () => isCurrentSessionEpoch(epoch)
  );
}

/** 选择器项（后端 `ActivityOptionItemDto`）。 */
export type ActivityOptionItem = {
  id: string;
  label: string;
  startAt: string;
  statusCode: string;
};

/**
 * 活动选择器投影 `GET /api/admin/v1/activities/options`，数据范围和状态限制与列表一致。
 * q 模糊命中 title，limit 上限为 100。
 */
export async function getActivityOptions(
  params: {
    q?: string;
    statusCode?: string;
    organizationId?: string;
    includeDescendants?: boolean;
    initiatedByMe?: boolean;
    limit?: number;
  } = {}
) {
  const epoch = recentSessionEpoch.value;
  const restricted = useUserStoreHook().roles.includes("USER");
  const scopes = activityScopes(params.statusCode, restricted);
  const groups = await Promise.all(
    scopes.map(async scope => {
      const { code, data } = await http.request<
        Envelope<{ items: ActivityOptionItem[] }>
      >("get", "/api/admin/v1/activities/options", {
        params: { ...params, ...scope }
      });
      if (
        code !== 0 ||
        !Array.isArray(data?.items) ||
        data.items.some(
          row => !row?.id || !verifiedStatus(row, scope.statusCode, restricted)
        )
      )
        throw new Error("活动范围已改变，请重新查询");
      return data.items;
    })
  );
  if (!isCurrentSessionEpoch(epoch)) throw new Error("登录信息已改变");
  const items = groups
    .flat()
    .sort((a, b) => b.startAt.localeCompare(a.startAt))
    .slice(0, params.limit ?? 20);
  return { code: 0, message: "ok", data: { items } };
}

/**
 * 活动详情（后端 `ActivityResponseDto`，列表项的超集）。字段以 `/api/docs-json` 为准，勿前端臆造。
 * 在列表项基础上多出：报名补充说明 + 发布/取消审计字段 + 报名表/相册/正文 Json（本轮头部仅用基础字段）。
 */
export type ActivityDetail = ActivityItem & {
  initiatorMemberId: string | null;
  gradeCodes?: string[];
  /** 后端活动详情提供的已授权类型名称。 */
  activityTypeDisplayName?: string | null;
  /** 报名补充说明（可空；≤ 500） */
  registrationNotes: string | null;
  /** 发布人 User.id（发布前为 null） */
  publishedBy: string | null;
  /** 发布时间（发布前为 null） */
  publishedAt: string | null;
  /** 取消人 User.id（取消前为 null） */
  cancelledBy: string | null;
  /** 取消时间（取消前为 null） */
  cancelledAt: string | null;
  /** 取消原因（取消前为 null） */
  cancelReason: string | null;
  /** 报名表自定义字段 schema（Json；后端不做嵌套校验） */
  registrationSchema: Record<string, unknown> | null;
  /** 相册图片 URL 数组（Json） */
  galleryImageUrls: string[] | null;
  editableGalleryAttachmentIds?: string[];
  editableCoverAttachmentId?: string | null;
  /** 正文内容（Json；前端约定结构，后端不解析） */
  content: Record<string, unknown> | null;
  registrationModeCode: ActivityRegistrationMode | null;
  defaultLocationRequired: boolean | null;
  defaultCheckInRadiusMeters: number | null;
};
export type ActivityDetailResult = Envelope<ActivityDetail>;

/**
 * 活动详情 `GET /api/admin/v1/activities/{id}`。
 * 与列表同为 **`[auth]`-only（仅需登录，无 RBAC 读码）**;可见性由后端按角色强制
 * （Q-A7：USER 仅可见 published/completed，其余 → 404）。前端不另设 hasPerms 码门。
 */
export async function getActivity(id: string) {
  const epoch = recentSessionEpoch.value;
  const result = await http.request<ActivityDetailResult>(
    "get",
    `/api/admin/v1/activities/${encodeURIComponent(id)}`
  );
  if (
    !isCurrentSessionEpoch(epoch) ||
    result.code !== 0 ||
    result.data?.id !== id
  )
    throw new Error("无法核实当前活动");
  if (!wasPublished(result.data)) {
    const me = await getAdminMe();
    if (
      !isCurrentSessionEpoch(epoch) ||
      me.code !== 0 ||
      !me.data?.userId ||
      !canOpenActivity(result.data, id, me.data.memberId)
    )
      throw new ActivityScopeError();
  }
  return result;
}

export class ActivityScopeError extends Error {
  constructor() {
    super("无法核实归属，请返回列表或联系管理员核对账号。");
  }
}

/* ----------------------------- 活动 写操作 ----------------------------- */

/** 创建活动后进入草稿状态。 */
export type CreateActivityBody = {
  /** 活动标题（必填；≤ 100） */
  title: string;
  /** 活动类型字典 code（必填；≤ 64；typeCode=activity_type） */
  activityTypeCode: string;
  /** 承办组织节点 Organization.id（必填；≤ 64；不允许根节点） */
  organizationId: string;
  /** 开始时间（必填；ISO 8601） */
  startAt: string;
  /** 结束时间（必填；ISO 8601；必须晚于 startAt） */
  endAt: string;
  /** 活动地点（必填；≤ 200） */
  location: string;
  isOnline?: boolean;
  locationSupplement?: string;
  /** 短说明（可选；≤ 500） */
  description?: string;
  /** 名额上限（可选；不传 = 不限名额；≥ 1） */
  capacity?: number | null;
  /** 性别限制字典 code（可选；≤ 64；typeCode=gender_requirement） */
  genderRequirementCode?: string | null;
  gradeCodes?: string[];
  /** 报名截止时间（可选；ISO 8601） */
  registrationDeadline?: string | null;
  /** 报名补充说明（可选；≤ 500） */
  registrationNotes?: string;
  /** 是否公开报名（可选；后端默认 true） */
  isPublicRegistration?: boolean;
  /** 是否要求保险（可选；后端默认 false） */
  requiresInsurance?: boolean;
  allocationModeCode: "first_come" | "qualification_rank" | "lottery";
  registrationModeCode?: ActivityRegistrationMode;
  visibilityCode?: ActivityVisibility;
  defaultLocationRequired?: boolean;
  defaultCheckInRadiusMeters?: number | null;
  locationLongitude?: number;
  locationLatitude?: number;
  content?: ActivityMarkdownContent;
};

/** 只提交有变更的活动字段。 */
export type UpdateActivityBody = Partial<CreateActivityBody> & {
  expectedUpdatedAt?: string;
};

/** 取消活动入参（后端 `CancelActivityDto`；cancelReason 可选 ≤ 500）。 */
export type CancelActivityBody = {
  /** 取消原因（可选；≤ 500） */
  cancelReason?: string;
};

export type ActivityMutationResult = Envelope<ActivityItem>;

/** 创建活动 `POST /api/admin/v1/activities`（rbac: `activity.create.record`） */
export const createActivity = (body: CreateActivityBody) =>
  http.request<ActivityMutationResult>("post", "/api/admin/v1/activities", {
    data: body
  });

/** 部分更新活动 `PATCH /api/admin/v1/activities/{id}`（rbac: `activity.update.record`） */
export const updateActivity = (id: string, body: UpdateActivityBody) =>
  http.request<ActivityMutationResult>(
    "patch",
    `/api/admin/v1/activities/${id}`,
    { data: body }
  );

/** 配置已存在草稿的活动自有附件作为封面；传 null 清空。 */
export const setActivityCover = (
  id: string,
  attachmentId: string | null,
  expectedUpdatedAt?: string
) =>
  http.request<Envelope<ActivityDetail>>(
    "put",
    `/api/admin/v1/activities/${encodeURIComponent(id)}/cover`,
    { data: { attachmentId, expectedUpdatedAt } }
  );

export const setActivityGallery = (
  id: string,
  attachmentIds: string[],
  expectedUpdatedAt: string
) =>
  http.request<Envelope<ActivityDetail>>(
    "put",
    `/api/admin/v1/activities/${encodeURIComponent(id)}/gallery`,
    { data: { attachmentIds, expectedUpdatedAt } }
  );

/** 设或清本人负责活动的封面，沿用活动负责人的 App 权限。 */
export const setManagedActivityCover = (
  id: string,
  attachmentId: string | null
) =>
  http.request<Envelope<{ activity: Pick<ActivityDetail, "coverImageUrl"> }>>(
    "put",
    `/api/app/v1/my/managed-activities/${encodeURIComponent(id)}/cover`,
    { data: { attachmentId } }
  );

/**
 * 软删活动 `DELETE /api/admin/v1/activities/{id}`（rbac: `activity.delete.record`）。
 * 后端写 deletedAt；删除 ≠ 取消，cancelled 仍允许软删。
 */
export const deleteActivity = (id: string) =>
  http.request<Envelope<ActivityItem | null>>(
    "delete",
    `/api/admin/v1/activities/${id}`
  );

/** 发布活动 `PATCH /api/admin/v1/activities/{id}/publish`。 */
export const publishActivity = (id: string) =>
  http.request<ActivityMutationResult>(
    "patch",
    `/api/admin/v1/activities/${id}/publish`
  );

/**
 * 完结活动 `POST /api/admin/v1/activities/{id}/complete`（rbac: `activity.complete.record`）。
 * 无请求体。完结按钮只在以下两项都满足时显示，不替代结算、入账和封场。
 * 1. `statusCode === "published"`；
 * 2. `phase === "ended"`——活动时间必须已经结束。
 * 所以按钮的显示条件必须**两条都满足**，否则就是个点了必报错的死按钮。
 */
export const completeActivity = (id: string) =>
  http.request<ActivityMutationResult>(
    "post",
    `/api/admin/v1/activities/${id}/complete`
  );

/**
 * 取消活动 `PATCH /api/admin/v1/activities/{id}/cancel`（rbac: `activity.cancel.record`）。
 * body=CancelActivityDto；* → cancelled；已 cancelled → 后端 20030。
 */
export const cancelActivity = (id: string, body: CancelActivityBody) =>
  http.request<ActivityMutationResult>(
    "patch",
    `/api/admin/v1/activities/${id}/cancel`,
    { data: body }
  );

/* ----------------------------- 活动域错误码 → 人话 ----------------------------- */

/**
 * 活动域业务码 → 人话文案（三段式:出了什么事 / 为什么 / 怎么办）。
 * 码义来源 = 后端 handoff `admin-web.md` §2.1 与 live `/api/docs-json`，禁臆造。
 * 与 `bizErrorMessage` 链式组合：`activityBizErrorMessage(error, "发布失败")`。
 */
export function activityBizErrorMessage(
  error: unknown,
  fallback: string
): string {
  const data = (
    error as { response?: { data?: { code?: unknown; message?: string } } }
  )?.response?.data;
  const code = Number(data?.code);
  if (code === 20255)
    return "草稿已被修改，本次没有保存。请复制要保留的内容，关闭后重新打开草稿再修改。";
  if (code === 20032) return "活动已送审，暂时不能修改。你的输入仍在当前窗口。";
  if (code === 20030)
    return "活动当前状态不允许这个操作，可能已被他人发布/取消/完结，请刷新后按最新状态重试";
  if (code === 20124)
    return "活动已取消、已完结或已结束，不能再通过报名。仍可驳回或取消残留的待审报名";
  if (code === 20126) return "活动还是草稿，先发布活动，才能审批报名";
  if (code === 20016)
    return "报名截止时间不能晚于活动结束时间，请把截止时间调到活动结束之前";
  return bizErrorMessage(error, fallback);
}
