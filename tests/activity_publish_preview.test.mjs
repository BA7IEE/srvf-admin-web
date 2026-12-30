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

test("直发的报名方式不含录取规则，须从已核实的当前稿识别录取顺序", () => {
  assert.equal(state.previewRegistration("open_apply"), "开放申请");
  assert.doesNotMatch(
    state.previewRegistration("open_apply"),
    /先到先得|候补|录取|审核/
  );
  assert.equal(state.previewRegistration("admin_only"), "由管理员安排");
  assert.equal(state.previewRegistration("invitation_only"), "仅限邀请");
  assert.equal(state.previewRegistration("paused"), "暂停报名");
  assert.doesNotMatch(
    state.previewRegistration("future"),
    /录取|候补|自动|审核/
  );
  const open = { registrationModeCode: "open_apply" };
  const first = { allocationModeCode: "first_come" };
  const simple = { ...first, instance: open };
  const managed = { ...first, ...open };
  for (const source of [simple, managed]) {
    assert.equal(state.draftUsesFirstCome(source), true);
    for (const allocationModeCode of [
      undefined,
      "lottery",
      "qualification_rank"
    ]) {
      assert.equal(
        state.draftUsesFirstCome({ ...source, allocationModeCode }),
        false
      );
    }
  }
  assert.equal(state.draftUsesFirstCome(draft), false);
  assert.equal(state.draftUsesFirstCome(first), false);
});

test("人数属于变更提醒，公开报名的招募提示不据此承诺人数、送达或渠道", () => {
  for (const recipientCount of [0, 8, undefined]) {
    for (const visibilityCode of ["internal", "department"]) {
      const text = state.recruitmentNotice({
        registrationModeCode: "open_apply",
        isPublicRegistration: true,
        recipientCount,
        visibilityCode
      });
      assert.match(text, /发布时可能.*活动可见范围内的队员.*招募通知/);
      assert.doesNotMatch(text, /\d|不会|不发送|已通知|送达|微信|短信|全部/);
    }
  }
});

test("只在明确非公开招募时排除招募，不承诺不发其他通知", () => {
  for (const registrationModeCode of [
    "admin_only",
    "invitation_only",
    "paused"
  ]) {
    const saved = { registrationModeCode, isPublicRegistration: false };
    assert.equal(state.recruitmentNotice(saved), "发布时不发送公开招募通知。");
    assert.match(
      state.submissionNotice(saved),
      /送审时不会招募.*发布时不发送公开招募通知/
    );
  }
  for (const unknown of [
    undefined,
    { registrationModeCode: "invitation_only" },
    { registrationModeCode: "open_apply", isPublicRegistration: false },
    { isPublicRegistration: false, registrationModeCode: "future" },
    { isPublicRegistration: true, registrationModeCode: "admin_only" },
    { recipientCount: 0 }
  ]) {
    const message = state.submissionNotice(unknown);
    assert.match(
      message,
      /保存草稿和送审时不会招募.*发布.*可能.*可见范围内的队员/
    );
    assert.doesNotMatch(message, /不发送|0 人|已发出/);
  }
});

test("直发核对活动号、承办组织、受众及招募设置，同名部门不能代替部门号", () => {
  const saved = {
    activityId: "mine",
    organizationId: "department-a",
    visibilityCode: "department",
    registrationModeCode: "admin_only"
  };
  const target = {
    ...saved,
    organizationName: "培训部",
    isPublicRegistration: false
  };
  const verify = (data, expected = saved) =>
    state.checkPublishAudience(data, expected);
  assert.doesNotThrow(() => verify(target));
  assert.doesNotThrow(() => verify(target, target));
  for (const change of [
    { activityId: "other" },
    { organizationId: "department-b" },
    { organizationId: "" },
    { visibilityCode: "internal" },
    { visibilityCode: undefined },
    { visibilityCode: "unknown" },
    { registrationModeCode: "open_apply" }
  ]) {
    assert.throws(() => verify({ ...target, ...change }), /发布范围/);
  }
  assert.throws(
    () => verify({ ...target, isPublicRegistration: true }, target),
    /发布范围/
  );
  const legacy = { ...saved, visibilityCode: null };
  assert.throws(() => verify(target, legacy), /发布范围/);
  assert.doesNotThrow(() =>
    verify({ ...target, visibilityCode: "internal" }, legacy)
  );
  assert.throws(
    () => verify({ ...target, visibilityCode: undefined }, legacy),
    /发布范围/
  );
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
