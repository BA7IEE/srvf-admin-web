/** 与手机快速创建一致，按北京时间取明天，不随浏览器所在时区变化。 */
export function defaultActivityTime(now = Date.now()) {
  const date = new Date(now + (24 + 8) * 3600000).toISOString().slice(0, 10);
  return { startAt: date + "T09:00:00", endAt: date + "T17:00:00" };
}

type OrganizationOption = {
  organizationId: string;
  membershipType?: string | null;
};

export function resolveOrganization(
  options: readonly OrganizationOption[],
  chosen: string,
  previous = ""
): string {
  if (chosen)
    return options.some(option => option.organizationId === chosen)
      ? chosen
      : "";
  return (
    options.find(option => option.membershipType === "PRIMARY")
      ?.organizationId ??
    options.find(option => option.organizationId === previous)
      ?.organizationId ??
    options[0]?.organizationId ??
    ""
  );
}

export function lastOrganization(key: string | null): string {
  try {
    return key ? (localStorage.getItem(key) ?? "") : "";
  } catch {
    return "";
  }
}

export function rememberOrganization(
  key: string | null,
  organizationId: string
) {
  try {
    if (key && organizationId) localStorage.setItem(key, organizationId);
  } catch {
    // 浏览器禁用本地存储时仍可正常创建。
  }
}

export type LocationPoint = { longitude: number; latitude: number };

export function validPoint(
  point: LocationPoint | null | undefined
): point is LocationPoint {
  return (
    !!point &&
    Number.isFinite(point.longitude) &&
    Math.abs(point.longitude) <= 180 &&
    Number.isFinite(point.latitude) &&
    Math.abs(point.latitude) <= 90 &&
    (point.longitude !== 0 || point.latitude !== 0)
  );
}

export function locationError(
  online: boolean,
  address: string,
  point?: LocationPoint | null
) {
  if (online && !address.trim()) return "请填写线上参与方式";
  if (online && point) return "请清除线上活动的地图位置";
  if (!online && (!address.trim() || !validPoint(point)))
    return "请在地图上选点，或选择常用地点";
  if (address.trim().length > 200)
    return online ? "线上说明最多 200 字" : "地图地址过长，请重新选点";
  return "";
}

type DraftContext = {
  counts?: { sessions?: number };
  activity: { id: string; statusCode: string; allocationModeCode?: string };
  draftCreationMode?: "template" | "direct" | "managed";
  initiator?: { id: string } | null;
};

export function canPlanDraft(
  id: string,
  memberId: string | null | undefined,
  state: DraftContext,
  expectedMode?: NonNullable<DraftContext["draftCreationMode"]>
) {
  if (
    !memberId ||
    state.initiator?.id !== memberId ||
    state.activity.id !== id ||
    state.activity.statusCode !== "draft"
  )
    return false;
  const mode = state.draftCreationMode;
  if (expectedMode !== undefined) return mode === expectedMode;
  if (mode === "managed") return true;
  // 手机删除最后一场或补建第二场后，重新打开也要保留完整编排能力。
  const count = state.counts?.sessions;
  return (
    (mode === "template" || mode === "direct") &&
    count !== undefined &&
    (count === 0 ||
      count > 1 ||
      (count === 1 &&
        (state.activity.allocationModeCode === "lottery" ||
          state.activity.allocationModeCode === "qualification_rank")))
  );
}

// 单场模板若在手机分别修改过活动与场次，简表无法再无损表达它。
// 只有本人读到的同一份草稿且简表明确拒绝布局，才使用原有的完整编排接口。
export function canResumeSeparateDraft(
  id: string,
  memberId: string | null | undefined,
  state: DraftContext | null,
  error: unknown
) {
  const response = (
    error as {
      response?: { status?: number; data?: { code?: number } };
    }
  )?.response;
  return (
    response?.status === 400 &&
    response.data?.code === 40000 &&
    state?.counts?.sessions === 1 &&
    (state.draftCreationMode === "direct" ||
      state.draftCreationMode === "template") &&
    canPlanDraft(id, memberId, state, state.draftCreationMode)
  );
}

export function sessionDefaults(
  activity: {
    startAt: string;
    endAt: string;
    isOnline: boolean;
    defaultLocationRequired?: boolean | null;
    defaultCheckInRadiusMeters?: number | null;
  },
  selected: { address: string; supplement: string; point: LocationPoint | null }
) {
  const { address, supplement, point } = selected;
  const issue = locationError(activity.isOnline, address, point);
  if (issue) throw new Error(issue);
  const locationRequired =
    !activity.isOnline && !!activity.defaultLocationRequired;
  return {
    locationText: address.trim(),
    locationSupplement: supplement.trim() || undefined,
    ...(!activity.isOnline && point
      ? { longitude: point.longitude, latitude: point.latitude }
      : {}),
    locationRequired,
    ...(locationRequired && activity.defaultCheckInRadiusMeters
      ? { radiusMeters: activity.defaultCheckInRadiusMeters }
      : {}),
    checkInOpenAt: activity.startAt,
    checkInCloseAt: activity.endAt,
    checkOutOpenAt: activity.startAt,
    checkOutCloseAt: activity.endAt
  };
}
