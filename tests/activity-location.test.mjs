import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultActivityTime,
  resolveOrganization,
  locationError,
  canPlanDraft,
  canResumeSeparateDraft,
  sessionDefaults
} from "../src/views/srvf/activities-domain/activities/utils/activity-defaults.ts";

test("发起组织仅在已有可选项中默认，显式选择优先，权限丢失不替本人改选", () => {
  const a = { organizationId: "a" },
    b = { organizationId: "b", membershipType: "PRIMARY" };
  assert.equal(resolveOrganization([a, b], "", "a"), "b");
  assert.equal(resolveOrganization([a, b], "a", "b"), "a");
  assert.equal(resolveOrganization([a, { organizationId: "c" }], "", "c"), "c");
  assert.equal(resolveOrganization([a], "", "unknown"), "a");
  assert.equal(resolveOrganization([a], "b", "a"), "");
  assert.equal(resolveOrganization([], "", "b"), "");
});
test("线下缺任何地图事实都会被拦住，线上不带定位", () => {
  const point = { longitude: 114.2, latitude: 22.5 };
  assert.equal(locationError(false, "深圳", point), "");
  for (const invalid of [
    null,
    {},
    { longitude: 0, latitude: 0 },
    { longitude: Infinity, latitude: 1 },
    { ...point, latitude: 91 },
    { latitude: 22 }
  ])
    assert.ok(locationError(false, "输入的地点", invalid));
  assert.ok(locationError(false, "  ", point));
  assert.equal(locationError(true, "企业微信会议", null), "");
  assert.ok(locationError(true, "企业微信会议", point));
  assert.ok(locationError(true, "", null));
});

test("新建活动与手机一致，用北京时间次日 9 至 17 点，跨年不受本机时区影响", () => {
  assert.deepEqual(defaultActivityTime(Date.parse("2026-12-30T16:00Z")), {
    startAt: "2027-01-01T09:00:00",
    endAt: "2027-01-01T17:00:00"
  });
});
test("电脑仅为本人自主编排的草稿打开续编，模板和直接单场草稿保留原编辑页", () => {
  const state = {
    activity: { id: "a", statusCode: "draft" },
    draftCreationMode: "managed",
    initiator: { id: "member" }
  };
  assert.equal(canPlanDraft("a", "member", state), true);
  for (const id of ["other", null, undefined])
    assert.equal(canPlanDraft("a", id, state), false);
  for (const draftCreationMode of ["template", "direct", undefined])
    assert.equal(
      canPlanDraft("a", "member", { ...state, draftCreationMode }),
      false
    );
  assert.equal(
    canPlanDraft("a", "member", {
      ...state,
      activity: { id: "a", statusCode: "published" }
    }),
    false
  );
  assert.equal(canPlanDraft("b", "member", state), false);
});
test("本人删至零场或添至多场后，刷新仍可编排，单场沿用原表单，未知来源和其他账号不放行", () => {
  for (const draftCreationMode of ["direct", "template"]) {
    const state = {
      activity: { id: "a", statusCode: "draft" },
      initiator: { id: "me" },
      draftCreationMode
    };
    for (const sessions of [0, 1, 2, 15, undefined]) {
      const detail = { ...state, counts: { sessions } };
      assert.equal(
        canPlanDraft("a", "me", detail),
        [0, 2, 15].includes(sessions)
      );
      assert.equal(canPlanDraft("a", "other", detail), false);
      assert.equal(
        canPlanDraft("a", "me", { ...detail, draftCreationMode: undefined }),
        false
      );
    }
  }
});
test("有来源的单场抽签和资格排序模板直接进入完整编排，未知来源仍保留原入口", () => {
  for (const allocationModeCode of ["lottery", "qualification_rank"]) {
    const state = {
      activity: { id: "a", statusCode: "draft", allocationModeCode },
      counts: { sessions: 1 },
      initiator: { id: "me" },
      draftCreationMode: "template"
    };
    assert.equal(canPlanDraft("a", "me", state), true);
    assert.equal(
      canPlanDraft("a", "me", { ...state, draftCreationMode: undefined }),
      false
    );
    assert.equal(canPlanDraft("a", "other", state), false);
  }
});
test("只有本人单场草稿的简表明确不适用时才转到完整编排，权限或网络错误保留原错误", () => {
  const state = {
    activity: { id: "a", statusCode: "draft" },
    initiator: { id: "me" },
    counts: { sessions: 1 },
    draftCreationMode: "template"
  };
  const problem = (status = 400, code = 40000) => ({
    response: { status, data: { code } }
  });
  const retry = (s, e = problem()) => canResumeSeparateDraft("a", "me", s, e);
  assert.equal(retry(state), true);
  assert.equal(retry({ ...state, draftCreationMode: "direct" }), true);
  for (const invalid of [
    null,
    { ...state, initiator: { id: "other" } },
    { ...state, activity: { id: "b", statusCode: "draft" } },
    { ...state, activity: { id: "a", statusCode: "published" } },
    { ...state, counts: { sessions: 2 } },
    { ...state, draftCreationMode: "managed" },
    { ...state, draftCreationMode: undefined }
  ])
    assert.equal(retry(invalid), false);
  for (const error of [
    {},
    null,
    problem(400, 20161),
    problem(403),
    problem(404),
    problem(500)
  ])
    assert.equal(retry(state, error), false);
});
test("电脑续编时默认沿用地图点、集合说明和定位策略，换成线上不能夹带旧坐标", () => {
  const draft = {
    startAt: "start",
    endAt: "end",
    isOnline: false,
    defaultLocationRequired: true,
    defaultCheckInRadiusMeters: 200
  };
  const selected = {
    point: { longitude: 114, latitude: 22 },
    address: "标准路 1 号",
    supplement: " 北门 "
  };
  const saved = sessionDefaults(draft, selected);
  assert.equal(saved.locationText, selected.address);
  assert.equal(saved.locationSupplement, "北门");
  assert.equal(saved.longitude, 114);
  assert.equal(saved.latitude, 22);
  assert.equal(saved.radiusMeters, 200);
  assert.throws(() => sessionDefaults({ ...draft, isOnline: true }, selected));
  assert.throws(() => sessionDefaults(draft, { ...selected, point: null }));
  const online = sessionDefaults(
    { ...draft, isOnline: true },
    { address: "群会议", supplement: "", point: null }
  );
  assert.equal(online.locationRequired, false);
  assert.equal(online.longitude, undefined);
  assert.equal(online.radiusMeters, undefined);
});
