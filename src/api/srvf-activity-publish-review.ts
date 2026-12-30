import { http } from "@/utils/http";
import type { ApiEnvelope } from "./user";
import type {
  ActivityMarkdownContent,
  ActivityRegistrationMode,
  ActivityVisibility
} from "./srvf-activity";
import type { AdminActivityPublishReviewReadResponseDto } from "../../.generated/admin/types";

/** 审核使用后台接口，发起人编辑使用本人活动接口。 */
export type PublishReviewStatus =
  | "pending"
  | "approved"
  | "returned"
  | "withdrawn"
  | "cancelled";
export type PublishReview = {
  id: string;
  activityId: string;
  requestType: "initial" | "change";
  requestVersion: number;
  baseRevision: number;
  status: PublishReviewStatus;
  snapshot: Record<string, unknown>;
  directPublish: boolean;
  audienceTagCodes: string[] | null;
  audienceOrganizationIds: string[] | null;
  submittedByUserId: string;
  /** Current labels supplied by the scoped Admin review GET. */
  submittedByDisplayName?: string | null;
  organizationDisplayName?: string | null;
  submittedAt: string;
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
  /** These three fields describe the current Activity association, not the frozen proposal. */
  activityTitle: string;
  organizationId: string;
  initiatorMemberId: string | null;
  frozenMetricSets?: Record<string, unknown>[];
  changeDiff?: Record<string, unknown>;
  affectedMemberCount?: number;
} & Pick<AdminActivityPublishReviewReadResponseDto, "activityTypeDisplayName">;
export type ReviewAction = "approve" | "return";
export type ApproveReviewBody = {
  operationKey: string;
  /** 仅复用浏览器中已发过的旧版请求。 */
  requiresInsuranceConfirmed?: true;
  reviewNote?: string;
};
export type ReturnReviewBody = { operationKey: string; reviewNote: string };
export type ReviewDecisionBody = ApproveReviewBody | ReturnReviewBody;
export type PublishReviewPage = {
  items: PublishReview[];
  total: number;
  page: number;
  pageSize: number;
};
export type ReferencedPolicyVersion = {
  policyId: string;
  versionId: string;
  version: number;
  schemaVersion: 1;
  evaluatorVersion: 1;
  definitionHash: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
  definition: unknown;
};
export type ReferencedReviewPolicies = {
  reviewId: string;
  activityId: string;
  snapshotSchemaVersion: number;
  snapshotHash: string;
  timePolicies: ReferencedPolicyVersion[];
  contributionPolicies: ReferencedPolicyVersion[];
};

const root = "/api/admin/v1/activity-publish-reviews";
export type PendingReviewFilter = {
  organizationId?: string;
  includeDescendants?: boolean;
  requestType?: "initial" | "change";
};
export const getPendingPublishReviews = (
  page = 1,
  pageSize = 20,
  filter: PendingReviewFilter = {}
) =>
  http.request<ApiEnvelope<PublishReviewPage>>("get", root, {
    params: { ...filter, status: "pending", page, pageSize }
  });

export const getPublishReview = (reviewId: string) =>
  http.request<ApiEnvelope<PublishReview>>(
    "get",
    `${root}/${encodeURIComponent(reviewId)}`
  );
/** Review-scoped immutable definitions; no catalogue IDs, body, or query. Candidate contract v1. */
export const getReferencedReviewPolicies = (reviewId: string) =>
  http.request<ApiEnvelope<ReferencedReviewPolicies>>(
    "get",
    `${root}/${encodeURIComponent(reviewId)}/referenced-policies`
  );
/** No organizer confirmation/hash fields. The server binds this immutable review. */
export const decidePublishReview = (
  reviewId: string,
  action: ReviewAction,
  data: ReviewDecisionBody
) =>
  http.request<ApiEnvelope<PublishReview>>(
    "post",
    `${root}/${encodeURIComponent(reviewId)}/${action}`,
    { data }
  );

// The organizer always acts as the signed-in App member. Management privileges do not carry over.
const managedActivities = "/api/app/v1/my/managed-activities";
const managedActivity = (id: string) =>
  managedActivities + "/" + encodeURIComponent(id);
export type ManagedDraftListItem = {
  activityId: string;
  title: string;
  relationship: "initiator" | "owner" | "collaborator";
  statusCode: string;
  startAt: string;
  endAt: string;
  staleDraft: boolean;
};
export const getMyManagedDrafts = (page: number, pageSize: number) =>
  http.request<
    ApiEnvelope<{
      items: ManagedDraftListItem[];
      page: number;
      pageSize: number;
      total: number;
    }>
  >("get", managedActivities, {
    params: { statusCode: "draft", page, pageSize }
  });
