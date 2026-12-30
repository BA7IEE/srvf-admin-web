import test from "node:test";
import assert from "node:assert/strict";
import {
  creationJournal,
  definitelyRejected,
  verifiedReceipt
} from "../src/views/srvf/activities-domain/activities/simple/create-recovery.ts";

class Memory extends Map {
  getItem(k) {
    return this.get(k) ?? null;
  }
  setItem(k, v) {
    this.set(k, v);
  }
  removeItem(k) {
    this.delete(k);
  }
}
const org = "organization-fixture";
const key = "a".repeat(32);
const input = {
  fields: { organizationId: org, title: "未提交" },
  directSettings: {},
  useTemplate: true,
  page: 2
};
const body = {
  title: "周末训练",
  location: "会议",
  organizationId: org,
  templateVersionId: "exact-version",
  operationKey: key,
  startAt: "2027-02-01T01:00:00Z",
  endAt: "2027-02-01T02:00:00Z"
};
const response = {
  activityId: "activity-01",
  createdStatusCode: "draft",
  replayed: true,
  createdAt: "2027-01-01T00:00:00.000Z"
};
const store = (local, session, member = "member-1", user = "user-1") =>
  creationJournal(local, session, user, member);
test("未提交输入仅在同账号、同绑定的标签页恢复，跨窗口只存标识", () => {
  const local = new Memory(),
    session = new Memory(),
    s = store(local, session);
  s.writeInput(key, input);
  assert.equal(store(local, session, "member-2").read(), null);
  assert.equal(store(local, session, "member-1", "user-2").read(), null);
  assert.equal(store(local, new Memory()).read(), null);
  assert.deepEqual(s.read().input, input);
  assert.equal(local.size, 0);
  s.discardInput(key);
  assert.equal(s.read(), null);
});
test("来源标签提交后副本不再恢复输入或换号，收到草稿号后两边均只读", () => {
  const local = new Memory(),
    session = new Memory(),
    s = store(local, session);
  s.writeInput(key, input);
  const cloned = store(local, new Memory(session));
  s.start(body);
  assert.equal(cloned.read().kind, "elsewhere");
  assert.throws(() => cloned.start(body));
  assert.throws(() => cloned.writeInput(key, input));
  const retry = store(local, new Memory(session));
  assert.deepEqual(retry.read().body, body);
  assert.equal(store(local, session, "member-2").read(), null);
  assert.doesNotMatch(JSON.stringify([...local]), /未提交|周末训练|会议/);
  s.saved(key, response.activityId);
  assert.equal(retry.read().kind, "saved");
  assert.equal(retry.read().activityId, response.activityId);
  assert.equal("body" in retry.read(), false);
  assert.doesNotMatch(JSON.stringify([...session]), /未提交|周末训练|会议/);
  s.opened("other");
  assert.equal(s.read().kind, "saved");
  s.opened(response.activityId);
  assert.equal(s.read(), null);
});
test("确认移除期间别处已核实建稿，保留最新结果且不能清除其他操作", () => {
  const local = new Memory(),
    session = new Memory(),
    s = store(local, session);
  s.writeInput(key, input);
  s.start(body);
  const copy = store(local, new Memory(session));
  copy.saved(key, response.activityId);
  assert.equal(s.finish(key, "pending"), false);
  assert.equal(s.read().kind, "saved");
  assert.equal(s.finish("b".repeat(32), "saved"), false);
  assert.equal(s.read().activityId, response.activityId);
  assert.equal(s.finish(key, "saved"), true);
  assert.equal(s.read(), null);
  assert.equal(copy.read().activityId, response.activityId);
});

