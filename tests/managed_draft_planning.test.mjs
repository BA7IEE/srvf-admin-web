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
  const ctx = { userId: "u", memberId: "m", draft: structuredClone(data) };
  const ok = value => ({ code: 0, data: value });
  const modules = {
    "@vueuse/core": { useMediaQuery: () => vue.ref(false) },
    vue: {
      ...vue,
      onBeforeUnmount: () => {},
      onMounted: fn => {
        mount = fn;
      }
    },
    "element-plus": {
      ElMessageBox: {
        confirm: async () => {
          calls.push(["confirm"]);
          return true;
        }
      }
    },
    "@/utils/auth": {
      hasPerms: code => allowed && code === "activity.update.record"
    },
    "@/api/user": { getAdminMe: async () => ok(ctx) },
    "@/api/srvf-error": { bizErrorMessage: e => e.message },
    "@/api/srvf-activity-publish-review": {
      sessionLocationPageSize: 20,
      getManagedChangeState: async () => ok(ctx.draft),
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
      submitManagedDraft: async id => {
        calls.push(["submit", id]);
        ctx.draft.publishReview.status = "pending";
        return ok({ activityId: id });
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
  new Function("require", "exports", compiled)(name => {
    assert.ok(name in modules, name);
    return modules[name];
  }, output);
  const editor = output.default.setup(
    { detail: data, userId: "u", addSessionOnOpen },
    { expose() {}, emit: (...args) => events.push(args) }
  );
  await mount();
  return { ctx, editor, calls, events };
}

test("电脑续编保留手机的范围，单独修改不重写地点及报名设置", async () => {
  const { editor, calls } = await fixture({ visibilityCode:"department" });
  editor.begin("details");
  assert.equal(editor.form.visibilityCode,"department");
  editor.form.visibilityCode="invitation";
  await editor.perform("save");
  assert.deepEqual(calls.shift(),["save","a",{expectedUpdatedAt:"v1",visibilityCode:"invitation"}]);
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
    patch(ctx);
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

test("从单场添加场次，取消后回原表核对，无权另走多场送审",async()=>{
  const {editor,calls,events}=await fixture({draftCreationMode:"direct",addSessionOnOpen:true});
  assert.equal(editor.editing.value,"session");
  await editor.cancel();
  assert.ok(events.some(([kind])=>kind==="reload"));
  await editor.perform("submit");
  assert.equal(calls.some(([kind])=>kind==="submit"),false);
});
