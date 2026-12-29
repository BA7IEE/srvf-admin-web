import assert from "node:assert/strict";
import { test } from "node:test";
import * as state from "../src/views/srvf/activities-domain/activities/simple/state.ts";

const draft = {
  allocationModeCode: "first_come",
  instance: { registrationModeCode: "admin_only" },
  isOnline: false,
  locationSupplement: null,
  places: [
    { roleCode: "meeting", inline: { instruction: "另一个用途" } },
    { roleCode: "primary", inline: { instruction: "东岸二组，装备区集合" } }
  ]
};

test("单场集合点只沿用主地点，线上或其他用途说明不得冒充集合点", () => {
  const point = d => state.draftPoint(d);
  assert.equal(point(draft), "东岸二组，装备区集合");
  assert.equal(
    point({ ...draft, locationSupplement: "  新集合点  " }),
    "新集合点"
  );
  assert.equal(
    point({ ...draft, locationSupplement: "  " }),
    "东岸二组，装备区集合"
  );
  assert.equal(point({ ...draft, isOnline: true }), "");
  assert.equal(point({ ...draft, places: draft.places.slice(0, 1) }), "");
});

test("报名入口与录取顺序分开解释，缺报名方式不猜公开、候补或管理员安排", () => {
  const show = registrationModeCode =>
    state.draftRegistration({ ...draft, instance: { registrationModeCode } });
  assert.equal(show("admin_only"), "由管理员安排");
  assert.match(show("open_apply"), /公开报名.*先到先得/);
  assert.doesNotMatch(show("open_apply"), /候补/);
  assert.match(show("paused"), /暂停报名/);
  assert.match(show("invitation_only"), /仅限邀请/);
  assert.doesNotMatch(show(undefined), /暂未设置|先到先得|公开|候补|管理员/);
});

test("发布预览必须有有效场次，简单草稿的集合点不能从表单补进预览", () => {
  const point = "东岸二组，装备区集合";
  const session = { sessionId: "main", locationSupplement: point };
  const preview = {
    overview: { locationSupplement: point },
    sessions: [session]
  };
  const verify = data =>
    state.checkPublishPreview(data, { point, sessionId: "main" });
  assert.doesNotThrow(() => verify(preview));
  assert.throws(() => verify({ ...preview, sessions: [] }), /场次/);
  assert.throws(
    () =>
      verify({ ...preview, sessions: [{ ...session, sessionId: "other" }] }),
    /场次/
  );
  assert.throws(
    () => verify({ ...preview, overview: { locationSupplement: "" } }),
    /集合点/
  );
  assert.throws(
    () =>
      verify({
        ...preview,
        sessions: [{ ...session, locationSupplement: "" }]
      }),
    /集合点/
  );
  assert.doesNotThrow(() =>
    state.checkPublishPreview(
      {
        ...preview,
        sessions: [
          session,
          { sessionId: "second", locationSupplement: "训练场" }
        ]
      },
      {}
    )
  );
});
