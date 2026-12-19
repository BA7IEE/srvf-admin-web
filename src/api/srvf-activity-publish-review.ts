import { http } from "@/utils/http";
import type { ApiEnvelope } from "./user";
import type { ActivityMarkdownContent } from "./srvf-activity";
import type { AdminActivityPublishReviewReadResponseDto } from "../../.generated/admin/types";

/** Fixed ea4a3579 source contract; tests/fixtures/publish-review-contract.txt provenance. */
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
export const getPendingPublishReviews = (page = 1) =>
  http.request<ApiEnvelope<PublishReviewPage>>("get", root, {
    params: { status: "pending", page, pageSize: 20 }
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
};
export const getMyManagedDrafts = (page: number, pageSize: number) =>
  http.request<ApiEnvelope<{ items: ManagedDraftListItem[]; total: number }>>(
    "get",
    managedActivities,
    { params: { statusCode: "draft", page, pageSize } }
  );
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
  }
>;
export type SessionLocationPatch = {
  locationText?: string;
  longitude?: number;
  latitude?: number;
};
export type ManagedSessionLocation = {
  sessionId: string;
  name: string;
  code: string;
  statusCode: string;
  locationText: string;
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
type ManagedChangeState = {
  activity: ActivityChangeFields & {
    allocationModeCode: string;
    content?: unknown;
    coverImageUrl?: string | null;
    id: string;
    statusCode: string;
  };
  initiator: { id: string } | null;
  myResponsibility: { responsibilityType: "owner" | "collaborator" } | null;
  publishReview: {
    status: PublishReviewStatus | null;
    latestRequestId: string | null;
  };
};
export const getManagedChangeState = (id: string) =>
  http.request<ApiEnvelope<ManagedChangeState>>("get", managedActivity(id));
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
