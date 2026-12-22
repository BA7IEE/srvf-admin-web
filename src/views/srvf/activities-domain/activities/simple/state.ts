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
  { value: "public", label: "公开可见" },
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
  return labels[code] ?? code;
}

export function reviewLabel(review: AdminSimpleDraftResponseDto["review"]) {
  if (!review) return "尚未提交审核";
  const labels = {
    pending: "审核中",
    approved: "审核已通过",
    returned: "审核已退回",
    withdrawn: "审核已撤回",
    cancelled: "审核已取消"
  };
  return labels[review.status];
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
export function displayTime(iso: string | null) {
  return iso ? beijingInput(iso).slice(0, 16).replace("T", " ") : "未设置";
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
      Date.parse(`${deadline}+08:00`) > a)
  )
    return "报名截止时间不能晚于活动开始";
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

export function fieldsFromDraft(
  draft: AdminSimpleDraftResponseDto
): DraftFields {
  return {
    title: draft.title,
    startAt: beijingInput(draft.startAt),
    endAt: beijingInput(draft.endAt),
    location: draft.location,
    isOnline: draft.isOnline ?? false,
    locationSupplement:
      draft.locationSupplement ??
      draft.places.find(p => p.roleCode === "primary")?.inline?.instruction ??
      "",
    capacity: draft.instance.capacity,
    registrationDeadline: beijingInput(draft.instance.registrationDeadline),
    description: draft.instance.description ?? "",
    registrationNotes: draft.instance.registrationNotes ?? "",
    coordinate: draft.places.find(p => p.roleCode === "primary")?.inline
      ?.coordinate,
    pointMoved: false,
    content: markdownBody(draft.instance.content),
    genderRequirementCode: draft.instance.genderRequirementCode,
    requiresInsurance: draft.instance.requiresInsurance,
    registrationModeCode: draft.instance.registrationModeCode,
    visibilityCode: draft.instance.visibilityCode ?? "internal",
    defaultLocationRequired: draft.instance.defaultLocationRequired,
    defaultCheckInRadiusMeters: draft.instance.defaultCheckInRadiusMeters
  };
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
    "defaultLocationRequired",
    "defaultCheckInRadiusMeters"
  ] as const;
  for (const key of keys) {
    const current =
      key === "visibilityCode"
        ? (draft.instance[key] ?? "internal")
        : draft.instance[key];
    if (fields[key] !== current && fields[key] !== undefined)
      Object.assign(settings, { [key]: fields[key] });
  }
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
