import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultActivityTime,
  resolveOrganization,
  locationError,
  canPlanDraft,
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
test("电脑端只将本人无模板草稿送进自主编排，不通过界面扩大权限", () => {
  const state = {
    activity: { id: "a", statusCode: "draft" },
    hasTemplate: false,
    initiator: { id: "member" }
  };
  assert.equal(canPlanDraft("a", "member", state), true);
  for (const id of ["other", null, undefined])
    assert.equal(canPlanDraft("a", id, state), false);
  for (const hasTemplate of [true, undefined])
    assert.equal(canPlanDraft("a", "member", { ...state, hasTemplate }), false);
  assert.equal(
    canPlanDraft("a", "member", {
      ...state,
      activity: { id: "a", statusCode: "published" }
    }),
    false
  );
  assert.equal(canPlanDraft("b", "member", state), false);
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
