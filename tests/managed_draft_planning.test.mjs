import * as proofLogic from "../src/views/srvf/activities-domain/activities/simple/managed-confirmation.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import * as vue from "vue";
import { compileScript, compileTemplate, parse } from "vue/compiler-sfc";
import * as defaults from "../src/views/srvf/activities-domain/activities/utils/activity-defaults.ts";
import * as participation from "../src/views/srvf/activities-domain/activities/components/participation-settings.ts";
import * as state from "../src/views/srvf/activities-domain/activities/simple/state.ts";

const filename = "managed-planning.vue";
const source = readFileSync(
  new URL(
    "../src/views/srvf/activities-domain/activities/simple/managed-planning.vue",
    import.meta.url
  ),
  "utf8"
);
const { descriptor, errors } = parse(source, { filename });
assert.deepEqual(errors, []);
assert.deepEqual(
  compileTemplate({
    source: descriptor.template.content,
    filename,
    id: "planning"
  }).errors,
  []
);
const compiled = ts.transpileModule(
  compileScript(descriptor, { id: "planning" }).content,
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }
).outputText;

async function fixture({
  allowed = true,
  createOnly = false,
  inCreationScope = true,
  startEditing = false,
  draftCreationMode = "managed",
  sessionCount = 1,
  addSessionOnOpen = false,
  metric = "not_required",
  pending = false,
  visibilityCode,
  positionFails = false
} = {}) {
  const data = {
    activity: {
      id: "a",
      title: "联训",
      visibilityCode,
      statusCode: "draft",
      organizationId: "org",
      updatedAt: "v1",
      startAt: "2027-01-04T01:00:00.000Z",
      endAt: "2027-01-04T09:00:00.000Z",
      location: "演练路 5 号",
      isOnline: false,
      locationLongitude: 114.2,
      locationLatitude: 22.3,
      locationSupplement: "北门"
    },
    draftCreationMode,
    initiator: { id: "m" },
    publishReview: { status: pending ? "pending" : null }
  };
  const calls = [],
    events = [];
  let mount;
  const ctx = {
    userId: "u",
    memberId: "m",
    draft: structuredClone(data),
    inCreationScope
  };
  const proof = {
    hash: "a".repeat(64),
    sessions: [{ activityId: "a", sessionId: "s", name: "上午场" }],
    positions: [
      { activityId: "a", sessionId: "s", positionId: "p", name: "后勤岗" }
    ],
    registrationForm: null,
    qualificationRules: { ruleSets: [] },
    templateResolution: { sessions: [] }
  };
  Object.assign(ctx, { proof, requests: [], reads: [], store: new Map() });
  ctx.draft.activity.galleryImageUrls = [];
  const ok = value => ({ code: 0, data: value });
  const modules = {
    "./ManagedReviewContents.vue": {},
    "./managed-confirmation": proofLogic,
    "../submitted/link.vue": {},
    "../components/EffectiveAction.vue": {},
    "@vueuse/core": { useMediaQuery: () => vue.ref(false) },
    vue: {
      ...vue,
      onBeforeUnmount: fn => {
        ctx.unmount = fn;
      },
      onMounted: fn => {
        mount = fn;
      }
    },
    "element-plus": {
      ElMessageBox: {
        confirm: async (content, title, options) => {
          ctx.dialogOptions = options;
          calls.push(["confirm"]);
          ctx.onConfirm?.();
          return !ctx.cancel;
        }
      }
    },
    "@/utils/auth": {
      hasPerms: code =>
        allowed &&
        code ===
          (createOnly ? "activity.create.record" : "activity.update.record")
    },
    "@/api/user": { getAdminMe: async () => ok(ctx) },
    "@/api/srvf-simple-activity": {
      getSimpleOrganizations: async () =>
        ok([{ organizationId: ctx.inCreationScope ? "org" : "other" }])
    },
    "@/api/srvf-error": { bizErrorMessage: e => e.message },
    "@/api/srvf-activity-publish-review": {
      sessionLocationPageSize: 20,
      getManagedChangeState: async (_, full) => {
        ctx.reads.push(full);
        await ctx.wait?.(full);
        return ok(
          structuredClone({
            ...ctx.draft,
            ...(full ? { initialDraftConfirmation: ctx.proof } : {})
          })
        );
      },
      getManagedMetricOptions: async () => {
        calls.push(["metric-options"]);
        return [];
      },
      saveManagedMetric: async id => {
        calls.push(["metric", id]);
        return ok({ activityId: id });
      },
      getManagedMetric: async () =>
        ok({
          activityId: "a",
          selectable: true,
          metricRequirementCode: metric
        }),
      getManagedSessionLocations: async () =>
        ok({ items: [], total: sessionCount }),
      createDraftSession: async (id, body) => {
        calls.push(["session", id, body]);
        return ok({ sessionId: "s1" });
      },
      createDraftPosition: async (...args) => {
        calls.push(["position", ...args]);
        if (positionFails) throw new Error("连接中断");
        return ok({ positionId: "p1" });
      },
      submitManagedDraft: async (id, body) => {
        calls.push(["submit", id]);
        ctx.requests.push(body);
        if (ctx.failure) throw ctx.failure;
        ctx.draft.publishReview.status = "pending";
        ctx.draft.publishReview.latestRequestId = "new";
        return ok({
          activityId: id,
          id: "new",
          status: "pending",
          submittedByUserId: "u",
          requestType: "initial",
          directPublish: false,
          ...body
        });
      },
      updateManagedDraft: async (id, body) => {
        calls.push(["save", id, body]);
        return ok(ctx.draft);
      }
    },
    "../components/participation-settings": participation,
    "./state": state,
    "../utils/activity-defaults": defaults,
    "../components/ActivityLocationField.vue": {},
    "../components/ActivityDraftFields.vue": {},
    "../components/ActivitySetupLink.vue": {},
    "../components/ActivityMarkdownView.vue": {}
  };
  const output = {};
  new Function("require", "exports", "sessionStorage", compiled)(
    name => {
      assert.ok(name in modules, name);
      return modules[name];
    },
    output,
    {
      getItem: k => ctx.store.get(k) ?? null,
      setItem: (k, v) => ctx.store.set(k, v),
      removeItem: k => ctx.store.delete(k)
    }
  );
  const editor = output.default.setup(
    {
      detail: data,
      userId: "u",
      addSessionOnOpen,
      startEditing
    },
    { expose() {}, emit: (...args) => events.push(args) }
  );
  await mount();
  return { ctx, editor, calls, events };
}

