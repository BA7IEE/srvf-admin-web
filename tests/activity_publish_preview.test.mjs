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
  assert.match(show("open_apply"), /设置.*发布后.*实际报名入口/);
  assert.match(
    state.submissionNotice({ registrationModeCode: "open_apply" }),
    /若发布时开放招募/
  );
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
    if (unknown?.isPublicRegistration === false) {
      assert.match(message, /送审时不会招募.*发布时不发送公开招募通知/);
      assert.doesNotMatch(message, /可能通知|可能向|已发出/);
      continue;
    }
    assert.match(
      message,
      /保存草稿和送审时不会招募.*发布.*可能.*可见范围内的队员/
    );
    assert.doesNotMatch(message, /不发送|0 人|已发出/);
  }
});

test("本次核对按实际公开标记，旧审批快照的未知方式不代替发布配置", () => {
  const old = { registrationModeCode: "open", isPublicRegistration: false };
  assert.match(state.recruitmentNotice(old), /若发布时开放招募，可能通知/);
  for (const registrationModeCode of ["open_apply", "", undefined, "future"]) {
    assert.equal(
      state.recruitmentNotice(
        { registrationModeCode, isPublicRegistration: false },
        "current"
      ),
      "发布时不发送公开招募通知。"
    );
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

test("直发候选与预览均须核实申请入口，简表缺标记不等于关闭", () => {
  const ids = { activityId: "mine", organizationId: "dept" };
  const instance = {
    visibilityCode: "department",
    registrationModeCode: "open_apply"
  };
  const simple = { ...ids, instance };
  const open = { ...ids, ...instance, isPublicRegistration: true };
  const closed = { ...open, isPublicRegistration: false };
  assert.equal(state.participationProblem(instance), "");
  assert.equal(
    state.draftUsesFirstCome({ ...closed, allocationModeCode: "first_come" }),
    false
  );
  assert.doesNotThrow(() => state.checkPublishAudience(open, simple));
  for (const source of [simple, open, closed]) {
    assert.throws(
      () => state.checkPublishAudience(closed, source),
      /申请入口.*关闭.*已停止发布/
    );
  }
  assert.match(state.participationProblem(closed), /申请入口.*关闭/);
  for (const invalid of [undefined, null, 0]) {
    const target = { ...open, isPublicRegistration: invalid };
    assert.equal(state.participationProblem(target), "");
    assert.throws(
      () => state.checkPublishAudience(target, simple),
      /报名或招募设置与草稿不一致/
    );
  }
  for (const mode of ["", "invitation_only", "paused", "admin_only"]) {
    const target = { ...closed, registrationModeCode: mode };
    const source = { ...instance, registrationModeCode: mode || undefined };
    assert.doesNotThrow(() =>
      state.checkPublishAudience(target, { ...ids, instance: source })
    );
  }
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

test("仅受邀联动邀请，放宽查看不重新开放申请，旧方式不被载入覆盖", () => {
  for (const scope of ["internal", "department"]) {
    const original = {
      visibilityCode: scope,
      registrationModeCode: "open_apply"
    };
    const privateDraft = state.changeVisibility(original, "invitation");
    assert.deepEqual(privateDraft, {
      visibilityCode: "invitation",
      registrationModeCode: "invitation_only"
    });
    assert.equal(
      state.changeVisibility(privateDraft, scope).registrationModeCode,
      "invitation_only"
    );
    assert.equal(original.registrationModeCode, "open_apply");
    assert.equal(
      state.changeVisibility({ visibilityCode: "invitation" }, scope)
        .registrationModeCode,
      "invitation_only"
    );
  }
  for (const registrationModeCode of ["paused", "admin_only", undefined]) {
    assert.equal(
      state.changeVisibility(
        { visibilityCode: "internal", registrationModeCode },
        "department"
      ).registrationModeCode,
      registrationModeCode
    );
  }
});

test("模板不返回报名方式，首次仅受邀或已收窄后换模板都不回退为开放", () => {
  const keep = {
    visibilityCode: "department",
    registrationModeCode: "invitation_only"
  };
  assert.equal(
    state.templateParticipation("department", {}).registrationModeCode,
    undefined
  );
  assert.equal(
    state.templateParticipation("invitation", {}).registrationModeCode,
    "invitation_only"
  );
  assert.deepEqual(state.templateParticipation("internal", keep), keep);
  assert.deepEqual(
    state.templateParticipation("department", {
      visibilityCode: "invitation",
      registrationModeCode: "invitation_only"
    }),
    { visibilityCode: "invitation", registrationModeCode: "invitation_only" }
  );
});

test("不能把仅受邀和开放报名同时确认为可发布，预览旧公开标记冲突也须阻断", () => {
  const ids = { activityId: "mine", organizationId: "dept" };
  const saved = {
    ...ids,
    visibilityCode: "invitation",
    registrationModeCode: "invitation_only"
  };
  const check = data =>
    state.checkPublishAudience({ ...saved, ...data }, saved);
  assert.doesNotThrow(() => check({ isPublicRegistration: false }));
  assert.throws(
    () =>
      state.checkPublishAudience(
        { ...saved, isPublicRegistration: true },
        { ...ids, instance: saved }
      ),
    state.PublishAudienceMismatch
  );
  assert.match(
    state.participationProblem({
      ...saved,
      registrationModeCode: "open_apply"
    }),
    /仅限邀请/
  );
  assert.equal(
    state.participationProblem({ visibilityCode: "department" }),
    ""
  );
  assert.equal(
    state.participationProblem({ ...saved, registrationModeCode: "paused" }),
    ""
  );
});

test("旧稿未知或特殊报名方式不猜开放，修改说明不重置授权部门、报名或可见范围", () => {
  const base = {
    title: "旧稿",
    startAt: "2027-01-03T01:00:00Z",
    endAt: "2027-01-03T09:00:00Z",
    visibilityCode: "department",
    organizationId: "team-a",
    location: "线上",
    isOnline: true,
    places: [],
    draftHash: "a".repeat(64)
  };
  for (const registrationModeCode of [
    undefined,
    "admin_only",
    "paused",
    "invitation_only"
  ]) {
    const record = { ...base, registrationModeCode };
    const fields = state.activityFields(record);
    assert.equal(fields.registrationModeCode, registrationModeCode);
    assert.deepEqual(
      state.activityChanges({ ...fields, description: "更新" }, fields),
      { description: "更新" }
    );
    const current = {
      ...base,
      instance: {
        registrationModeCode,
        visibilityCode: "department",
        registrationDeadline: null,
        capacity: null
      }
    };
    const edits = state.fieldsFromDraft(current);
    const saved = state.saveBody(current, { ...edits, description: "更新" });
    assert.equal(edits.registrationModeCode, registrationModeCode);
    for (const key of ["visibilityCode", "registrationModeCode"])
      assert.ok(!(key in saved.instance));
    const next = state.saveBody(current, {
      ...edits,
      ...state.changeVisibility(edits, "invitation")
    });
    assert.equal(next.instance.visibilityCode, "invitation");
    assert.equal(
      next.instance.registrationModeCode ?? registrationModeCode,
      "invitation_only"
    );
  }
});

test("空候选不能代替送审校验，仅受邀旧稿须明确报名方式", () => {
  const settings = {
    visibilityCode: "invitation",
    isPublicRegistration: false
  };
  for (const registrationModeCode of [null, undefined, ""]) {
    const saved = { ...settings, registrationModeCode };
    assert.match(state.publishRegistrationProblem(saved), /未设置.*仅限邀请/);
    assert.equal(state.participationProblem(saved), "");
    for (const visibilityCode of ["department", "internal"])
      assert.equal(
        state.publishRegistrationProblem({ ...saved, visibilityCode }),
        ""
      );
  }
  for (const registrationModeCode of [
    "invitation_only",
    "paused",
    "admin_only"
  ])
    assert.equal(
      state.publishRegistrationProblem({ ...settings, registrationModeCode }),
      ""
    );
});

test("送审比对本人管理详情与简表，不以空候选或简表缺字段推断关闭", () => {
  const instance = {
    visibilityCode: "department",
    registrationModeCode: "open_apply"
  };
  const d = { activityId: "aid", organizationId: "org", instance };
  const a = {
    id: d.activityId,
    organizationId: d.organizationId,
    statusCode: "draft",
    ...instance
  };
  assert.equal(state.simpleReviewProblem(d), "");
  assert.equal(state.simpleReviewProblem(d, a), "");
  assert.equal(
    state.simpleReviewProblem(d, { ...a, isPublicRegistration: true }),
    ""
  );
  assert.match(
    state.simpleReviewProblem(d, { ...a, isPublicRegistration: false }),
    /申请入口已关闭/
  );
  for (const change of [
    { id: "other" },
    { organizationId: "another" },
    { visibilityCode: "internal" },
    { registrationModeCode: "paused" },
    { statusCode: "published" }
  ])
    assert.match(
      state.simpleReviewProblem(d, {
        ...a,
        ...change,
        isPublicRegistration: false
      }),
      /刷新/
    );
  assert.match(
    state.simpleReviewProblem({
      ...d,
      instance: { visibilityCode: "invitation" }
    }),
    /仅限邀请/
  );
});
