import * as activityDefaults from "../src/views/srvf/activities-domain/activities/utils/activity-defaults.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import * as vue from "vue";
import { compileScript, compileTemplate, parse } from "vue/compiler-sfc";

const filename = "SessionLocationEditor.vue";
const source = readFileSync(
  new URL(
    "../src/views/srvf/activities-domain/activities/components/SessionLocationEditor.vue",
    import.meta.url
  ),
  "utf8"
);
const { descriptor, errors } = parse(source, { filename });
assert.deepEqual(errors, []);
assert.deepEqual(
  compileTemplate({ source: descriptor.template.content, filename, id: "test" })
    .errors,
  []
);
const compiled = ts.transpileModule(
  compileScript(descriptor, { id: "test" }).content,
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }
).outputText;

function fixture(
  status,
  { owner = true, pending = false, allowSingleSession = false } = {}
) {
  const rows = [
    {
      sessionId: "A",
      locationText: "A 地址",
      longitude: 113.1,
      latitude: 22.1
    },
    { sessionId: "B", locationText: "B 地址", longitude: 114.2, latitude: 23.2 }
  ].map((row) => ({ ...row, statusCode: "scheduled" }));
  const activity = {
    id: "activity",
    statusCode: status,
    allocationModeCode: allowSingleSession ? "lottery" : "first_come"
  };
  const requests = [];
  let mount;
  const modules = {
    "../submitted/link.vue": {},
    vue: {
      ...vue,
      onMounted: (callback) => {
        mount = callback;
      },
      onBeforeUnmount: () => {}
    },
    "@/api/srvf-activity-publish-review": {
      sessionLocationPageSize: 20,
      getManagedChangeState: async () => ({
        code: 0,
        data: {
          activity,
          initiator: { id: "member" },
          myResponsibility: {
            responsibilityType: owner ? "owner" : "collaborator"
          },
          publishReview: { status: pending ? "pending" : null }
        }
      }),
      getManagedSessionLocations: async (activityId, page) => {
        requests.push(["list", activityId, page]);
        return { code: 0, data: { items: rows, total: rows.length } };
      },
      updateDraftSessionLocation: async (activityId, sessionId, patch) => {
        requests.push(["patch", activityId, sessionId, patch]);
        return {
          code: 0,
          data: { ...rows.find((row) => row.sessionId === sessionId), ...patch }
        };
      },
      submitPublishedChange: async (...args) => {
        requests.push(["review", ...args]);
        return {
          code: 0,
          data: {
            activityId: "activity",
            requestType: "change",
            status: "pending"
          }
        };
      }
    },
    "@/api/srvf-error": { bizErrorMessage: (error) => error.message },
    "@/api/user": {
      getAdminMe: async () => ({
        code: 0,
        data: { memberId: owner ? "member" : "other", role: "ADMIN" }
      })
    },
    "./ActivityLocationField.vue": {},
    "../utils/activity-defaults": activityDefaults
  };
  const exports = {};
  new Function("require", "exports", compiled)((name) => {
    assert.ok(name in modules, name);
    return modules[name];
  }, exports);
  const events = [];
  const editor = exports.default.setup(
    { activityId: "activity", status, allowSingleSession },
    { expose() {}, emit: (...args) => events.push(args) }
  );
  return { editor, activity, rows, requests, mount, events };
}

test("草稿切换到 B 后，拒绝仅替换地址，重新选点仅修改 B", async () => {
  const { editor, requests, mount } = fixture("draft");
  await mount();
  assert.equal(editor.eligible.value, true);
  await editor.load(1);
  editor.choose("A");
  editor.selectPoint({ address: "A 未保存", longitude: 110, latitude: 20 });
  editor.choose("B");
  editor.address.value = "B 新地址";
  assert.equal(editor.canSave.value,false);
  await editor.save();
  assert.equal(requests.some(([kind])=>kind==="patch"),false);
  editor.selectPoint({address:"B 新地址",longitude:114.25,latitude:23.2});
  await editor.save();
  assert.deepEqual(requests.at(-1), [
    "patch",
    "activity",
    "B",
    { locationText: "B 新地址",longitude:114.25,latitude:23.2 }
  ]);
  assert.equal(editor.selected.value.longitude, 114.25);
});

