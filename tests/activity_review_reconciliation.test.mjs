import { strict as assert } from "node:assert";
import { test } from "node:test";
import * as review from "../src/views/srvf/activities-domain/activities/simple/review-state.ts";
import * as workspace from "../src/views/srvf/activities-domain/activities/utils/workspace.ts";
import * as draft from "../src/views/srvf/activities-domain/activities/simple/state.ts";

class Storage {
  rows = new Map();
  setItem(key, value) {
    this.rows.set(key, value);
  }
  getItem(key) {
    return this.rows.get(key) ?? null;
  }
  removeItem(key) {
    this.rows.delete(key);
  }
}

const intent = {
  body: {
    operationKey: "confirmed-request-001",
    confirmation: true,
    expectedDraftHash: "f".repeat(64)
  }
};

test("另一个标签已送审时只能承认本场进度，不能认领回执或解除其他场的待核记录", () => {
  const store = new Storage();
  const open = (member, id = "one") =>
    review.reviewRecoveryStore(
      store,
      "https://test.invalid",
      "user",
      id,
      member
    );
  open("one").write(intent);
  open("one", "two").write(intent);
  assert.equal(open("replacement").read(), null);
  assert.deepEqual(open("one").read(), intent);
  open("one").clear();
  assert.equal(open("one").read(), null);
  assert.deepEqual(open("one", "two").read(), intent);
  assert.equal(
    [...store.rows.keys()].some(k => k.includes("receipt")),
    false
  );
});

test("没有队员标识的历史记录只能核查，不能把原请求或回执归给新绑定队员", () => {
  const store = new Storage();
  const open = member =>
    review.reviewRecoveryStore(
      store,
      "https://test.invalid",
      "user",
      "one",
      member
    );
  open().write({
    ...intent,
    receipt: {
      id: "former",
      status: "pending",
      requestVersion: 1,
      submittedAt: "2027-01-01T02:00:00Z"
    }
  });
  const old = open("replacement").read();
  assert.equal(old.readOnly, true);
  assert.equal(old.receipt, undefined);
  assert.equal(open().read().receipt.id, "former");
  assert.throws(() => open("replacement").write(old));
  open("replacement").clear(old);
  assert.equal(open().read(), null);
});

test("过期回调不能清掉同场后写入的操作号，已有申请冲突后只能保留原操作核进度", () => {
  const store = new Storage();
  const active = review.reviewRecoveryStore(
    store,
    "https://test.invalid",
    "user",
    "one",
    "member"
  );
  const original = { ...intent, pendingConflict: true };
  active.write(original);
  assert.deepEqual(active.read(), original);
  const replacement = {
    body: { ...intent.body, operationKey: "confirmed-request-002" }
  };
  active.write(replacement);
  assert.throws(() => active.clear(original));
  assert.deepEqual(active.read(), replacement);
  assert.equal(
    review
      .reviewRecoveryStore(
        store,
        "https://test.invalid",
        "other",
        "one",
        "member"
      )
      .read(),
    null
  );
});

test("预览只说本次返回的报名方式，不把草稿录取配置补进预览", () => {
  assert.equal(draft.previewRegistration("admin_only"), "由管理员安排");
  assert.equal(draft.previewRegistration("open_apply"), "开放申请");
  assert.equal(draft.previewRegistration("invitation_only"), "仅限邀请");
  assert.equal(draft.previewRegistration("paused"), "暂停报名");
  for (const code of ["", "unknown"]) {
    assert.equal(draft.previewRegistration(code), "预览未列明报名方式");
    assert.doesNotMatch(
      draft.draftRegistration({ instance: { registrationModeCode: code } }),
      /预览|先到先得|管理员|公开/
    );
  }
});

test("只有真实的逐条查验能力才能建立待办，平铺动作码或阅读权都不能代替", () => {
  const approve = "activity.publish.record";
  const sendBack = "activity-review.return.request";
  const check = "authz.action-state.decision";
  const actions = [approve, sendBack];
  assert.equal(workspace.canVerifyReviews(actions, actions), false);
  assert.equal(workspace.canVerifyReviews(actions, []), false);
  assert.equal(workspace.canVerifyReviews([], [check]), false);
  assert.equal(workspace.canVerifyReviews([sendBack], [check]), true);
});

test("主地点在活动受众内可见，地址、名称相同只读一次，其他用途保留名称和地址", () => {
  const addressText = "演练基地训练场";
  const place = {
    roleCode: "primary",
    inline: { name: addressText, addressText }
  };
  const label = draft.visibilityOptions.find(x => x.value === "public").label;
  assert.match(label, /可查看活动的人/);
  assert.doesNotMatch(label, /公开可见/);
  assert.equal(draft.placeDetail(place, addressText), "");
  assert.equal(
    draft.placeDetail(
      { roleCode: "primary", inline: { name: "训练场北门", addressText } },
      addressText
    ),
    "训练场北门"
  );
  assert.equal(
    draft.placeDetail({ ...place, roleCode: "meeting" }, addressText),
    addressText
  );
});