test("只有本组织创建权的发起人可续编本人草稿，不能修改成果要求", async () => {
  const { editor, calls } = await fixture({
    createOnly: true,
    startEditing: true
  });
  assert.equal(editor.editing.value, "details");
  editor.form.title = "周末联训";
  await editor.perform("save");
  assert.deepEqual(calls, [
    ["save", "a", { expectedUpdatedAt: "v1", title: "周末联训" }]
  ]);
  assert.equal(editor.canEditMetric.value, false);
  await editor.chooseMetric();
  assert.equal(editor.editing.value, undefined);
  assert.equal(calls.length, 1);
});

test("创建权不覆盖其他组织或审核中草稿，保存前复核发起人和承办组织", async () => {
  for (const setup of [{ inCreationScope: false }, { pending: true }]) {
    const { editor, calls } = await fixture({
      ...setup,
      createOnly: true,
      startEditing: true
    });
    assert.equal(editor.editable.value, false);
    editor.begin("details");
    assert.equal(editor.editing.value, undefined);
    await editor.perform("save");
    assert.deepEqual(calls, []);
  }
  for (const change of [
    draft => {
      draft.initiator.id = "other";
    },
    draft => {
      draft.activity.organizationId = "other";
    },
    draft => {
      draft.publishReview.status = "pending";
    }
  ]) {
    const { editor, ctx, calls } = await fixture({
      createOnly: true,
      startEditing: true
    });
    editor.form.title = "不应保存";
    change(ctx.draft);
    await editor.perform("save");
    assert.deepEqual(calls, []);
    assert.match(editor.error.value, /变化/);
  }
});

test("仅有创建权时，编辑期间失去原组织范围不能提交", async () => {
  const { editor, ctx, calls } = await fixture({
    createOnly: true,
    startEditing: true
  });
  editor.form.title = "组织范围已变更";
  ctx.inCreationScope = false;
  await editor.perform("save");
  assert.deepEqual(calls, []);
  assert.equal(editor.editable.value, false);
  assert.equal(editor.form.title, "组织范围已变更");
});

test("有修改权时仍能独立选择和保存成果要求", async () => {
  const { editor, calls } = await fixture({ inCreationScope: false });
  await editor.chooseMetric();
  assert.equal(editor.editing.value, "metric");
  await editor.perform("save");
  assert.deepEqual(calls, [["metric-options"], ["metric", "a"]]);
});

