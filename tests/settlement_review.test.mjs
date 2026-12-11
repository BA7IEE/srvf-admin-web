import test from "node:test";
import assert from "node:assert/strict";
import {
  reviewCommand,
  reviewStage,
  reviewStatus,
  stagePermission
} from "../src/views/srvf/workbench/settlement-review/state.ts";

const row = {
  settlementVersionId: "settlement-version-1",
  statusCode: "submitted",
  submittedBy: { id: "organizer" },
  reviewStage: "first"
};
const detail = {
  version: {
    id: row.settlementVersionId,
    statusCode: "submitted",
    evidenceSealId: "evidence-seal-1",
    evidenceRevision: 2,
    populationRevision: 3,
    workflowRevision: 4,
    contentHash: "frozen-hash"
  }
};
const first = permission => permission === stagePermission.first;
const final = permission => permission === stagePermission.final;

test("stage buttons require the matching permission, exact version and a distinct account", () => {
  assert.equal(reviewStage(row, detail, "first-reviewer", first), "first");
  assert.equal(reviewStage(row, detail, "organizer", first), null);
  assert.equal(reviewStage(row, detail, "", first), null);
  assert.equal(
    reviewStage(row, detail, "viewer", () => false),
    null
  );
  assert.equal(reviewStage(row, detail, "final-reviewer", final), null);
  assert.equal(
    reviewStage(
      { ...row, reviewStage: "final" },
      detail,
      "final-reviewer",
      final
    ),
    "final"
  );
  assert.equal(
    reviewStage(
      { ...row, settlementVersionId: "another" },
      detail,
      "first-reviewer",
      first
    ),
    null
  );
  assert.equal(
    reviewStage(
      row,
      { version: { ...detail.version, statusCode: "returned" } },
      "first-reviewer",
      first
    ),
    null
  );
});

test("review writes carry the content and all revisions displayed from the selected version", () => {
  const command = reviewCommand(detail, "same-request", "核对结果");
  assert.deepEqual(command, {
    operationKey: "same-request",
    evidenceSealId: "evidence-seal-1",
    evidenceRevision: 2,
    populationRevision: 3,
    workflowRevision: 4,
    contentHash: "frozen-hash",
    note: "核对结果"
  });
  assert.equal(
    Object.hasOwn(reviewCommand(detail, "same-request", ""), "note"),
    false
  );
});

test("approval and posting both have to be confirmed before reporting ledger effect", () => {
  assert.equal(reviewStatus(row), "待首审");
  assert.equal(reviewStatus({ ...row, reviewStage: "final" }), "待终审");
  assert.equal(reviewStatus({ ...row, statusCode: "returned" }), "已退回");
  const approved = { ...row, statusCode: "approved", reviewStage: null };
  assert.equal(reviewStatus(approved), "终审通过，尚未入账");
  assert.equal(
    reviewStatus({ ...approved, postingBatchStatusCode: "ready" }),
    "终审通过，尚未入账"
  );
  assert.equal(
    reviewStatus({ ...approved, postingBatchStatusCode: "committed" }),
    "已正式入账"
  );
});
