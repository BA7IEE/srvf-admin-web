import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { computed, ref, shallowRef, watch } from "vue";
import { parse } from "vue/compiler-sfc";

const script = parse(
  readFileSync(
    new URL(
      "../src/views/srvf/members-domain/members/MemberPhoneChange.vue",
      import.meta.url
    ),
    "utf8"
  )
).descriptor.scriptSetup.content;
const output = ts.transpileModule(
  script +
    "\nexport { open, run, refresh, begin, submit, answer, confirmation, removeBinding, closed, passwordInvalidated, visible, state, pending, password, phone, memberNo, reviewed, identity, busy, ready, verified, uncertain, notice, done };",
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }
).outputText;

async function mount(stopBeforeSend = false) {
  let leave;
  const calls = [];
  const review = {
    userId: "test-user",
    realName: "测试甲",
    memberNo: "00123",
    maskedPhone: "139****0001",
    expectedVersion: "v1",
    verification: "NONE"
  };
  let denied = false;
  let failure;
  const api = {
    review: async () => {
      if (denied) throw { response: { status: 403 } };
      return { data: { ...review } };
    },
    stepUp: async () => ({ data: { stepUpToken: "temporary" } }),
    request: async (_id, body) => {
      calls.push("send");
      assert.ok(!("code" in body || "password" in body));
      review.verification = "PENDING";
    },
    confirm: async () => {
      calls.push("confirm");
      if (failure) throw failure;
      review.verification = "APPLIED";
    }
  };
  const imports = {
    vue: {
      ref,
      shallowRef,
      computed,
      watch,
      onMounted: () => {},
      onBeforeUnmount: fn => {
        leave = fn;
      },
      onActivated: () => {},
      onDeactivated: () => {}
    },
    "@/api/srvf-member-phone": { phoneChange: api },
    "@/api/srvf-error": { bizErrorMessage: (_, msg) => msg },
    "@/utils/auth": { recentSessionEpoch: ref(0), hasPerms: () => true },
    "@/utils/message": { message: () => {} }
  };
  const c = {};
  new Function("exports", "require", "defineProps", "defineEmits", output)(
    c,
    key => imports[key],
    () => ({ memberId: "test-member", userId: "test-user" }),
    () => () => calls.push("update")
  );
  await c.open();
  c.memberNo.value = review.memberNo;
  c.reviewed.value = true;
  c.phone.value = "139" + "0".repeat(8);
  c.password.value = "mock";
  c.identity.value = "ORIGINAL_DOCUMENT";
  assert.equal(c.ready.value, true);
  if (stopBeforeSend) return { c, api, calls, leave, review };
  c.begin();
  c.begin();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ["send"]);
  assert.equal(c.password.value, "");
  assert.equal(c.verified.value, false);
  review.verification = "VERIFIED";
  await c.run(c.refresh);
  assert.equal(c.verified.value, true);
  return {
    c,
    review,
    api,
    calls,
    epoch: imports["@/utils/auth"].recentSessionEpoch,
    deny: () => {
      denied = true;
    },
    fail: e => {
      failure = e;
    }
  };
}
test("核验后连点只提交一次，成功回读后清除本次凭据", async () => {
  const { c, calls } = await mount();
  c.submit();
  c.submit();
  c.answer(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ["send", "confirm", "update"]);
  assert.equal(c.pending.value, undefined);
  assert.equal(c.done.value, true);
});
test("写入响应丢失时锁住确认按钮，只回读不重放", async () => {
  const { c, review, fail, calls } = await mount();
  fail(new Error("network"));
  c.submit();
  c.answer(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(c.uncertain.value, true);
  c.submit();
  c.begin();
  review.verification = "APPLIED";
  await c.run(c.refresh);
  assert.equal(c.done.value, true);
  assert.deepEqual(calls, ["send", "confirm", "update"]);
});
test("失去权限立即清除账号数据和证明；二次核验超时不得沿用", async () => {
  const { c, deny } = await mount();
  deny();
  await c.run(c.refresh);
  assert.equal(c.visible.value, false);
  assert.equal(c.state.value, undefined);
  assert.equal(c.pending.value, undefined);
  const retry = await mount();
  retry.fail({ response: { status: 401, data: { code: 10008 } } });
  retry.c.submit();
  retry.c.answer(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(retry.c.verified.value, false);
  assert.equal(retry.c.pending.value, undefined);
  assert.equal(retry.c.ready.value, false);
});
test("账号变更后不允许确认先前核验", async () => {
  const { c, review, calls } = await mount();
  review.expectedVersion = "v2";
  await c.run(c.refresh);
  assert.equal(c.pending.value, undefined);
  assert.match(c.notice.value, /已失效/);
  c.submit();
  assert.deepEqual(calls, ["send"]);
});
const tick = () => new Promise(resolve => setImmediate(resolve));

test("离页后迟到的密码核验结果不能再发码", async () => {
  const { c, calls, api, leave } = await mount(true);
  let reply;
  api.stepUp = () =>
    new Promise(resolve => {
      reply = resolve;
    });
  c.begin();
  leave();
  reply({ data: { stepUpToken: "late" } });
  await tick();
  assert.deepEqual(calls, []);
  assert.equal(c.password.value, "");
  assert.equal(c.state.value, undefined);
  assert.equal(c.pending.value, undefined);
});

test("解除绑定等待回读期间离页，拒绝继续解绑", async () => {
  const { c, calls, api, leave, review } = await mount(true);
  Object.assign(review, { isolated: true, isolationVersion: "first" });
  await c.run(c.refresh);
  let reply;
  api.review = () =>
    new Promise(resolve => {
      reply = resolve;
    });
  api.clearWecom = () => calls.push("clear");
  c.removeBinding("wecom");
  c.answer(true);
  await tick();
  leave();
  reply({ data: review });
  await tick();
  assert.deepEqual(calls, []);
  assert.equal(c.state.value, undefined);
});
test("单独解绑带上核对过的本轮版本，不能退回仅传用户编号", async () => {
  const { c, calls, api, review } = await mount(true);
  Object.assign(review, { isolated: true, isolationVersion: "first" });
  await c.run(c.refresh);
  api.clearWecom = (...args) => calls.push(args);
  c.removeBinding("wecom");
  c.answer(true);
  await tick();
  assert.deepEqual(calls, [
    ["test-user", { isolationVersion: "first" }],
    "update"
  ]);
});

test("管理员首次核验返回10008后重查权限，失权即隐藏入口和对话框", async () => {
  const { c, calls, api } = await mount(true);
  api.stepUp = async () => {
    throw { response: { status: 401, data: { code: 10008 } } };
  };
  api.review = async () => {
    throw { response: { status: 403 } };
  };
  c.begin();
  await tick();
  assert.equal(c.state.value, undefined);
  assert.equal(c.visible.value, false);
  assert.deepEqual(calls, []);
});

test("提交失联时关窗忘记凭据，重开只带操作编号回读，停用状态不能推断密码变更", async () => {
  const { c, calls, api, review, fail } = await mount();
  fail(new Error("network"));
  const operationKey = c.pending.value.operationKey;
  c.submit();
  c.answer(true);
  await tick();
  assert.equal(c.uncertain.value, true);
  c.visible.value = false;
  c.closed();
  assert.equal(c.pending.value, undefined);
  assert.equal(c.phone.value, "");
  api.review = async (_id, query) => {
    assert.deepEqual(query, { operationKey });
    return { data: { ...review, disabled: true, verification: "APPLIED" } };
  };
  await c.open();
  assert.equal(c.done.value, true);
  assert.equal(c.passwordInvalidated.value, false);
  assert.deepEqual(calls, ["send", "confirm", "update"]);
});
test("跨标签退出取消当前确认，并清除手机号和临时证明", async () => {
  const { c, calls, epoch } = await mount();
  c.submit();
  assert.equal(c.confirmation.value.title, "确认换号");
  epoch.value++;
  await tick();
  assert.equal(c.confirmation.value, undefined);
  assert.equal(c.visible.value, false);
  assert.equal(c.phone.value, "");
  assert.equal(c.pending.value, undefined);
  c.answer(true);
  assert.deepEqual(calls, ["send"]);
});