test("电脑续编保留手机的范围，单独修改不重写地点及报名设置", async () => {
  const { editor, calls } = await fixture({ visibilityCode: "department" });
  editor.begin("details");
  assert.equal(editor.form.visibilityCode, "department");
  editor.form.visibilityCode = "invitation";
  await editor.perform("save");
  assert.deepEqual(calls.shift(), [
    "save",
    "a",
    { expectedUpdatedAt: "v1", visibilityCode: "invitation" }
  ]);
});

test("手机草稿在电脑端只改正文时不覆盖位置，新增场次继承位置和集合说明", async () => {
  const { editor, calls } = await fixture({ sessionCount: 0 });
  editor.begin("details");
  editor.form.content = "**自备水杯**";
  await editor.perform("save");
  assert.deepEqual(calls.shift(), [
    "save",
    "a",
    {
      expectedUpdatedAt: "v1",
      content: { format: "markdown", body: "**自备水杯**" }
    }
  ]);
  editor.begin("session");
  await editor.perform("save");
  assert.equal(calls[0][0], "session");
  const payload = calls[0][2];
  assert.deepEqual(
    [
      payload.locationText,
      payload.longitude,
      payload.latitude,
      payload.locationSupplement,
      payload.locationRequired
    ],
    ["演练路 5 号", 114.2, 22.3, "北门", false]
  );
  assert.deepEqual(calls[1], ["position", "a", "s1", "队员", null]);
});

test("已建场次、岗位结果不确定时单独核对，不重建场次", async () => {
  const { editor, calls } = await fixture({ positionFails: true });
  editor.begin("session");
  await editor.perform("save");
  assert.match(editor.notice.value, /场次已保存/);
  assert.equal(editor.editing.value, undefined);
  assert.equal(calls.filter(c => c[0] === "session").length, 1);
});

test("无权限、审核中、缺场次或未选成果要求时不发起提交", async () => {
  for (const setup of [
    { allowed: false },
    { pending: true },
    { sessionCount: 0 },
    { metric: "unconfigured" }
  ]) {
    const { editor, calls } = await fixture(setup);
    await editor.perform("submit");
    assert.deepEqual(calls, []);
  }
});

test("确认后核对身份和草稿版本，切换账号或版本变化须停下", async () => {
  for (const patch of [
    ctx => {
      ctx.userId = "other";
    },
    ctx => {
      ctx.draft.activity.updatedAt = "v2";
    },
    ctx => {
      ctx.draft.publishReview.status = "pending";
    }
  ]) {
    const { ctx, editor, calls } = await fixture();
    ctx.onConfirm = () => patch(ctx);
    await editor.perform("submit");
    assert.deepEqual(calls, [["confirm"]]);
    assert.match(editor.error.value, /变化/);
  }
});

test("独立地点的模板草稿可编辑正文，不写场次，草稿来源发生变化就中止", async () => {
  const { editor, calls, ctx, events } = await fixture({
    draftCreationMode: "template"
  });
  editor.begin("details");
  editor.form.content = "更新正文";
  await editor.perform("save");
  assert.deepEqual(calls, [
    [
      "save",
      "a",
      {
        expectedUpdatedAt: "v1",
        content: { format: "markdown", body: "更新正文" }
      }
    ]
  ]);
  ctx.draft.draftCreationMode = "direct";
  editor.begin("details");
  editor.form.content = "不能保存";
  await editor.perform("save");
  assert.equal(calls.length, 1);
  assert.equal(events.at(-1)[0], "invalidate");
});
test("连点送审只确认和提交一次，读回审核中状态", async () => {
  const { editor, calls, events } = await fixture();
  await Promise.all([editor.perform("submit"), editor.perform("submit")]);
  assert.deepEqual(calls, [["confirm"], ["submit", "a"]]);
  assert.equal(events[0][0], "changed");
  assert.equal(events[0][1].publishReview.status, "pending");
  assert.equal(editor.busy.value, false);
});

test("从单场添加场次，取消后回原表核对，无权另走多场送审", async () => {
  const { editor, calls, events } = await fixture({
    draftCreationMode: "direct",
    addSessionOnOpen: true
  });
  assert.equal(editor.editing.value, "session");
  await editor.cancel();
  assert.ok(events.some(([kind]) => kind === "reload"));
  await editor.perform("submit");
  assert.equal(
    calls.some(([kind]) => kind === "submit"),
    false
  );
});

