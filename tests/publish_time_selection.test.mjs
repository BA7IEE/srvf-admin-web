import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
registerHooks({
  resolve(s, c, next) {
    return next(
      c.parentURL?.includes("/publish-review/") &&
        s.startsWith(".") &&
        !s.endsWith(".ts")
        ? s + ".ts"
        : s,
      c
    );
  }
});
const binding =
  await import("../src/views/srvf/workbench/publish-review/policy-binding.ts");
const state =
  await import("../src/views/srvf/workbench/publish-review/state.ts");
const data = () =>
  JSON.parse(
    readFileSync(
      new URL("./fixtures/publish-review-v5.synthetic.json", import.meta.url)
    )
  );

function twoJobsWithOwnTime() {
  const { review, policies } = data();
  const version = {
    ...structuredClone(policies.timePolicies[0]),
    policyId: "training-policy",
    versionId: "training-time",
    definitionHash: "f".repeat(64)
  };
  version.definition.defaultCategory = "training";
  policies.timePolicies.push(version);
  for (const side of [review.snapshot.base, review.snapshot]) {
    const session = side.sessions[0],
      positionId = "training-id",
      code = "training";
    session.positions.push({
      ...session.positions[0],
      positionId,
      code,
      name: "培训岗",
      sortOrder: 1
    });
    const slots = side.resolvedConfig.sessions[0].positions;
    slots.push({ ...slots[0], positionId, code });
    for (const env of [
      side.timePolicyPointers,
      side.contributionPolicyPointers
    ]) {
      const r = structuredClone(
        env.resolved.find(item => item.scope.layerCode === "position")
      );
      r.scope.positionId = positionId;
      const key = ["position", btoa(r.scope.sessionId), btoa(positionId)].join(
        ":"
      );
      env.resolved.push(r);
      env.referenceKinds[key] = { sessionRefKind: "id", positionRefKind: "id" };
      if (env === side.timePolicyPointers) {
        const { policyId, versionId, definitionHash } = version;
        r.pointer = { policyId, versionId, definitionHash };
        r.sourceScope = { ...r.scope };
        env.selection.items[key] = {
          scope: { ...r.scope },
          selection: { mode: "explicit", pointer: { ...r.pointer } }
        };
      }
    }
  }
  return { review, policies };
}
test("V9 initial scheduled jobs resolve the nearest time policy and display both versions for a different reviewer", () => {
  const { review, policies } = twoJobsWithOwnTime();
  const c = binding.bindReferencedPolicies(review, policies);
  const rights = ["activity-review.read.request", "activity.publish.record"];
  assert.deepEqual(state.projectReview(review, c).issues, []);
  assert(state.canDecide(review, "reviewer", rights, "approve", c));
  assert(
    !state.canDecide(review, review.submittedByUserId, rights, "approve", c)
  );
  assert(!state.canDecide(review, "reviewer", rights, "approve"));
  assert.match(JSON.stringify(c.facts.target.time), /培训岗/);
  assert.match(JSON.stringify(c.facts.target.time), /training-time/);
  assert.equal(c.versions.filter(v => v.kind === "time").length, 2);
});
test("time approval rejects sibling pointers, ignored overrides, stale periods, cancelled jobs, changes and contribution overrides", () => {
  for (const change of [
    (s, t, own, other) => {
      other.sourceScope = own.scope;
      other.pointer = own.pointer;
    },
    (s, t, own, other) => {
      own.sourceScope = other.sourceScope;
      own.pointer = other.pointer;
    },
    (s, t, own) => {
      own.effectiveUntil = "2099-12-01T01:01:00.000Z";
    },
    s => {
      s.sessions[0].positions[1].cancelled = true;
    },
    s => {
      s.contributionPolicyPointers.resolved[1].sourceLayerCode = "position";
    },
    s => {
      s.sessions[0].statusCode = "cancelled";
    },
    (s, t, own, other, r) => {
      r.requestType = "change";
    },
    (s, t, own, other, r) => {
      r.snapshot.timePolicySelectionExplicit = false;
    },
    (s, t, own, other, r) => {
      r.snapshot.base.sessions[0].positions[1].code = "side";
    }
  ]) {
    const { review, policies } = twoJobsWithOwnTime();
    for (const side of [review.snapshot, review.snapshot.base]) {
      const t = side.timePolicyPointers;
      const [other, own] = t.resolved.filter(
        v => v.scope.layerCode === "position"
      );
      change(side, t, own, other, review);
    }
    let c;
    try {
      c = binding.bindReferencedPolicies(review, policies);
    } catch (e) {
      assert(e instanceof Error);
      continue;
    }
    assert(
      !state.canDecide(
        review,
        "reviewer",
        ["activity-review.read.request", "activity.publish.record"],
        "approve",
        c
      )
    );
  }
});