test("服务器已建稿后共享存储写满，当前标签仍可只读打开", () => {
  const local = new Memory(),
    session = new Memory(),
    s = store(local, session);
  s.writeInput(key, input);
  s.start(body);
  local.setItem = () => {
    throw new Error("shared storage full");
  };
  s.saved(key, response.activityId);
  assert.equal(s.read().kind, "saved");
  assert.equal("body" in s.read(), false);
  assert.equal(s.read().activityId, response.activityId);
});
test("存储失败不发送，不将不明记录误清为空白表单", () => {
  const local = new Memory(),
    session = new Memory(),
    s = store(local, session);
  s.writeInput(key, input);
  local.setItem = () => {
    throw new Error("storage unavailable");
  };
  assert.throws(() => s.start(body));
  assert.equal(s.read().kind, "input");
  session.setItem([...session.keys()][0], "{");
  assert.throws(() => s.read());
});
test("首次确定拒绝可修改，历史不明、冲突和失权不清旧操作", () => {
  for (const [status, code] of [
    [400, 40000],
    [400, 20012],
    [409, 20161]
  ]) {
    assert.equal(definitelyRejected({ status, data: { code } }, false), true);
    assert.equal(definitelyRejected({ status, data: { code } }, true), false);
  }
  for (const [status, code] of [
    [403, 30100],
    [404, 20004],
    [409, 20162],
    [409, 20143],
    [408, 40000],
    [400, 0],
    [400, 30100],
    [400, 50000],
    [503, 20163]
  ]) {
    assert.equal(definitelyRejected({ status, data: { code } }, false), false);
  }
  assert.equal(definitelyRejected(undefined, false), false);
});
test("仅使用真实回执中的活动号，拒绝空回执和将操作号用作活动号", () => {
  assert.equal(verifiedReceipt(response, key), response.activityId);
  for (const bad of [
    { activityId: "" },
    { activityId: key },
    { activityId: "../other" },
    { createdAt: "" },
    { replayed: null },
    { createdStatusCode: "published" }
  ]) {
    assert.throws(() => verifiedReceipt({ ...response, ...bad }, key));
  }
});
test("两份本机创建各自续填、撤销和重试，回执只能清匹配的草稿号", () => {
  const local = new Memory(),
    session = new Memory();
  const a = store(local, session);
  const b = creationJournal(local, session, "user-1", "member-1", true);
  const bKey = "c".repeat(32);
  const next = {
    ...input,
    fields: { organizationId: "other", title: "另一场" }
  };
  const command = {
    ...body,
    title: "另一场",
    operationKey: bKey,
    organizationId: "other"
  };
  a.writeInput(key, input);
  b.writeInput(bKey, next);
  assert.deepEqual(a.read().input, input);
  assert.deepEqual(b.read().input, next);
  assert.equal(session.size, 2);
  a.start(body);
  b.discardInput(bKey);
  assert.deepEqual(a.read().body, body);
  assert.equal(b.read(), null);
  b.writeInput(bKey, next);
  b.start(command);
  assert.notEqual(a.read().attemptedAt, undefined);
  assert.deepEqual(a.read().body, body);
  assert.deepEqual(b.read().body, command);
  assert.equal(a.lock, b.lock);
  assert.notEqual(a.marker, b.marker);
  assert.throws(() => a.saved(bKey, "activity-b"));
  b.saved(bKey, "activity-b");
  b.opened("activity-a");
  assert.equal(b.read().kind, "saved");
  b.opened("activity-b");
  assert.equal(b.read(), null);
  assert.deepEqual(a.read().body, body);
  assert.equal(session.size, 1);
});
test("反复另建只保留有界的跨窗标记，不复活较早窗口的输入", () => {
  const local = new Memory(),
    session = new Memory();
  const a = store(local, session);
  a.writeInput(key, input);
  const old = store(local, new Memory(session));
  a.start(body);
  a.saved(key, "activity-a");
  a.opened("activity-a");
  for (let i = 1; i <= 12; i++) {
    const nonce = String(i).padStart(32, "0");
    a.writeInput(nonce, input);
    a.start({ ...body, operationKey: nonce });
    a.saved(nonce, "activity-" + i);
    a.opened("activity-" + i);
  }
  assert.equal(local.size, 1);
  assert.doesNotMatch(
    JSON.stringify([...local]),
    /未提交|周末训练|会议|activity-a/
  );
  assert.equal(old.read().kind, "elsewhere");
  assert.throws(() => old.start(body));
  assert.equal(session.size, 0);
});