export type ActivityChangeFields = {
  title: string;
  description: string | null;
  startAt: string;
  endAt: string;
  location: string;
  capacity: number | null;
};
export type ActivityChangePatch = Partial<
  Omit<ActivityChangeFields, "description"> & {
    description: string;
    content: ActivityMarkdownContent;
    locationLongitude: number;
    locationLatitude: number;
    locationSupplement: string;
  }
>;
export type SessionLocationPatch = {
  locationText?: string;
  locationSupplement?: string;
  longitude?: number;
  latitude?: number;
};
export type ManagedSessionLocation = {
  sessionId: string;
  capacity?: number | null;
  startAt: string;
  endAt: string;
  name: string;
  code: string;
  statusCode: string;
  locationText: string;
  locationSupplement: string | null;
  longitude: number | null;
  latitude: number | null;
};
export type SessionChange = SessionLocationPatch &
  Partial<Pick<ActivityChangeFields, "startAt" | "endAt" | "capacity">> & {
    checkInOpenAt?: string;
    checkInCloseAt?: string;
    checkOutOpenAt?: string;
    checkOutCloseAt?: string;
    preparationStartAt?: string;
  };
export type PositionChange = Partial<
  Pick<ActivityChangeFields, "startAt" | "endAt" | "capacity">
>;
export type ManagedReviewProof = {
  hash: string;
  sessions: (ManagedSessionLocation & {
    activityId: string;
    meetingPoint?: string | null;
  })[];
  positions: {
    activityId: string;
    sessionId: string;
    positionId: string;
    name: string;
    description?: string | null;
    capacity?: number | null;
    startAt?: string | null;
    endAt?: string | null;
  }[];
  registrationForm:
    | import("../../.generated/shared/types").AppManagedRegistrationFormDto
    | null;
  qualificationRules: {
    ruleSets: {
      scope: { positionId: string | null; sessionId: string | null };
      rules: {
        ruleTypeCode:
          | "grade"
          | "gender"
          | "organization"
          | "certificate"
          | "training"
          | "age"
          | "insurance";
        enforcementCode: "block" | "warn";
        message: string | null;
        codes?: string[];
        minYears?: number | null;
        maxYears?: number | null;
      }[];
    }[];
  };
  templateResolution: {
    templateVersionId?: string | null;
    sessions: unknown[];
  };
};
export type ManagedReviewRequest = {
  operationKey: string;
  confirmation: true;
  expectedInitialDraftHash: string;
  expectedRegistrationFormVersion: number | null;
};
export type ManagedChangeState = {
  initialDraftConfirmation?: ManagedReviewProof;
  gradeCodes?: string[];
  draftCreationMode?: "template" | "direct" | "managed";
  counts?: { sessions?: number };
  activity: ActivityChangeFields & {
    isPublicRegistration?: boolean;
    activityTypeCode?: string;
    genderRequirementCode?: string | null;
    requiresInsurance?: boolean;
    registrationModeCode?: ActivityRegistrationMode | null;
    registrationDeadline?: string | null;
    registrationNotes?: string | null;
    visibilityCode?: ActivityVisibility | null;
    isOnline: boolean;
    locationLongitude?: number | null;
    locationLatitude?: number | null;
    defaultLocationRequired?: boolean | null;
    defaultCheckInRadiusMeters?: number | null;
    updatedAt: string;
    organizationId: string;
    locationSupplement: string | null;
    allocationModeCode: string;
    content?: unknown;
    coverImageUrl?: string | null;
    galleryImageUrls?: string[];
    contentImageUrls?: Record<string, unknown>;
    id: string;
    statusCode: string;
  };
  initiator: { id: string } | null;
  myResponsibility: { responsibilityType: "owner" | "collaborator" } | null;
  publishReview: {
    status: PublishReviewStatus | null;
    latestRequestId: string | null;
    reviewNote?: string | null;
    emergencyDraft?: boolean;
  };
};
export const getManagedChangeState = (
  id: string,
  includeInitialDraftConfirmation = false
) =>
  http.request<ApiEnvelope<ManagedChangeState>>(
    "get",
    managedActivity(id),
    includeInitialDraftConfirmation
      ? { params: { includeInitialDraftConfirmation: true } }
      : undefined
  );
// AppManagedActivitiesController 的本人草稿接口。权限由当前队员身份与草稿状态共同决定。
export type DraftSessionInput = {
  code: string;
  name: string;
  startAt: string;
  endAt: string;
  locationText: string;
  locationSupplement?: string;
  longitude?: number;
  latitude?: number;
  capacity: number | null;
  checkInOpenAt: string;
  checkInCloseAt: string;
  checkOutOpenAt: string;
  checkOutCloseAt: string;
  locationRequired: boolean;
  radiusMeters?: number;
};
export const updateManagedDraft = (
  id: string,
  data: ActivityChangePatch & {
    gradeCodes?: string[];
    genderRequirementCode?: string;
    requiresInsurance?: boolean;
    registrationModeCode?: ActivityRegistrationMode;
    registrationDeadline?: string | null;
    registrationNotes?: string;
    visibilityCode?: ActivityVisibility;
    expectedUpdatedAt: string;
    isOnline?: boolean;
    defaultLocationRequired?: boolean;
    defaultCheckInRadiusMeters?: number | null;
  }
) =>
  http.request<ApiEnvelope<ManagedChangeState>>("patch", managedActivity(id), {
    data
  });