function twoSessions() {
  const { review, policies } = twoJobsWithOwnTime();
  const sessionId = "second-session";
  const keys = [
    "session:" + btoa(sessionId) + ":-",
    "position:" + btoa(sessionId) + ":" + btoa("training-id")
  ];
  for (const side of [review.snapshot, review.snapshot.base]) {
    for (const sessions of [side.sessions, side.resolvedConfig.sessions]) {
      const current = sessions[0];
      const position = current.positions.pop();
      if (current.positions[0].name) position.name = current.positions[0].name;
      const second = {
        ...structuredClone(current),
        sessionId,
        code: "second",
        positions: [position]
      };
      if ("name" in second) second.name = "途中场";
      sessions.push(second);
    }
    for (const env of [
      side.timePolicyPointers,
      side.contributionPolicyPointers
    ]) {
      const pos = env.resolved.find(r => r.scope.positionId === "training-id");
      const old = Object.keys(env.referenceKinds).find(k =>
        k.endsWith(":" + btoa("training-id"))
      );
      env.referenceKinds[keys[1]] = env.referenceKinds[old];
      delete env.referenceKinds[old];
      pos.scope.sessionId = sessionId;
      if (env === side.timePolicyPointers) {
        delete env.selection.items[old];
        const scope = { layerCode: "session", sessionId, positionId: null };
        pos.sourceScope = scope;
        env.resolved.push({ ...pos, scope });
        env.selection.items[keys[0]] = {
          scope,
          selection: { mode: "explicit", pointer: pos.pointer }
        };
        env.referenceKinds[keys[0]] = {
          sessionRefKind: "id",
          positionRefKind: null
        };
      }
    }
  }
  return { review, policies };
}
test("multi-session initial review labels the session of identically named jobs and follows that session only", () => {
  const { review, policies } = twoSessions();
  const c = binding.bindReferencedPolicies(review, policies);
  assert.deepEqual(state.projectReview(review, c).issues, []);
  assert(
    state.canDecide(
      review,
      "reviewer",
      ["activity-review.read.request", "activity.publish.record"],
      "approve",
      c
    )
  );
  assert.match(
    JSON.stringify(c.facts.target.time),
    /场次「途中场」.*岗位「参与者」/u
  );
});
test("invalid second sessions and cross-session policy attribution remain blocked", () => {
  for (const change of [
    s => {
      s.sessions[1].statusCode = "cancelled";
    },
    s => {
      s.sessions[1].positions[0].cancelled = true;
    },
    s => {
      s.sessions[1].positions.length = 0;
    },
    s => {
      s.sessions[1].sessionId = s.sessions[0].sessionId;
    },
    s => {
      s.sessions[1].positions[0].positionId =
        s.sessions[0].positions[0].positionId;
    },
    s => {
      const jobs = s.timePolicyPointers.resolved.filter(
        x => x.scope.layerCode === "position"
      );
      jobs[0].sourceScope = jobs[1].sourceScope;
      jobs[0].pointer = jobs[1].pointer;
    },
    s => {
      s.timePolicyPointers.resolved.pop();
    },
    s => {
      delete s.timePolicyPointers.selection.items["activity:-:-"];
    }
  ]) {
    const { review, policies } = twoSessions();
    for (const s of [review.snapshot, review.snapshot.base]) change(s);
    let c;
    try {
      c = binding.bindReferencedPolicies(review, policies);
    } catch (error) {
      assert(error instanceof Error);
      continue;
    }
    assert(
      !state.canDecide(
        review,
        "reviewer",
        ["activity-review.read.request", "activity.publish.record"],
        "approve",
        c
      )
    );
  }
});
