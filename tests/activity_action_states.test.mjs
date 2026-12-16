import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import * as vue from "vue";

const decision = "authz.action-state.decision";
const globalUrl = "/api/system/v1/rbac/me/permissions";
const batchUrl = "/api/admin/v1/authz/action-state/batch";

function compile(file) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;
  return new Function("require", "exports", js);
}

const api = compile("../src/api/srvf-authz.ts");
const composable = compile("../src/srvf-kit/composables/useActionStates.ts");

function setup(t, effective = [decision], global = effective) {
  const calls = [];
  const epoch = vue.ref(0);
  const codes = vue.ref(effective);
  const permission = () => ({ code: 0, data: { permissions: global } });
  const http = {
    async request(method, url, body) {
      calls.push({ method, url });
      if (url === globalUrl) return permission();
      const items = body.data.items.map(item => ({
        ...item,
        allowed: item.action !== "activity.cancel.record",
        reason:
          item.action === "activity.cancel.record"
            ? "state_forbidden"
            : "matched"
      }));
      return { code: 0, data: { items } };
    }
  };
  const modules = {
    vue,
    "@/utils/http": { http },
    "@/utils/auth": {
      hasPerms: code => codes.value.includes(code),
      recentSessionEpoch: epoch
    },
    "@/api/srvf-authz": {}
  };
  const lookup = name => modules[name];
  api(lookup, modules["@/api/srvf-authz"]);
  const exports = {};
  composable(lookup, exports);
  const scope = vue.effectScope();
  t.after(() => scope.stop());
  const states = scope.run(exports.useActionStates);
  const items = states.buildItems(
    "activity",
    ["one"],
    ["activity.publish.record", "activity.cancel.record"]
  );
  return { calls, states, items, epoch, codes, http };
}

test("activity permissions alone never trigger diagnostic requests", async t => {
  const { calls, states, items } = setup(t, ["activity.cancel.record"]);
  await states.load(items);
  assert.deepEqual(calls, []);
  assert.equal(states.loading.value, false);
  assert.equal(states.stateOf("one", "activity.cancel.record"), null);
});

test("a scoped permission is not a global diagnostic grant", async t => {
  const { calls, states, items } = setup(t, [decision], []);
  await states.load(items);
  assert.deepEqual(calls, [{ method: "get", url: globalUrl }]);
  assert.equal(states.stateOf("one", "activity.publish.record"), null);
});

test("global access keeps per-action decisions and clears them on permission loss", async t => {
  const { calls, states, items, codes } = setup(t);
  await states.load(items);
  assert.deepEqual(calls, [
    { method: "get", url: globalUrl },
    { method: "post", url: batchUrl }
  ]);
  assert.equal(states.stateOf("one", "activity.publish.record").allowed, true);
  assert.equal(states.isBlocked("one", "activity.cancel.record"), true);
  assert.match(states.blockTip("one", "activity.cancel.record"), /当前状态/);
  codes.value = [];
  assert.equal(states.stateOf("one", "activity.cancel.record"), null);
  await states.load(items);
  assert.equal(calls.length, 2);
});

test("a failed permission read is not treated as a grant", async t => {
  const { states, items, http } = setup(t);
  const calls = [];
  http.request = async (_, url) => {
    calls.push(url);
    throw new Error("offline");
  };
  await states.load(items);
  assert.deepEqual(calls, [globalUrl]);
  assert.equal(states.loading.value, false);
  assert.equal(states.stateOf("one", "activity.cancel.record"), null);
});

test("a late batch cannot apply a previous account's decisions", async t => {
  const { states, items, http, epoch } = setup(t);
  const batch = Promise.withResolvers();
  const started = Promise.withResolvers();
  const original = http.request;
  http.request = async (method, url, body) => {
    if (url !== batchUrl) return original(method, url, body);
    started.resolve();
    await batch.promise;
    return original(method, url, body);
  };
  const pending = states.load(items);
  await started.promise;
  epoch.value++;
  batch.resolve();
  await pending;
  assert.equal(states.loading.value, false);
  assert.equal(states.stateOf("one", "activity.cancel.record"), null);
});

test("late global permission results cannot start a batch after logout or an empty list", async t => {
  const { states, items, http, epoch } = setup(t);
  for (const invalidate of [() => epoch.value++, () => states.load([])]) {
    const gate = Promise.withResolvers();
    const calls = [];
    http.request = (_, url) => {
      calls.push(url);
      return gate.promise;
    };
    const pending = states.load(items);
    invalidate();
    gate.resolve({ code: 0, data: { permissions: [decision] } });
    await pending;
    assert.deepEqual(calls, [globalUrl]);
    assert.equal(states.loading.value, false);
  }
});
