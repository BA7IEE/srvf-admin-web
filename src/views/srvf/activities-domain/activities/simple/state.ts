import type {
  EffectiveComparisonDto,
  EffectiveTargetDto
} from "@/api/activity-effective";
import type {
  ManagedChangeState,
  PublishReviewStatus,
  updateManagedDraft
} from "@/api/srvf-activity-publish-review";
import type { AdminCreateDirectActivityDto } from "@/api/srvf-activity-templates";
import type {
  AdminCreateSimpleActivityDto,
  AdminSaveSimpleActivityDto,
  AdminSimpleActivityPlaceDto,
  AdminSimplePlaceCoordinateDto,
  AdminSimpleDraftPolicyDto,
  AdminSimpleDraftResponseDto
} from "@/api/srvf-simple-activity";

import type {
  ActivityMarkdownContent,
  ActivityRegistrationMode,
  ActivityVisibility
} from "@/api/srvf-activity";

export const activityListPath = "/srvf/activities-domain/activities";
export const simpleDraftPath = (id: string) =>
  `${activityListPath}/${encodeURIComponent(id)}/simple-draft`;

export const visibilityOptions = [
  { value: "public", label: "对可查看活动的人可见" },
  { value: "accepted", label: "录取后可见" },
  { value: "staff", label: "工作人员可见" },
  { value: "command", label: "指挥人员可见" }
] as const;

export function placeLabel(
  place?: { name?: string | null; addressText?: string | null } | null
) {
  const name = place?.name?.trim();
  const address = place?.addressText?.trim();
  if (name && address && name !== address) return `${name} · ${address}`;
  return address || name || "未填写";
}

export function placeDetail(
  place: AdminSimpleActivityPlaceDto,
  location: string
) {
  if (place.roleCode !== "primary") return placeLabel(place.inline);
  const values = [
    place.inline?.name?.trim(),
    place.inline?.addressText?.trim()
  ];
  return [...new Set(values)]
    .filter(value => value && value !== location.trim())
    .join(" · ");
}

export const roleLabels: Record<
  AdminSimpleActivityPlaceDto["roleCode"],
  string
> = {
  primary: "主地点",
  meeting: "集合地点",
  execution: "执行地点",
  evacuation: "撤离地点",
  parking: "停车地点",
  other: "其他地点"
};

const policyLayers: Record<AdminSimpleDraftPolicyDto["layerCode"], string> = {
  template: "模板",
  activity: "活动",
  session: "场次",
  position: "岗位"
};

export function policyLine(policy: AdminSimpleDraftPolicyDto) {
  const layer = policyLayers[policy.layerCode];
  const kind = policy.kind === "time" ? "时长" : "贡献";
  const label = `${layer}${kind}：`;
  if (policy.mode === "inherit") {
    return (
      label +
      (policy.layerCode === "activity" ? "沿用模板设置" : "沿用上级设置")
    );
  }
  const version = policy.version === null ? "" : `（第 ${policy.version} 版）`;
  return label + (policy.name || "未提供政策名称") + version;
}

export function statusLabel(code: string) {
  const labels: Record<string, string> = {
    draft: "草稿",
    published: "已发布",
    completed: "已完结",
    cancelled: "已取消",
    terminated: "已终止"
  };
  return labels[code] ?? "状态待核对";
}

export function reviewLabel(review: AdminSimpleDraftResponseDto["review"]) {
  return reviewStatusLabel(review?.status);
}
export function reviewStatusLabel(
  status: PublishReviewStatus | null | undefined
) {
  if (!status) return "尚未提交审核";
  const labels = {
    pending: "审核中",
    approved: "已生效",
    returned: "审核已退回",
    withdrawn: "审核已撤回",
    cancelled: "审核已取消"
  };
  return labels[status];
}

/** Inputs are explicit Beijing wall time; never interpret in the browser timezone. */
export function beijingInput(iso: string | null) {
  return iso
    ? new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 23)
    : "";
}
export function beijingIso(input: string) {
  return new Date(`${input}+08:00`).toISOString();
}
export function displayTime(
  iso: string | null | undefined,
  empty = "未设置",
  precision: "minute" | "second" = "minute"
) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return empty;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return beijingInput(iso)
    .slice(0, precision === "second" ? 19 : 16)
    .replace("T", " ");
}

