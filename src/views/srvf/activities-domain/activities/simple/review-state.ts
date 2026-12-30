import type {
  ActivityPublishReviewResponseDto,
  AdminSimpleDraftResponseDto,
  ManagedActivityReviewContext,
  AdminSubmitSimpleActivityReviewDto,
  ConfirmedSimpleReviewBody
} from "@/api/srvf-simple-activity";

export type ReviewReceipt = Pick<
  ActivityPublishReviewResponseDto,
  "id" | "status" | "requestVersion" | "submittedAt"
>;
export type PendingReview = {
  body: AdminSubmitSimpleActivityReviewDto;
  receipt?: ReviewReceipt;
  keyConflict?: boolean;
  pendingConflict?: boolean;
  validationRejected?: true;
  readOnly?: boolean;
};

export function validDraftHash(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export class ReviewDataError extends Error {}

// 旧简单草稿可能附带转交前的最近一次申请。单靠草稿可读，不能把该申请归给现任。
export function needsHistoryCheck(
  review: AdminSimpleDraftResponseDto["review"]
) {
  return (
    !!review && ["returned", "withdrawn", "cancelled"].includes(review.status)
  );
}

export function matchesManagedHistory(
  draft: AdminSimpleDraftResponseDto,
  detail: ManagedActivityReviewContext,
  memberId: string
) {
  const review = draft.review;
  const managed = detail?.publishReview;
  return (
    !!memberId &&
    detail?.initiator?.id === memberId &&
    detail.activity?.id === draft.activityId &&
    detail.activity.organizationId === draft.organizationId &&
    detail.activity.statusCode === draft.statusCode &&
    !!review?.id &&
    managed?.latestRequestId === review.id &&
    managed.requestType === review.requestType &&
    managed.status === review.status
  );
}

/** Join two independently authorized reads; a newer or unrelated review is not this reason. */
export function readReturnedReviewNote(
  draft: AdminSimpleDraftResponseDto,
  detail: unknown
): string | null {
  const record = (value: unknown): Record<string, unknown> | null =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  const data = record(detail);
  const activity = record(data?.activity);
  const review = record(data?.publishReview);
  if (
    draft.review?.status !== "returned" ||
    !activity ||
    !review ||
    activity.id !== draft.activityId ||
    activity.organizationId !== draft.organizationId ||
    activity.statusCode !== draft.statusCode ||
    review.latestRequestId !== draft.review.id ||
    review.requestType !== draft.review.requestType ||
    review.status !== "returned"
  )
    throw new ReviewDataError(
      "审核或活动状态已变化，退回原因与当前详情不一致。请刷新活动后重新核对。"
    );
  if (review.reviewNote !== null && typeof review.reviewNote !== "string")
    throw new ReviewDataError("退回原因数据不完整，请重新读取或联系审核人员。");
  return typeof review.reviewNote === "string" && review.reviewNote.trim()
    ? review.reviewNote
    : null;
}

export function isVersionedReviewBody(
  body: AdminSubmitSimpleActivityReviewDto
): body is ConfirmedSimpleReviewBody {
  return body.confirmation === true && validDraftHash(body.expectedDraftHash);
}

/** One complete successful GET/PUT response, never a mixture of read sources. */
export function reviewDraft(
  data: AdminSimpleDraftResponseDto,
  activityId: string
) {
  if (data.activityId !== activityId || !validDraftHash(data.draftHash))
    throw new ReviewDataError("未取得本活动有效的草稿版本，请重新读取后核对。");
  return structuredClone(data);
}

export function confirmedReviewBody(
  draft: AdminSimpleDraftResponseDto,
  activityId: string,
  operationKey: string
): ConfirmedSimpleReviewBody {
  if (draft.activityId !== activityId || !validDraftHash(draft.draftHash))
    throw new ReviewDataError("无法提交未核对的草稿版本。");
  return Object.freeze({
    operationKey,
    confirmation: true,
    expectedDraftHash: draft.draftHash
  });
}

// 只用于新发起的首次发布。保存、变更、退回和原操作回执核对不受当前时点限制。
export function initialTimeIssue(
  endAt: string,
  deadline: string | null | undefined,
  now = Date.now()
) {
  const end = Date.parse(endAt);
  if (!Number.isFinite(end)) return "活动结束时间无效";
  if (end <= now) return "活动结束时间已过";
  if (deadline != null) {
    const at = Date.parse(deadline);
    if (!Number.isFinite(at) || at > end)
      return "报名截止时间无效或晚于活动结束";
    if (at < now) return "报名截止时间已过";
  }
  return "";
}

/** Only locally observable conditions; policy/identity/snapshot validation stays server-side. */
export function reviewIssues(
  draft: AdminSimpleDraftResponseDto,
  locationError: typeof import("../utils/activity-defaults").locationError,
  now = Date.now()
) {
  const issues: string[] = [];
  if (!validDraftHash(draft.draftHash))
    issues.push("未取得有效的草稿版本，请重新读取后核对。");
  if (draft.statusCode !== "draft")
    issues.push("活动已不在草稿阶段，请刷新后按当前状态处理。");
  if (draft.review?.status === "pending")
    issues.push("已有发布审核正在处理，请等待审核结果。");
  if (!draft.editable)
    issues.push(
      draft.selectedTemplateVersionId
        ? "当前草稿不可编辑，请核实审核状态、修改权限和模板是否仍然启用。"
        : "当前草稿不可编辑，请核实审核状态和修改权限。"
    );
  if (!draft.title.trim()) issues.push("请先完善活动标题，再保存草稿。");
  const primary = draft.places?.find(place => place.roleCode === "primary");
  const issue = locationError(
    !!draft.isOnline,
    draft.location,
    primary?.inline?.coordinate
  );
  if (issue) issues.push(`${issue}，保存草稿后再提交。`);
  const start = Date.parse(draft.startAt),
    end = Date.parse(draft.endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end)
    issues.push("开始和结束时间无效，请修改并保存草稿。");
  else {
    const problem = initialTimeIssue(
      draft.endAt,
      draft.instance.registrationDeadline,
      now
    );
    if (problem) issues.push(problem + "，请修改并保存草稿。");
  }
  return issues;
}

/** 只能证明本标签首次提交内容未被接受。重放遭拒无法排除更早的写入。 */
export function firstSubmissionRejected(error: unknown, recovering: boolean) {
  const response = (
    error as {
      response?: {
        status?: number;
        data?: { code?: number; message?: unknown };
      };
    }
  )?.response;
  if (recovering || response?.status !== 400) return false;
  const { code, message } = response.data ?? {};
  // 旧版服务不识别版本约束时仍保留原请求，不能据此改用无版本提审。
  if (code === 40000)
    return !(
      typeof message === "string" && message.includes("expectedDraftHash")
    );
  // 起止时间、报名截止、岗位时间与名额、场次时间窗口校验。
  return (
    code !== undefined && [20015, 20016, 20017, 20018, 20135].includes(code)
  );
}

export function reviewFailure(error: unknown) {
  const response = (
    error as { response?: { status?: number; data?: { code?: number } } }
  )?.response;
  if (!response?.status || response.status >= 500) return "uncertain";
  if (response.status === 409) {
    if (response.data?.code === 20143) return "key-conflict";
    if (response.data?.code === 20032) return "pending";
    if (response.data?.code === 20255) return "stale";
    if (response.data?.code === 20256) return "professional";
  }
  return "rejected";
}

/** No raw proposal snapshots or tokens: same-tab, account/activity-scoped recovery only. */
export function reviewRecoveryStore(
  session: Storage,
  origin: string,
  userId: string,
  activityId: string,
  memberId?: string
) {
  const previous = `srvf:simple-review:v1:${encodeURIComponent(origin)}:admin-v1:${encodeURIComponent(userId)}:${encodeURIComponent(activityId)}`;
  const key = memberId
    ? `${previous}:member:${encodeURIComponent(memberId)}`
    : previous;
  return {
    read(): PendingReview | null {
      const current = session.getItem(key);
      // 老记录没有提交时的队员身份，只允许核对当前活动状态，不重放也不回显旧回执。
      const unbound = current === null && key !== previous;
      const raw = unbound ? session.getItem(previous) : current;
      if (!raw) return null;
      const value: PendingReview = JSON.parse(raw);
      const b = value?.body;
      if (
        !b ||
        ![
          "confirmation,operationKey",
          "confirmation,expectedDraftHash,operationKey"
        ].includes(Object.keys(b).sort().join(",")) ||
        (Object.hasOwn(b, "expectedDraftHash") &&
          !validDraftHash(b.expectedDraftHash)) ||
        typeof b.operationKey !== "string" ||
        b.operationKey.length < 8 ||
        b.operationKey.length > 128 ||
        b.confirmation !== true ||
        (value.receipt !== undefined &&
          (!value.receipt ||
            typeof value.receipt.id !== "string" ||
            !Number.isInteger(value.receipt.requestVersion) ||
            value.receipt.requestVersion < 1 ||
            !Number.isFinite(Date.parse(value.receipt.submittedAt)) ||
            ![
              "pending",
              "approved",
              "returned",
              "withdrawn",
              "cancelled"
            ].includes(value.receipt.status))) ||
        (value.keyConflict !== undefined &&
          typeof value.keyConflict !== "boolean") ||
        (value.pendingConflict !== undefined &&
          typeof value.pendingConflict !== "boolean") ||
        (value.validationRejected !== undefined &&
          (value.validationRejected !== true ||
            !isVersionedReviewBody(b) ||
            value.receipt ||
            value.pendingConflict ||
            value.keyConflict))
      )
        throw new Error(
          "无法读取上次提交的记录，请保留此页面并联系管理员核对。"
        );
      return unbound ? { body: b, readOnly: true } : value;
    },
    write(value: PendingReview) {
      if (value.readOnly) throw new ReviewDataError("旧申请只能查询当前进度。");
      session.setItem(key, JSON.stringify(value));
    },
    markRejected(value: PendingReview) {
      const active = this.read();
      if (
        !active ||
        active.readOnly ||
        active.receipt ||
        active.pendingConflict ||
        active.keyConflict ||
        !isVersionedReviewBody(active.body) ||
        active.body.operationKey !== value.body.operationKey ||
        active.body.expectedDraftHash !== value.body.expectedDraftHash
      )
        throw new ReviewDataError("待核对的申请已变化，请重新读取。");
      this.write({ body: active.body, validationRejected: true });
    },
    archiveReceipt(value: PendingReview) {
      if (!value.receipt)
        throw new Error("无法确认这次提交的结果，请刷新核对。");
      const receiptKey = key.replace(
        "srvf:simple-review:",
        "srvf:simple-review-receipt:"
      );
      session.setItem(
        `${receiptKey}:${encodeURIComponent(value.body.operationKey)}`,
        JSON.stringify(value)
      );
    },
    clear(value?: PendingReview) {
      const slot = value?.readOnly ? previous : key;
      if (value) {
        const stored = session.getItem(slot);
        if (
          stored &&
          JSON.parse(stored)?.body?.operationKey !== value.body.operationKey
        )
          throw new ReviewDataError("待核对的申请已变化，请重新读取。");
      }
      session.removeItem(slot);
    }
  };
}
