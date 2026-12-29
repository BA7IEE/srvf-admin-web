import test from "node:test";
import assert from "node:assert/strict";
import { entryAllowed } from "../src/views/srvf/entry-access.ts";

test("受限干部只见本人有权使用的入口", () => {
  const permissions = [
    "member.read.record",
    "activity-registration.approve.record"
  ];
  const allowed = path =>
    entryAllowed("/srvf/" + path, permissions, ["USER"], permissions);
  for (const path of [
    "settings-center",
    "content-domain/contents",
    "notification-domain/notifications",
    "org-hr/memberships",
    "recruitment-domain/overview"
  ])
    assert.equal(allowed(path), false);
  assert.ok(allowed("members-domain/members"));
  permissions.push("content.read.record", "sms-setting.read.singleton");
  assert.ok(allowed("settings-center"));
  assert.ok(allowed("content-domain/contents"));
  assert.equal(allowed("notification-domain/notifications"), false);
});
test("系统账号同时要求角色和读权，附件及通知可单独进入", () => {
  const settings = (codes, roles = []) =>
    entryAllowed("/srvf/settings-center", codes, roles, codes);
  assert.equal(settings([], ["ADMIN"]), false);
  assert.equal(settings(["user.read.account"]), false);
  assert.ok(settings(["user.read.account"], ["ADMIN"]));
  assert.ok(settings(["attachment.view.activity"]));
  assert.ok(settings(["notification.read.record"]));
});

test("组织授权不能替代全局权限，队员与证书仍按可见范围办理", () => {
  const effective = [
    "member.read.record",
    "certificate.read.record",
    "notification.read.record",
    "content.read.record",
    "org.read.node",
    "position.read.definition"
  ];
  for (const path of [
    "settings-center",
    "content-domain/contents",
    "notification-domain/notifications",
    "base-data/organizations"
  ])
    assert.equal(entryAllowed("/srvf/" + path, effective, [], []), false);
  for (const path of ["members-domain/members", "members-domain/certificates"])
    assert.ok(entryAllowed("/srvf/" + path, effective, [], []));
});

test("仅小组名册读权也能进入人员页，仍无全局管理菜单", () => {
  const allowed = path => entryAllowed(path, ["member.read.group-roster"], [], []);
  assert.equal(allowed("/srvf/members-domain/members"), true);
  assert.equal(allowed("/srvf/settings-center"), false);
});