// 设定截止时保留原有秒和毫秒，避免同一分钟的不同边界显示成同一时刻。
export function scheduleTime(iso: string | null | undefined, empty = "未设置") {
  if (!iso || !Number.isFinite(Date.parse(iso))) return empty;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return beijingInput(iso)
    .replace("T", " ")
    .replace(/\.000$/, "")
    .replace(/( \d\d:\d\d):00$/, "$1");
}

export function deadlineText(iso: string | null | undefined) {
  return iso === null ? "随活动结束" : scheduleTime(iso, "未提供");
}

export function timeProblem(start: string, end: string, deadline = "") {
  if (!start || !end) return "请填写开始和结束时间";
  const a = Date.parse(`${start}+08:00`),
    b = Date.parse(`${end}+08:00`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return "请填写有效时间";
  if (b <= a) return "结束时间须晚于开始时间";
  if (
    deadline &&
    (!Number.isFinite(Date.parse(`${deadline}+08:00`)) ||
      Date.parse(`${deadline}+08:00`) > b)
  )
    return "报名截止时间不能晚于活动结束";
  return "";
}

export type DraftFields = {
  title: string;
  startAt: string;
  endAt: string;
  location: string;
  isOnline: boolean;
  locationSupplement: string;
  capacity: number | null;
  registrationDeadline: string;
  description: string;
  registrationNotes: string;
  coordinate?: AdminSimplePlaceCoordinateDto;
  pointMoved?: boolean;
  content?: string;
  genderRequirementCode?: string | null;
  gradeCodes?: string[];
  requiresInsurance?: boolean;
  registrationModeCode?: ActivityRegistrationMode;
  visibilityCode?: ActivityVisibility;
  defaultLocationRequired?: boolean;
  defaultCheckInRadiusMeters?: number | null;
};

export function asMarkdownContent(text: string): ActivityMarkdownContent {
  return { format: "markdown", body: text };
}

export function markdownBody(content: unknown) {
  if (!content || typeof content !== "object") return "";
  const value = content as Partial<ActivityMarkdownContent>;
  return value.format === "markdown" && typeof value.body === "string"
    ? value.body
    : "";
}

export function draftPoint(draft: AdminSimpleDraftResponseDto) {
  if (draft.isOnline) return "";
  return (
    draft.locationSupplement?.trim() ||
    draft.places
      .find(place => place.roleCode === "primary")
      ?.inline?.instruction?.trim() ||
    ""
  );
}

type Participation = Pick<
  DraftFields,
  "visibilityCode" | "registrationModeCode"
>;

// 只在本人改变范围时联动。读取旧稿、恢复未决操作时不得重写原设置。
export function changeVisibility(
  current: Participation,
  visibilityCode: ActivityVisibility
): Participation {
  const { registrationModeCode } = current;
  const restrict =
    visibilityCode === "invitation" ||
    (current.visibilityCode === "invitation" &&
      (!registrationModeCode || registrationModeCode === "open_apply"));
  return {
    visibilityCode,
    registrationModeCode: restrict ? "invitation_only" : registrationModeCode
  };
}

// 模板选项只给可见范围。保留本人已经收窄的选择，不从模板推断报名方式。
export function templateParticipation(
  scope: ActivityVisibility | undefined,
  previous: Participation
): Participation {
  if (scope === "invitation" || previous.visibilityCode === "invitation")
    return changeVisibility(previous, "invitation");
  return {
    visibilityCode:
      previous.visibilityCode === "department"
        ? "department"
        : (scope ?? "internal"),
    registrationModeCode:
      previous.registrationModeCode === "invitation_only"
        ? "invitation_only"
        : undefined
  };
}

export function participationProblem(settings: {
  visibilityCode?: string | null;
  registrationModeCode?: string | null;
  isPublicRegistration?: boolean;
}) {
  if (
    settings.visibilityCode === "invitation" &&
    (settings.registrationModeCode === "open_apply" ||
      settings.isPublicRegistration === true)
  )
    return "仅受邀人可见时不能开放申请，请将报名方式改为仅限邀请。";
  if (
    settings.registrationModeCode === "invitation_only" &&
    settings.isPublicRegistration === true
  )
    return "仅限邀请与当前开放报名设置不一致，请先核对报名方式。";
  // 简表只返回报名方式。只有候选、预览或管理详情明确关闭时才构成冲突。
  if (
    settings.registrationModeCode === "open_apply" &&
    settings.isPublicRegistration === false
  )
    return "申请入口已关闭，与报名方式不一致。请返回草稿修改报名方式并保存。";
  return "";
}

// 旧稿可以原样保存其他内容。只有在准备生效或送审时才要求报名设置完整。
export function publishRegistrationProblem(
  settings: Parameters<typeof participationProblem>[0]
) {
  if (
    settings.visibilityCode === "invitation" &&
    !settings.registrationModeCode
  )
    return "仅受邀人可见，但未设置报名方式。请编辑活动，选择「仅限邀请」并保存。";
  if (
    settings.isPublicRegistration === true &&
    (settings.registrationModeCode === "admin_only" ||
      settings.registrationModeCode === "paused")
  )
    return "报名方式与公开报名设置不一致，请编辑活动并核对报名方式。";
  return participationProblem(settings);
}

export function simpleReviewProblem(
  draft: AdminSimpleDraftResponseDto,
  activity?: ManagedChangeState["activity"]
) {
  const settings = draft.instance;
  // 简表可独立获权。空候选既可能是没有直发权，也可能是旧设置冲突。
  if (typeof activity?.isPublicRegistration !== "boolean")
    return publishRegistrationProblem(settings);
  if (
    activity.id !== draft.activityId ||
    activity.statusCode !== "draft" ||
    activity.organizationId !== draft.organizationId ||
    (activity.visibilityCode ?? "internal") !==
      (settings.visibilityCode ?? "internal") ||
    (activity.registrationModeCode ?? null) !==
      (settings.registrationModeCode ?? null)
  )
    return "两次读取的草稿设置不一致，请刷新状态后重新核对。";
  if (
    settings.registrationModeCode === "open_apply" &&
    settings.visibilityCode !== "invitation" &&
    !activity.isPublicRegistration
  )
    return "申请入口已关闭。请先选择「仅限邀请」并保存。如需重新开放，再编辑并选择「开放申请」。";
  return publishRegistrationProblem(activity);
}

// 预览只给报名方式和公开招募标记，不包含资格、录取顺序或送达结果。
function registrationName(mode: string | null) {
  switch (mode) {
    case "admin_only":
      return "由管理员安排";
    case "invitation_only":
      return "仅限邀请";
    case "paused":
      return "暂停报名";
    case "open_apply":
      return "开放申请";
  }
}

export function previewRegistration(mode: string) {
  return registrationName(mode) ?? "预览未列明报名方式";
}

// 变更预览的人数只统计受影响的报名者。送审稿可能缺少公开报名标记，
// 恢复时也不能用当前草稿推断上次提交的版本。
export function recruitmentNotice(
  settings?: {
    registrationModeCode?: unknown;
    isPublicRegistration?: unknown;
  },
  source: "snapshot" | "current" = "snapshot"
) {
  const open = settings?.isPublicRegistration;
  const mode = settings?.registrationModeCode;
  // 当前发布直接读取公开招募标记。历史审批快照仍按原规则，不能用旧字段替代实际发布配置。
  if (
    open === false &&
    (source === "current" ||
      mode === "admin_only" ||
      mode === "invitation_only" ||
      mode === "paused")
  )
    return "发布时不发送公开招募通知。";
  return open === true
    ? "发布时可能向活动可见范围内的队员发送招募通知。"
    : "若发布时开放招募，可能通知活动可见范围内的队员。";
}

export function submissionNotice(
  settings?: Parameters<typeof recruitmentNotice>[0]
) {
  return (
    "保存草稿和送审时不会招募队员。" + recruitmentNotice(settings, "current")
  );
}

export function draftRegistration(draft: AdminSimpleDraftResponseDto) {
  const mode = draft.instance.registrationModeCode;
  if (mode === "open_apply") {
    const order =
      draft.allocationModeCode === "first_come" ? " · 先到先得" : "";
    return `草稿设置为公开报名${order}。发布后能否申请以实际报名入口为准。`;
  }
  return registrationName(mode ?? null) ?? "按活动报名设置，当前草稿未列明方式";
}

export type PublishDraftSource =
  | AdminSimpleDraftResponseDto
  | ManagedChangeState["activity"];

// 录取影响只取本次核实的草稿设置，不从报名入口、预览人数或历史命令推断。
export function draftUsesFirstCome(draft: PublishDraftSource) {
  const settings = "instance" in draft ? draft.instance : draft;
  return (
    settings.registrationModeCode === "open_apply" &&
    !(
      "isPublicRegistration" in settings &&
      settings.isPublicRegistration === false
    ) &&
    draft.allocationModeCode === "first_come"
  );
}

export class PublishAudienceMismatch extends Error {
  constructor(reason: string) {
    super(
      `${reason.endsWith("。") ? reason : reason + "，"}已停止发布。返回后将核对身份，重新读取草稿和发布范围。`
    );
  }
}

// 部门路径和简称可以不同，同名也可能分属不同组织。仅对照各来源实际返回的字段。
// 旧草稿未设置可见范围时，后端按队内处理。候选和预览均须明确给出范围。
export function checkPublishAudience(
  target: EffectiveTargetDto,
  source: PublishDraftSource | EffectiveTargetDto
) {
  const activityId = "activityId" in source ? source.activityId : source.id;
  const settings = "instance" in source ? source.instance : source;
  if (!target.activityId || target.activityId !== activityId)
    throw new PublishAudienceMismatch("活动编号与草稿不一致");
  if (!target.organizationId || target.organizationId !== source.organizationId)
    throw new PublishAudienceMismatch("承办组织与草稿不一致");
  if (!["internal", "department", "invitation"].includes(target.visibilityCode))
    throw new PublishAudienceMismatch("无法核实活动的可见范围");
  if (target.visibilityCode !== (settings.visibilityCode ?? "internal"))
    throw new PublishAudienceMismatch("活动可见范围与草稿不一致");
  const problem = publishRegistrationProblem(target);
  if (problem) throw new PublishAudienceMismatch(problem);
  if (
    typeof target.isPublicRegistration !== "boolean" ||
    ("isPublicRegistration" in settings &&
      settings.isPublicRegistration !== undefined &&
      target.isPublicRegistration !== settings.isPublicRegistration) ||
    (settings.registrationModeCode != null &&
      target.registrationModeCode !== settings.registrationModeCode)
  )
    throw new PublishAudienceMismatch("报名或招募设置与草稿不一致");
}

// 草稿读取仅用于比较。展示和确认必须使用同一次发布预览返回的安排。
export function checkPublishPreview(
  data: EffectiveComparisonDto,
  saved: { sessionId?: string; point?: string }
) {
  if (!data.sessions?.length)
    throw Error("未读到可发布的场次，请返回草稿核对安排。");
  if (!saved.sessionId) return;
  const session = data.sessions[0];
  if (data.sessions.length !== 1 || session.sessionId !== saved.sessionId)
    throw Error("场次与已保存的草稿不一致，请返回草稿核对。");
  if (
    saved.point &&
    (data.overview.locationSupplement?.trim() !== saved.point ||
      session.locationSupplement?.trim() !== saved.point)
  )
    throw Error("发布预览未能核实草稿中的具体集合点，请返回草稿核对。");
}

export function fieldsFromDraft(
  draft: AdminSimpleDraftResponseDto
): DraftFields {
  return {
    title: draft.title,
    startAt: beijingInput(draft.startAt),
    endAt: beijingInput(draft.endAt),
    location: draft.location,
    isOnline: draft.isOnline ?? false,
    locationSupplement: draftPoint(draft),
    capacity: draft.instance.capacity,
    registrationDeadline: beijingInput(draft.instance.registrationDeadline),
    description: draft.instance.description ?? "",
    registrationNotes: draft.instance.registrationNotes ?? "",
    coordinate: draft.places.find(p => p.roleCode === "primary")?.inline
      ?.coordinate,
    pointMoved: false,
    content: markdownBody(draft.instance.content),
    genderRequirementCode: draft.instance.genderRequirementCode,
    gradeCodes: draft.instance.gradeCodes?.slice(),
    requiresInsurance: draft.instance.requiresInsurance,
    registrationModeCode: draft.instance.registrationModeCode,
    visibilityCode: draft.instance.visibilityCode ?? "internal",
    defaultLocationRequired: draft.instance.defaultLocationRequired,
    defaultCheckInRadiusMeters: draft.instance.defaultCheckInRadiusMeters
  };
}

/** 本人多场草稿和有权维护的部门草稿共用字段。保留未编辑的秒数、可见范围和详细规则。 */
type ActivityInput = Omit<
  ManagedChangeState["activity"],
  "locationLongitude" | "locationLatitude" | "allocationModeCode"
> & {
  locationLongitude?: string | number | null;
  locationLatitude?: string | number | null;
};

export function activityFields(
  a: ActivityInput,
  grades?: string[]
): DraftFields {
  return {
    title: a.title,
    startAt: beijingInput(a.startAt),
    endAt: beijingInput(a.endAt),
    description: a.description ?? "",
    registrationDeadline: beijingInput(a.registrationDeadline ?? null),
    registrationNotes: a.registrationNotes ?? "",
    genderRequirementCode: a.genderRequirementCode ?? "any",
    gradeCodes: grades?.slice(),
    capacity: a.capacity ?? null,
    registrationModeCode: a.registrationModeCode ?? undefined,
    visibilityCode: a.visibilityCode ?? "internal",
    requiresInsurance: !!a.requiresInsurance,
    defaultLocationRequired: !!a.defaultLocationRequired,
    defaultCheckInRadiusMeters: a.defaultCheckInRadiusMeters ?? null,
    location: a.location,
    isOnline: a.isOnline,
    locationSupplement: a.locationSupplement ?? "",
    pointMoved: false,
    coordinate:
      a.locationLongitude != null && a.locationLatitude != null
        ? {
            longitude: Number(a.locationLongitude),
            latitude: Number(a.locationLatitude),
            coordinateSystemCode: "wgs84"
          }
        : undefined,
    content: markdownBody(a.content)
  };
}

// 只重置会覆盖模板的设置。标题、时间、地点和正文属于本次活动。
export function templateSettings(visibility: ActivityVisibility = "internal") {
  return {
    gradeCodes: [] as string[],
    genderRequirementCode: undefined as string | null | undefined,
    requiresInsurance: undefined as boolean | undefined,
    registrationModeCode: undefined as ActivityRegistrationMode | undefined,
    visibilityCode: visibility,
    defaultLocationRequired: undefined as boolean | undefined,
    defaultCheckInRadiusMeters: undefined as number | null | undefined
  };
}

// 后台的活动详情按账号类型限制草稿可见范围，修改仍单独核对权限和归属。
export function canReadAdminDraft(role?: string) {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

/** 仅用于本人简单草稿。读取已核对当前发起人，原创建者由后端在保存时复核。 */
export function simpleDraftSaveAccess(
  draft: AdminSimpleDraftResponseDto | null,
  access: {
    accountInvalid: boolean;
    canUpdate: boolean;
    canCreate: boolean;
    creationOrganizationId?: string;
  }
): "update" | "create" | null {
  if (
    access.accountInvalid ||
    !draft?.editable ||
    draft.statusCode !== "draft" ||
    draft.review?.status === "pending"
  )
    return null;
  if (access.canUpdate) return "update";
  return access.canCreate &&
    access.creationOrganizationId &&
    access.creationOrganizationId === draft.organizationId
    ? "create"
    : null;
}

export function useLegacyDraftEditor(detail: ManagedChangeState) {
  if (detail.draftCreationMode) return false;
  const { activity, counts } = detail;
  const sessions = counts?.sessions;
  if (sessions === 0 || (sessions !== undefined && sessions > 1)) return true;
  if (sessions !== 1) return false;
  return (
    ["lottery", "qualification_rank"].includes(activity.allocationModeCode) ||
    (!activity.isOnline &&
      !!activity.location?.trim() &&
      (activity.locationLongitude == null || activity.locationLatitude == null))
  );
}

/** 旧版草稿和组织调整也只接受已核对的发起人，部门权限不能证明归属。 */
export function departmentEditAllowed(
  actorMemberId: string | null | undefined,
  initiatorMemberId: string | null | undefined,
  selection: "ownership" | "legacy" | "department"
) {
  if (initiatorMemberId === undefined) return false;
  const own = !!actorMemberId && initiatorMemberId === actorMemberId;
  return selection !== "department" && own;
}

export function templateHasOverrides(
  current: ReturnType<typeof templateSettings> & {
    registrationNotes?: string;
    description?: string;
    content?: string;
    registrationDeadline?: string;
    isOnline?: boolean;
  },
  visibility?: ActivityVisibility
) {
  return (
    !!current.registrationNotes ||
    !!current.description ||
    !!current.content ||
    !!current.registrationDeadline ||
    !!current.isOnline ||
    current.visibilityCode !== (visibility ?? "internal") ||
    current.gradeCodes.length > 0 ||
    current.requiresInsurance !== undefined ||
    current.genderRequirementCode !== undefined ||
    current.registrationModeCode !== undefined ||
    current.defaultLocationRequired !== undefined ||
    current.defaultCheckInRadiusMeters != null
  );
}

export function sameFields(current: DraftFields, initial: DraftFields) {
  const effective = (value: DraftFields) =>
    value.defaultLocationRequired
      ? value
      : { ...value, defaultCheckInRadiusMeters: null };
  return canonical(effective(current)) === canonical(effective(initial));
}

// 没有重选旧地点且未新开定位时，局部更新不发送地址和坐标。
export function canKeepPreviousPlace(
  fields: DraftFields,
  initial: DraftFields
) {
  return (
    !fields.isOnline &&
    !initial.isOnline &&
    !fields.pointMoved &&
    fields.location.trim() === initial.location.trim() &&
    !!fields.location.trim() &&
    (!fields.defaultLocationRequired || !!initial.defaultLocationRequired)
  );
}

export function departmentFieldsChanged(
  fields: DraftFields,
  original: DraftFields
) {
  try {
    return Object.keys(activityChanges(fields, original)).length > 0;
  } catch {
    // 位置等输入尚不完整，离开时也需要保护。
    return true;
  }
}

export function activityChanges(fields: DraftFields, original: DraftFields) {
  const patch: Partial<Parameters<typeof updateManagedDraft>[1]> = {};
  const keys = [
    "visibilityCode",
    "requiresInsurance",
    "registrationModeCode",
    "defaultLocationRequired",
    "capacity"
  ] as const;
  for (const key of keys) {
    if (fields[key] !== original[key] && fields[key] !== undefined)
      Object.assign(patch, { [key]: fields[key] });
  }
  if (patch.defaultLocationRequired === false)
    patch.defaultCheckInRadiusMeters = null;
  else if (
    fields.defaultLocationRequired &&
    fields.defaultCheckInRadiusMeters !== original.defaultCheckInRadiusMeters
  )
    patch.defaultCheckInRadiusMeters =
      fields.defaultCheckInRadiusMeters ?? null;
  for (const key of ["title", "description", "registrationNotes"] as const) {
    if (fields[key].trim() !== original[key].trim())
      patch[key] = fields[key].trim();
  }
  if (fields.startAt !== original.startAt)
    patch.startAt = beijingIso(fields.startAt);
  if (fields.endAt !== original.endAt) patch.endAt = beijingIso(fields.endAt);
  if ((fields.registrationDeadline || "") !== original.registrationDeadline)
    patch.registrationDeadline = fields.registrationDeadline
      ? beijingIso(fields.registrationDeadline)
      : null;
  if (
    (fields.genderRequirementCode || "any") !== original.genderRequirementCode
  )
    patch.genderRequirementCode = fields.genderRequirementCode || "any";
  if (
    fields.gradeCodes &&
    original.gradeCodes &&
    (fields.gradeCodes.length !== original.gradeCodes.length ||
      fields.gradeCodes.some(code => !original.gradeCodes?.includes(code)))
  )
    patch.gradeCodes = fields.gradeCodes;
  if (fields.content !== original.content)
    patch.content = asMarkdownContent(fields.content ?? "");
  if (
    fields.pointMoved ||
    fields.location.trim() !== original.location.trim() ||
    fields.isOnline !== original.isOnline
  ) {
    patch.isOnline = fields.isOnline;
    patch.location = fields.location.trim();
    if (fields.isOnline) {
      patch.defaultLocationRequired = false;
      patch.defaultCheckInRadiusMeters = null;
    } else if (fields.coordinate && fields.pointMoved) {
      patch.locationLongitude = fields.coordinate.longitude;
      patch.locationLatitude = fields.coordinate.latitude;
    } else throw new Error("请在地图上选点，或选择常用地点");
  }
  if (
    patch.location !== undefined ||
    fields.locationSupplement.trim() !== original.locationSupplement.trim()
  )
    patch.locationSupplement = fields.locationSupplement.trim();
  return patch;
}

export function canEditPrimaryPlace(draft: AdminSimpleDraftResponseDto) {
  const primary = draft.places.find(p => p.roleCode === "primary")?.inline;
  return !!primary;
}

/** Full snapshot: retain every place role, coordinates, policy facts and nulls. */
export function saveBody(
  draft: AdminSimpleDraftResponseDto,
  fields: DraftFields
): AdminSaveSimpleActivityDto {
  const places: AdminSimpleActivityPlaceDto[] = JSON.parse(
    JSON.stringify(draft.places)
  );
  const location = fields.location.trim();
  const primary = places.find(p => p.roleCode === "primary")?.inline;
  const modeChanged = fields.isOnline !== (draft.isOnline ?? false);
  if (primary) {
    if (
      !fields.isOnline &&
      (!fields.coordinate ||
        ((location !== draft.location || modeChanged) && !fields.pointMoved))
    )
      throw new Error("请在地图上选点，或选择常用地点");
    if (location !== draft.location || fields.pointMoved || modeChanged) {
      primary.name = location;
      primary.addressText = location;
      delete primary.providerCode;
      delete primary.providerPlaceId;
    }
    if (fields.isOnline) {
      delete primary.coordinate;
      delete primary.radiusMeters;
      primary.checkInEligible = false;
    } else if (fields.pointMoved) primary.coordinate = fields.coordinate;
    if (fields.locationSupplement.trim() && !fields.isOnline)
      primary.instruction = fields.locationSupplement.trim();
    else delete primary.instruction;
  }
  const settings: Partial<AdminSaveSimpleActivityDto["instance"]> = {};
  const keys = [
    "genderRequirementCode",
    "requiresInsurance",
    "registrationModeCode",
    "visibilityCode",
    "defaultLocationRequired"
  ] as const;
  for (const key of keys) {
    const current =
      key === "visibilityCode"
        ? (draft.instance[key] ?? "internal")
        : draft.instance[key];
    if (fields[key] !== current && fields[key] !== undefined)
      Object.assign(settings, { [key]: fields[key] });
  }
  if (settings.defaultLocationRequired === false)
    settings.defaultCheckInRadiusMeters = null;
  else if (
    fields.defaultLocationRequired &&
    fields.defaultCheckInRadiusMeters !==
      draft.instance.defaultCheckInRadiusMeters
  )
    settings.defaultCheckInRadiusMeters =
      fields.defaultCheckInRadiusMeters ?? null;
  if (
    fields.gradeCodes &&
    draft.instance.gradeCodes &&
    (fields.gradeCodes.length !== draft.instance.gradeCodes.length ||
      fields.gradeCodes.some(
        code => !draft.instance.gradeCodes?.includes(code)
      ))
  )
    settings.gradeCodes = fields.gradeCodes;
  if (fields.content !== markdownBody(draft.instance.content))
    settings.content = asMarkdownContent(fields.content ?? "");
  return {
    title: fields.title.trim(),
    organizationId: draft.organizationId,
    startAt: beijingIso(fields.startAt),
    endAt: beijingIso(fields.endAt),
    location,
    isOnline: fields.isOnline,
    expectedDraftHash: draft.draftHash,
    instance: {
      capacity: fields.capacity,
      registrationDeadline: fields.registrationDeadline
        ? beijingIso(fields.registrationDeadline)
        : null,
      description: fields.description || null,
      registrationNotes: fields.registrationNotes || null,
      ...settings
    },
    places
  };
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

/** An uncertain PUT is reconciled by reading the entire target, never blindly retried. */
export function matchesTarget(
  draft: AdminSimpleDraftResponseDto,
  target: AdminSaveSimpleActivityDto
) {
  const { expectedDraftHash: _hash, ...desired } = target;
  const actual = {
    title: draft.title,
    organizationId: draft.organizationId,
    startAt: draft.startAt,
    endAt: draft.endAt,
    location: draft.location,
    isOnline: draft.isOnline ?? false,
    instance: Object.fromEntries(
      Object.keys(desired.instance).map(key => [
        key,
        draft.instance[key as keyof typeof draft.instance]
      ])
    ) as typeof desired.instance,
    places: draft.places
  };
  const normalize = (body: typeof actual) => ({
    ...body,
    startAt: new Date(body.startAt).toISOString(),
    endAt: new Date(body.endAt).toISOString(),
    instance: {
      ...body.instance,
      gradeCodes: body.instance.gradeCodes?.slice().sort(),
      registrationDeadline: body.instance.registrationDeadline
        ? new Date(body.instance.registrationDeadline).toISOString()
        : null
    },
    places: [...body.places].sort((a, b) =>
      a.roleCode.localeCompare(b.roleCode)
    )
  });
  return (
    canonical(normalize(actual)) ===
    canonical(normalize({ ...desired, isOnline: desired.isOnline ?? false }))
  );
}

export type PendingCreate = {
  body: AdminCreateSimpleActivityDto | AdminCreateDirectActivityDto;
  activityId?: string;
};

/** Origin + API surface + stable userId partition. IDs only in durable local storage. */
export function recoveryStore(
  local: Storage,
  session: Storage,
  origin: string,
  userId: string
) {
  const prefix = `srvf:simple:v1:${encodeURIComponent(origin)}:admin-v1:${encodeURIComponent(userId)}:`;
  const pendingKey = `${prefix}pending`;
  return {
    recent(): string[] {
      const entries: [string, number][] = [];
      for (let i = 0; i < local.length; i++) {
        const key = local.key(i);
        if (key?.startsWith(`${prefix}activity:`))
          entries.push([
            key.slice(`${prefix}activity:`.length),
            Number(local.getItem(key))
          ]);
      }
      return entries.sort((a, b) => b[1] - a[1]).map(([id]) => id);
    },
    remember(id: string) {
      local.setItem(`${prefix}activity:${id}`, String(Date.now()));
    },
    forget(id: string) {
      local.removeItem(`${prefix}activity:${id}`);
    },
    pending(): PendingCreate | null {
      const raw = session.getItem(pendingKey);
      if (!raw) return null;
      const parsed: PendingCreate = JSON.parse(raw);
      const body = parsed?.body;
      if (
        !body?.operationKey ||
        ("templateVersionId" in body
          ? !body.templateVersionId || "activityTypeCode" in body
          : !body.activityTypeCode)
      )
        throw new Error(
          "无法读取本标签页的待确认创建记录，请保留页面并联系管理员核实"
        );
      return parsed;
    },
    putPending(value: PendingCreate) {
      session.setItem(pendingKey, JSON.stringify(value));
    },
    clearPending() {
      session.removeItem(pendingKey);
    }
  };
}