test("published: map selection goes to review with only the selected session", async () => {
  const { editor, requests, mount } = fixture("published");
  await mount();
  await editor.load(1);
  editor.choose("B");
  editor.selectPoint({ address: "B 新地点", longitude: 115.3, latitude: 24.3 });
  await editor.save();
  assert.deepEqual(requests.at(-1), [
    "review",
    "activity",
    {},
    [
      {
        sessionId: "B",
        locationText: "B 新地点",
        longitude: 115.3,
        latitude: 24.3
      }
    ],
    []
  ]);
  assert.equal(editor.eligible.value, false);
  assert.equal(editor.open.value, false);
});

test("single-session drafts stay on the same-location editor", async () => {
  const { editor, rows, requests, mount } = fixture("draft");
  rows.pop();
  await mount();
  assert.equal(editor.eligible.value, false);
  await editor.load(1);
  assert.equal(editor.open.value, false);
  assert.ok(requests.every(([method]) => method === "list"));
});

test("an organizer draft can opt into editing its only session without enabling single published sessions", async () => {
  const options = { allowSingleSession: true };
  const draft = fixture("draft", options);
  draft.rows.pop();
  await draft.mount();
  assert.equal(draft.editor.eligible.value, true);
  await draft.editor.load(1);
  draft.editor.choose("A");
  draft.editor.selectPoint({address:"单场新地址",longitude:115.1,latitude:23.1});
  await draft.editor.save();
  assert.deepEqual(draft.requests.at(-1), [
    "patch",
    "activity",
    "A",
    { locationText: "单场新地址",longitude:115.1,latitude:23.1 }
  ]);

  const published = fixture("published", options);
  published.rows.pop();
  await published.mount();
  assert.equal(published.editor.eligible.value, false);
  await published.editor.load(1);
  assert.equal(published.editor.open.value, false);
  assert.ok(published.requests.every(([method]) => method === "list"));
});

test("a switch to first-come prevents a stale organizer tab from editing its only session", async () => {
  const { editor, activity, rows, requests, mount } = fixture("draft", {
    allowSingleSession: true
  });
  rows.pop();
  await mount();
  await editor.load(1);
  editor.choose("A");
  editor.selectPoint({address:"旧页面更改地址",longitude:113.2,latitude:22.2});
  activity.allocationModeCode = "first_come";
  await editor.save();
  assert.equal(editor.open.value, false);
  assert.equal(editor.eligible.value, false);
  assert.ok(requests.every(([method]) => method === "list"));
});

test("pending reviews and read-only members cannot open the session list", async () => {
  for (const [status, options] of [
    ["draft", { owner: false, allowSingleSession: true }],
    ["published", { owner: false }],
    ["draft", { pending: true, allowSingleSession: true }],
    ["published", { pending: true }]
  ]) {
    const { editor, requests, mount } = fixture(status, options);
    await mount();
    assert.equal(editor.eligible.value, false);
    await editor.load(1);
    assert.deepEqual(requests, []);
  }
});

test("refuses to submit if B's point changed since selection", async () => {
  const { editor, rows, requests, mount } = fixture("published");
  await mount();
  await editor.load(1);
  editor.choose("B");
  editor.selectPoint({address:"B 新地址",longitude:115,latitude:23.5});
  // Replace the server row; leave the originally selected object unchanged.
  rows[1] = { ...rows[1], longitude: 114.25 };
  await editor.save();
  assert.ok(requests.every(([method]) => method === "list"));
  assert.match(editor.notice.value, /本场地点或状态有变化/);
});

test("草稿状态只向有权编辑的发起人确认可编辑，待审草稿不能编辑", async () => {
  for (const [flags, state] of [
    [{}, "editable"],
    [{ pending: true }, "pending"],
    [{ owner: false }, null]
  ]) {
    const draft = fixture("draft", flags);
    await draft.mount();
    assert.deepEqual(draft.events, state ? [["draftState", state]] : []);
    assert.equal(draft.editor.eligible.value, state === "editable");
  }
});
