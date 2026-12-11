import test from "node:test";
import assert from "node:assert/strict";
import { normalizeAnnouncementImportNames } from "../src/views/srvf/tools/announcement-import/utils/payload.ts";

test("legacy announcement names normalize without changing role and organization anchors", () => {
  const source = {
    organizations: [{ code: "org-a", name: "甲组织" }],
    positions: [{ memberNo: "A-1", orgCode: "org-a", displayName: "甲" }],
    supervisions: [
      {
        supervisorMemberNo: "B-2",
        orgCode: "org-a",
        displayName: "乙",
        realName: "乙"
      }
    ]
  };
  assert.deepEqual(normalizeAnnouncementImportNames(source), {
    organizations: [{ code: "org-a", name: "甲组织" }],
    positions: [{ memberNo: "A-1", orgCode: "org-a", realName: "甲" }],
    supervisions: [
      { supervisorMemberNo: "B-2", orgCode: "org-a", realName: "乙" }
    ]
  });
  assert.equal(source.positions[0].displayName, "甲");
});

test("current names, including the original validation for invalid null, are forwarded unchanged", () => {
  const source = {
    positions: [{ realName: "丙" }, { realName: null }, { memberNo: "D-1" }],
    supervisions: [{ supervisorMemberNo: "E-1", realName: "戊" }]
  };
  assert.deepEqual(normalizeAnnouncementImportNames(source), source);
  assert.deepEqual(normalizeAnnouncementImportNames({}), {});
});

test("conflicting names fail before preview and never select an anchor implicitly", () => {
  assert.throws(
    () =>
      normalizeAnnouncementImportNames({
        supervisions: [{ realName: "甲", displayName: "乙" }]
      }),
    /分管第 1 行.*不一致/u
  );
});
