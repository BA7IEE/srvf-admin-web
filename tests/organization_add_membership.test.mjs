import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const location = "../src/views/srvf/base-data/organizations/";
const form = readFileSync(
  new URL(location + "add-member-form.vue", import.meta.url),
  "utf8"
);
const drawer = readFileSync(
  new URL(location + "members-drawer.vue", import.meta.url),
  "utf8"
);

test("adding an organization member searches the authorized ACTIVE member directory", () => {
  assert.ok(
    /<MemberSearchSelect\s[^>]*active-only/.test(form),
    "missing shared scoped member search"
  );
  assert.ok(
    !drawer.includes("getOrgScopedMemberOptions"),
    "must not limit an add to people already in the target organization"
  );
  assert.ok(
    drawer.includes("if (!hasPerms(memberReadCode))"),
    "must keep the existing member read boundary"
  );
});

test("adding a primary membership does not route the write through transfer", () => {
  assert.ok(form.includes("已有主属"));
  assert.ok(drawer.includes("await createMemberMembership(cur.memberId"));
  assert.ok(!drawer.includes("await transferMembership"));
});
