import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const registrationFiles = "../src/views/srvf/activities-domain/registrations/";
const form = readFileSync(
  new URL(registrationFiles + "form.vue", import.meta.url),
  "utf8"
);
const hook = readFileSync(
  new URL(registrationFiles + "utils/hook.ts", import.meta.url),
  "utf8"
);
const memberSearch = readFileSync(
  new URL(
    "../src/views/srvf/components/member-search-select.vue",
    import.meta.url
  ),
  "utf8"
);

test("delegated registration uses the existing ACTIVE remote member picker", () => {
  assert.ok(
    /<MemberSearchSelect\s[^>]*active-only/.test(form),
    "missing active remote picker"
  );
  assert.ok(
    !hook.includes("ensureMemberOptions"),
    "must not fetch a fixed initial result set from the dialog hook"
  );
  assert.ok(
    /await getMembers\(\{ q, status: "ACTIVE", pageSize: 100 \}\)/.test(
      memberSearch
    )
  );
});

test("opening delegated registration checks member read permission first", () => {
  const start = hook.indexOf("async function openCreateDialog");
  const opening = hook.slice(
    start,
    hook.indexOf("const requestedActivityId", start)
  );
  assert.ok(
    /if \(!hasPerms\("member.read.record"\)\)/.test(opening),
    "missing existing member read gate"
  );
  assert.ok(
    opening.indexOf("member.read.record") <
      opening.indexOf("ensurePositionOptions()")
  );
});