test("送审使用确认时的完整场岗和表单版本，子项迟改不能替换本次条件", async () => {
  for (const field of ["sessions", "positions"]) {
    const { ctx, editor } = await fixture();
    ctx.proof.registrationForm = { version: 7, fields: [] };
    ctx.onConfirm = () => {
      ctx.proof[field][0].name = "另一端修改";
      ctx.proof.hash = "b".repeat(64);
    };
    ctx.failure = { response: { status: 409, data: { code: 20144 } } };
    await editor.perform("submit");
    assert.equal(ctx.requests.length, 1);
    assert.equal(ctx.requests[0].expectedInitialDraftHash, "a".repeat(64));
    assert.equal(ctx.requests[0].expectedRegistrationFormVersion, 7);
    assert.match(editor.error.value, /重新核对/);
  }
});
test("缺条件、错场岗、明确取消、换绑均零请求", async () => {
  for (const change of [
    c => (c.proof = undefined),
    c => (c.proof.positions[0].sessionId = "other"),
    c => (c.cancel = true),
    c => (c.onConfirm = () => (c.memberId = "new"))
  ]) {
    const { editor, ctx } = await fixture();
    change(ctx);
    await editor.perform("submit");
    assert.deepEqual(ctx.requests, []);
  }
});

test("未知回执只在同人同稿重新确认后重试原请求，未设表单显式传 null", async () => {
  const { ctx, editor } = await fixture();
  ctx.failure = new Error("断开");
  await editor.perform("submit");
  assert.equal(ctx.requests.length, 1);
  assert.equal(ctx.requests[0].expectedRegistrationFormVersion, null);
  assert.equal(ctx.store.size, 1);
  ctx.failure = null;
  editor.stale.value = false;
  await editor.perform("submit");
  assert.equal(ctx.requests.length, 2);
  assert.deepEqual(ctx.requests[1], ctx.requests[0]);
  assert.equal(ctx.store.size, 0);
});
test("操作号冲突不能换号，表单冲突要重新确认且使用新表单", async () => {
  for (const code of [20143, 21036]) {
    const { ctx, editor } = await fixture();
    ctx.failure = { response: { status: 409, data: { code } } };
    await editor.perform("submit");
    assert.equal(ctx.requests.length, 1);
    ctx.failure = null;
    editor.stale.value = false;
    ctx.proof.registrationForm = { version: 8, fields: [] };
    ctx.proof.hash = "c".repeat(64);
    await editor.perform("submit");
    if (code === 20143) {
      assert.equal(ctx.requests.length, 1);
      assert.match(editor.error.value, /核对/);
    } else {
      assert.equal(ctx.requests.length, 2);
      assert.equal(ctx.requests[1].expectedRegistrationFormVersion, 8);
      assert.notEqual(
        ctx.requests[1].operationKey,
        ctx.requests[0].operationKey
      );
    }
  }
});
test("整稿迟回离开原活动、错活动和确认后撤权均不发请求", async () => {
  for (const kind of ["leave", "other", "revoked"]) {
    const { ctx, editor, calls, events } = await fixture();
    ctx.wait = async full => {
      if (kind === "leave" && full) ctx.unmount();
      if (kind === "other" && full) ctx.draft.activity.id = "another";
      if (kind === "revoked" && !full) throw { response: { status: 403 } };
    };
    await editor.perform("submit");
    assert.equal(ctx.requests.length, 0);
    assert.deepEqual(calls, kind === "revoked" ? [["confirm"]] : []);
    if (kind !== "leave") assert.equal(events.at(-1)[0], "invalidate");
  }
});

test("送审初始焦点避开确认按钮，取消后回到入口且没有提交", async () => {
  const { editor, ctx } = await fixture();
  ctx.cancel = true;
  let returned = 0;
  await editor.perform("submit", {
    currentTarget: {
      isConnected: true,
      focus() {
        returned++;
      }
    }
  });
  assert.equal(ctx.dialogOptions.autofocus, false);
  assert.equal(ctx.dialogOptions.customClass, "managed-review-dialog");
  assert.equal(returned, 1);
  assert.equal(ctx.requests.length, 0);
});
test("弹窗内按住回车不能连续激活，松开后单次回车和滚动键仍可用", () => {
  const dialog = new EventTarget();
  const body = { closest: () => dialog, focus() {} };
  const detach = proofLogic.protectReviewKeys(body);
  const press = (key, repeat) => {
    const event = Object.assign(new Event("keydown", { cancelable: true }), {
      key,
      repeat
    });
    return dialog.dispatchEvent(event);
  };
  assert.equal(press("Enter", true), false);
  assert.equal(press("Enter", false), true);
  assert.equal(press("PageDown", true), true);
  assert.equal(press("Escape", false), true);
  detach();
  assert.equal(press("Enter", true), true);
});
