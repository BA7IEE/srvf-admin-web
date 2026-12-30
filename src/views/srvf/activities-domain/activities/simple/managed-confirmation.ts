import type {
  ManagedChangeState,
  ManagedReviewRequest
} from "@/api/srvf-activity-publish-review";

export function confirmationFor(draft: ManagedChangeState) {
  const proof = draft.initialDraftConfirmation;
  if (
    !proof ||
    !/^[a-f0-9]{64}$/.test(proof.hash) ||
    !Array.isArray(proof.sessions) ||
    !proof.sessions.length ||
    !proof.sessions.every(
      s => s.activityId === draft.activity.id && s.sessionId
    ) ||
    (draft.counts?.sessions != null &&
      draft.counts.sessions !== proof.sessions.length) ||
    !Array.isArray(proof.positions) ||
    !proof.positions.every(
      p =>
        p.activityId === draft.activity.id &&
        proof.sessions.some(s => s.sessionId === p.sessionId)
    ) ||
    !Array.isArray(proof.qualificationRules?.ruleSets) ||
    !Array.isArray(proof.templateResolution?.sessions) ||
    !Array.isArray(draft.activity.galleryImageUrls)
  )
    return;
  const form = proof.registrationForm;
  if (
    form !== null &&
    (!form ||
      !Number.isSafeInteger(form.version) ||
      form.version < 1 ||
      !Array.isArray(form.fields))
  )
    return;
  return proof;
}

// 只存本标签页的恢复条件。重读到下一轮后，不把上轮操作号套到新一轮。
export function reviewAttempt(
  storage: Storage,
  user: string,
  member: string,
  draft: ManagedChangeState
) {
  const proof = confirmationFor(draft);
  if (!proof) throw new Error("missing confirmation");
  const key =
    "srvf:own-review:" + JSON.stringify([user, member, draft.activity.id]);
  const previous = draft.publishReview.latestRequestId ?? null;
  const hash = proof.hash;
  const version = proof.registrationForm?.version ?? null;
  const raw = storage.getItem(key);
  const prior =
    raw === null
      ? null
      : (JSON.parse(raw) as {
          previous: string | null;
          body: ManagedReviewRequest;
          conflict?: boolean;
        });
  const retry = prior?.previous === previous;
  const blocked =
    retry &&
    (prior.conflict ||
      prior.body.expectedInitialDraftHash !== hash ||
      prior.body.expectedRegistrationFormVersion !== version ||
      prior.body.confirmation !== true ||
      typeof prior.body.operationKey !== "string" ||
      !prior.body.operationKey);
  const body: ManagedReviewRequest = {
    operationKey: retry ? prior.body.operationKey : crypto.randomUUID(),
    confirmation: true,
    expectedInitialDraftHash: hash,
    expectedRegistrationFormVersion: version
  };
  const record = JSON.stringify({ previous, body });
  return {
    body,
    retry,
    blocked,
    start() {
      if (blocked || storage.getItem(key) !== raw) return false;
      storage.setItem(key, record);
      return storage.getItem(key) === record;
    },
    finish(conflict = false) {
      if (storage.getItem(key) !== record) return;
      if (conflict)
        storage.setItem(
          key,
          JSON.stringify({ previous, body, conflict: true })
        );
      else storage.removeItem(key);
    }
  };
}

// 仅作用于这次核对弹窗。按住入口回车时，重复事件可能落到刚挂载的确认按钮。
export function protectReviewKeys(body: HTMLElement) {
  const dialog = body.closest<HTMLElement>(".managed-review-dialog");
  const readFirst = () => {
    queueMicrotask(() => {
      if (dialog && document.activeElement === dialog) body.focus();
    });
  };
  const blockRepeat = (event: KeyboardEvent) => {
    if (event.key === "Enter" && event.repeat) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  dialog?.addEventListener("focus", readFirst, { once: true });
  dialog?.addEventListener("keydown", blockRepeat, { capture: true });
  return () => {
    dialog?.removeEventListener("focus", readFirst);
    dialog?.removeEventListener("keydown", blockRepeat, { capture: true });
  };
}
