import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const views = [
  "../src/views/srvf/activities-domain/activities/cockpit.vue",
  "../src/views/srvf/workbench/index.vue"
];

for (const view of views) {
  test(`${view.split("/").at(-1)} uses permission-gated waitlist actions`, () => {
    const source = readFileSync(new URL(view, import.meta.url), "utf8").replace(
      /\s+/g,
      " "
    );
    assert.ok(
      /regCanReject && registrationIsRejectable\(row.statusCode\)/.test(source),
      "the expected row action gate is missing"
    );
    assert.ok(
      /regCanCancel && registrationIsCancellable\(row.statusCode\)/.test(
        source
      ),
      "the expected row action gate is missing"
    );
    assert.ok(
      /regCanApprove && row.statusCode === 'pending'/.test(source),
      "the expected row action gate is missing"
    );
  });
}

test("the supported statuses match the server's single-row transitions", async () => {
  const { registrationIsRejectable, registrationIsCancellable } =
    await import("../src/views/srvf/activities-domain/registrations/utils/row-actions.ts");
  const states = [
    "pending",
    "pass",
    "waitlisted",
    "reject",
    "cancelled",
    "unknown"
  ];
  assert.deepEqual(states.filter(registrationIsRejectable), [
    "pending",
    "waitlisted"
  ]);
  assert.deepEqual(states.filter(registrationIsCancellable), [
    "pending",
    "pass",
    "waitlisted"
  ]);
});