export const createDraftSession = (id: string, data: DraftSessionInput) =>
  http.request<ApiEnvelope<ManagedSessionLocation>>(
    "post",
    managedSessions(id),
    { data }
  );
type DraftPosition = { positionId: string; name: string; code: string };
const draftPositions = (id: string, sessionId: string) =>
  managedSessions(id) + "/" + encodeURIComponent(sessionId) + "/positions";
export const getDraftPositions = (id: string, sessionId: string, page = 1) =>
  http.request<ApiEnvelope<{ items: DraftPosition[]; total: number }>>(
    "get",
    draftPositions(id, sessionId),
    { params: { page, pageSize: 20 } }
  );
export const createDraftPosition = (
  id: string,
  sessionId: string,
  name: string,
  capacity: number | null
) =>
  http.request<ApiEnvelope<DraftPosition>>(
    "post",
    draftPositions(id, sessionId),
    {
      data: { code: "member", name, attendanceRoleCode: "member", capacity }
    }
  );
export type MetricOption = {
  id: string;
  code: string;
  name: string;
  definitionHash: string;
  schemaVersion: 1;
  version: number;
};
export type ManagedMetric = {
  activityId: string;
  metricSelectionRevision: number;
  metricRequirementCode: "unconfigured" | "not_required" | "required";
  metricSetPointer: Omit<MetricOption, "name"> | null;
  metricSetName: string | null;
  selectable: boolean;
};
export const getManagedMetric = (id: string) =>
  http.request<ApiEnvelope<ManagedMetric>>(
    "get",
    managedActivity(id) + "/metric-selection"
  );
export async function getManagedMetricOptions(organizationId: string) {
  const items: MetricOption[] = [];
  for (let page = 1; page <= 10; page++) {
    const { code, data } = await http.request<
      ApiEnvelope<{ items: MetricOption[]; total: number }>
    >("get", managedActivities + "/metric-set-options", {
      params: { organizationId, page, pageSize: 100 }
    });
    if (code !== 0) break;
    items.push(...data.items);
    if (items.length === data.total) return items;
    if (!data.items.length) break;
  }
  throw new Error("指标选项读取不完整");
}
export function saveManagedMetric(
  id: string,
  expectedRevision: number,
  selected: MetricOption | null
) {
  const metricSetPointer = selected
    ? {
        id: selected.id,
        code: selected.code,
        version: selected.version,
        schemaVersion: selected.schemaVersion,
        definitionHash: selected.definitionHash
      }
    : null;
  return http.request<
    ApiEnvelope<Pick<ManagedMetric, "activityId" | "metricSelectionRevision">>
  >("put", managedActivity(id) + "/metric-selection", {
    data: {
      expectedRevision,
      operationKey: crypto.randomUUID(),
      metricSelection: {
        metricRequirementCode: metricSetPointer ? "required" : "not_required",
        metricSetPointer
      }
    }
  });
}
export const submitManagedDraft = (id: string, data: ManagedReviewRequest) =>
  http.request<
    ApiEnvelope<
      PublishReview & {
        operationKey: string;
        expectedRegistrationFormVersion?: number | null;
      }
    >
  >("post", managedActivity(id) + "/publish-reviews", { data });
const managedSessions = (id: string) => managedActivity(id) + "/sessions";
export const sessionLocationPageSize = 20;
export const getManagedSessionLocations = (id: string, page: number) =>
  http.request<ApiEnvelope<{ items: ManagedSessionLocation[]; total: number }>>(
    "get",
    managedSessions(id),
    { params: { page, pageSize: sessionLocationPageSize } }
  );
export const updateDraftSessionLocation = (
  id: string,
  sessionId: string,
  data: SessionLocationPatch
) =>
  http.request<ApiEnvelope<ManagedSessionLocation>>(
    "patch",
    managedSessions(id) + "/" + encodeURIComponent(sessionId),
    { data }
  );
export const submitPublishedChange = (
  id: string,
  activityPatch: ActivityChangePatch,
  sessionUpdates: (SessionChange & { sessionId: string })[],
  positionUpdates: (PositionChange & {
    sessionId: string;
    positionId: string;
  })[]
) =>
  http.request<ApiEnvelope<PublishReview>>(
    "post",
    managedActivity(id) + "/change-reviews",
    {
      data: {
        operationKey: crypto.randomUUID(),
        confirmation: true,
        activityPatch,
        sessions: { create: [], update: sessionUpdates, cancel: [] },
        positions: { create: [], update: positionUpdates, cancel: [] }
      }
    }
  );
