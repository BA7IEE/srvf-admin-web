import { changeFacts } from "./change-facts";
import {
  structuralChangeFacts,
  unchangedPolicySelection
} from "./structural-change";
import type {
  PublishReview,
  ReferencedPolicyVersion
} from "@/api/srvf-activity-publish-review";
import { formatReviewTime, type FrozenFact } from "./snapshot";
import { timePolicyFacts, contributionPolicyFacts } from "./policy-rules";

type Kind = "time" | "contribution";
type Row = Record<string, unknown>;
const allocationModes = new Set<unknown>([
  "first_come",
  "qualification_rank",
  "lottery"
]);
type Scope = {
  layerCode: string;
  sessionId: string | null;
  positionId: string | null;
};
export type PolicyFacts = {
  base: { time: FrozenFact[]; contribution: FrozenFact[] };
  target: { time: FrozenFact[]; contribution: FrozenFact[] };
};
export type PolicyVersionView = ReferencedPolicyVersion & {
  kind: Kind;
  uses: string[];
};
export function policyVersionLabel(
  versions: PolicyVersionView[],
  version: PolicyVersionView
) {
  const same = versions.filter(
    other => other.kind === version.kind && other.version === version.version
  );
  const label = `第 ${version.version} 版`;
  return same.length > 1
    ? `规则 ${same.indexOf(version) + 1} · ${label}`
    : label;
}
export type PolicyCoverage = {
  reviewId: string;
  activityId: string;
  snapshotHash: string;
  activityContributionOnlyInitial: boolean;
  versions: PolicyVersionView[];
  facts: PolicyFacts;
  issues: string[];
};
const trusted = new WeakMap<
  PolicyCoverage,
  { snapshot: string; token: string }
>();
const hash = (v: unknown) => typeof v === "string" && /^[0-9a-f]{64}$/u.test(v);
const object = (v: unknown): v is Row =>
  !!v && typeof v === "object" && !Array.isArray(v);
function fail(): never {
  throw Error(
    "适用规则不全或与提交的申请不一致，暂时不能通过。请刷新页面，仍有问题请联系管理员。"
  );
}
function row(v: unknown, keys: string[]): Row {
  if (
    !object(v) ||
    Object.keys(v).length !== keys.length ||
    keys.some(k => !Object.hasOwn(v, k))
  )
    fail();
  return v;
}
function text(v: unknown): string {
  if (typeof v !== "string" || !v) fail();
  return v;
}
function integer(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1) fail();
  return v;
}
function date(v: unknown): string {
  const t = text(v);
  if (!Number.isFinite(Date.parse(t))) fail();
  return new Date(t).toISOString();
}
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (object(v))
    return `{${Object.keys(v)
      .sort()
      .map(k => `${JSON.stringify(k)}:${canonical(v[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    for (const x of Object.values(v)) freeze(x);
    Object.freeze(v);
  }
  return v;
}
function scope(v: unknown): Scope {
  const x = row(v, ["layerCode", "sessionId", "positionId"]);
  if (
    !["template", "activity", "session", "position"].includes(
      String(x.layerCode)
    )
  )
    fail();
  if (
    (x.sessionId !== null && typeof x.sessionId !== "string") ||
    (x.positionId !== null && typeof x.positionId !== "string")
  )
    fail();
  const s = x as Scope;
  if (
    (["template", "activity"].includes(s.layerCode) &&
      (s.sessionId !== null || s.positionId !== null)) ||
    (s.layerCode === "session" && (!s.sessionId || s.positionId !== null)) ||
    (s.layerCode === "position" && (!s.sessionId || !s.positionId))
  )
    fail();
  return s;
}
function scopeKey(s: Scope) {
  const encode = (v: string | null) =>
    v === null
      ? "-"
      : btoa(String.fromCharCode(...new TextEncoder().encode(v)));
  return `${s.layerCode}:${encode(s.sessionId)}:${encode(s.positionId)}`;
}
function pointer(v: unknown, kind: Kind) {
  const p = row(
    v,
    kind === "time"
      ? ["policyId", "versionId", "definitionHash"]
      : ["policyId", "versionId", "definitionHash", "evaluatorVersion"]
  );
  text(p.policyId);
  text(p.versionId);
  if (
    !hash(p.definitionHash) ||
    (kind === "contribution" && p.evaluatorVersion !== 1)
  )
    fail();
  return p;
}
function pointerKey(p: Row) {
  return canonical([p.policyId, p.versionId, p.definitionHash]);
}
// 只有同时核对完整时长和贡献的初发申请可用多场多岗。每个岗位必须归属于唯一场次。
function completeSchedule(sessions: unknown[], multiple: boolean) {
  if (!sessions.length || (!multiple && sessions.length !== 1)) return false;
  const seenSessions = new Set<string>();
  const seenPositions = new Set<string>();
  for (const item of sessions) {
    if (
      !object(item) ||
      item.statusCode !== "scheduled" ||
      !Array.isArray(item.positions) ||
      !item.positions.length ||
      (!multiple && item.positions.length !== 1)
    )
      return false;
    const sid = text(item.sessionId);
    if (seenSessions.has(sid)) return false;
    seenSessions.add(sid);
    for (const pos of item.positions) {
      if (!object(pos) || pos.cancelled !== false) return false;
      const pid = text(pos.positionId);
      if (seenPositions.has(pid)) return false;
      seenPositions.add(pid);
    }
  }
  return true;
}
// 与发布快照一致，从岗位沿本场次逐层回溯。不能仅凭版本存在就接受同级岗位的选择。
function verifyInitialTime(
  dest: Scope,
  source: Scope,
  items: Row,
  activity: unknown,
  sessions: unknown[],
  from: string,
  until: string | null
) {
  if (!object(activity)) fail();
  const chain: Scope[] = [
    { layerCode: "template", sessionId: null, positionId: null },
    { layerCode: "activity", sessionId: null, positionId: null }
  ];
  let start = activity.startAt,
    end = activity.endAt;
  if (dest.sessionId !== null) {
    const session = sessions.find(
      x => object(x) && x.sessionId === dest.sessionId
    );
    if (!object(session) || !Array.isArray(session.positions)) fail();
    chain.push({
      layerCode: "session",
      sessionId: dest.sessionId,
      positionId: null
    });
    start = session.startAt;
    end = session.endAt;
    if (dest.positionId !== null) {
      const pos = session.positions.find(
        x => object(x) && x.positionId === dest.positionId
      );
      if (!object(pos)) fail();
      chain.push(dest);
      if (pos.startAt !== null) start = pos.startAt;
      if (pos.endAt !== null) end = pos.endAt;
    }
  }
  const nearest = chain.reverse().find(x => {
    const item = items[scopeKey(x)];
    return (
      object(item) &&
      object(item.selection) &&
      item.selection.mode === "explicit"
    );
  });
  if (
    !nearest ||
    scopeKey(nearest) !== scopeKey(source) ||
    from !== date(start) ||
    until !== date(end)
  )
    fail();
}
function snapshotKey(review: PublishReview) {
  return canonical({
    id: review.id,
    activityId: review.activityId,
    requestType: review.requestType,
    requestVersion: review.requestVersion,
    baseRevision: review.baseRevision,
    snapshot: review.snapshot
  });
}
export function policyToken(value: PolicyCoverage | null) {
  return value ? (trusted.get(value)?.token ?? "untrusted") : "none";
}
export function policyCoverageFor(
  review: PublishReview,
  value?: PolicyCoverage | null
) {
  return value && trusted.get(value)?.snapshot === snapshotKey(review)
    ? value
    : null;
}
export function needsReferencedPolicies(review: PublishReview) {
  const parts = [review.snapshot, review.snapshot.base];
  return parts.some(
    x =>
      object(x) &&
      [x.timePolicyPointers, x.contributionPolicyPointers].some(
        v => v !== undefined && v !== null
      )
  );
}

/** All base+target explicit/resolved pointers, including overridden selections, must match. */
export function bindReferencedPolicies(
  review: PublishReview,
  input: unknown
): PolicyCoverage {
  const data = row(input, [
    "reviewId",
    "activityId",
    "snapshotSchemaVersion",
    "snapshotHash",
    "timePolicies",
    "contributionPolicies"
  ]);
  if (
    data.reviewId !== review.id ||
    data.activityId !== review.activityId ||
    data.snapshotSchemaVersion !== review.snapshot.schemaVersion ||
    data.snapshotHash !== review.snapshot.snapshotHash ||
    !hash(data.snapshotHash)
  )
    fail();
  const versions: PolicyVersionView[] = [];
  const byKind: {
    time: Map<string, PolicyVersionView>;
    contribution: Map<string, PolicyVersionView>;
  } = { time: new Map(), contribution: new Map() };
  for (const kind of ["time", "contribution"] as const) {
    const list =
      data[kind === "time" ? "timePolicies" : "contributionPolicies"];
    if (!Array.isArray(list)) fail();
    const ids = new Set<string>();
    for (const value of list) {
      const p = row(value, [
        "policyId",
        "versionId",
        "version",
        "schemaVersion",
        "evaluatorVersion",
        "definitionHash",
        "effectiveFrom",
        "effectiveUntil",
        "definition"
      ]);
      text(p.policyId);
      const id = text(p.versionId);
      integer(p.version);
      if (
        ids.has(id) ||
        p.schemaVersion !== 1 ||
        p.evaluatorVersion !== 1 ||
        !hash(p.definitionHash)
      )
        fail();
      ids.add(id);
      const from = date(p.effectiveFrom),
        until = p.effectiveUntil === null ? null : date(p.effectiveUntil);
      if (until !== null && until <= from) fail();
      (kind === "time" ? timePolicyFacts : contributionPolicyFacts)(
        p.definition
      );
      const version = {
        ...JSON.parse(JSON.stringify(p)),
        effectiveFrom: from,
        effectiveUntil: until,
        kind,
        uses: []
      } as PolicyVersionView;
      byKind[kind].set(pointerKey(p), version);
      versions.push(version);
    }
  }
  const issues: string[] = [];
  const facts: PolicyFacts = {
    base: { time: [], contribution: [] },
    target: { time: [], contribution: [] }
  };
  const structural =
    review.requestType === "change" &&
    object(review.snapshot.base) &&
    !!structuralChangeFacts(review.snapshot.base, review.snapshot);
  const activityFields = review.changeDiff?.activityFields;
  const textChange =
    review.requestType === "change" &&
    !structural &&
    Array.isArray(activityFields) &&
    activityFields.includes("content") &&
    activityFields.every(
      field => field === "content" || field === "description"
    ) &&
    changeFacts(review) !== null;
  const before = review.snapshot.base;
  const after = review.snapshot;
  // 仅支持完整、同版的初发快照。岗位的时长选择不改变原贡献审核限制。
  const scheduledTimeInitial =
    review.requestType === "initial" &&
    review.directPublish === false &&
    after.schemaVersion === 9 &&
    after.timePolicySelectionExplicit === true &&
    after.contributionPolicySelectionExplicit === true &&
    object(before) &&
    object(after.timePolicyPointers) &&
    object(after.contributionPolicyPointers) &&
    canonical(before.sessions) === canonical(after.sessions);
  const activityContributionOnlyInitial =
    review.requestType === "initial" &&
    review.directPublish === false &&
    after.schemaVersion === 9 &&
    after.timePolicySelectionExplicit === false &&
    after.contributionPolicySelectionExplicit === true &&
    object(before) &&
    before.timePolicyPointers === null &&
    after.timePolicyPointers === null &&
    object(before.contributionPolicyPointers) &&
    object(after.contributionPolicyPointers);
  if (
    review.requestType === "initial" &&
    object(before) &&
    object(before.activity) &&
    object(after.activity) &&
    before.activity.allocationModeCode !== after.activity.allocationModeCode
  )
    issues.push("首次发布的录取方式与原安排不一致。");
  for (const side of ["base", "target"] as const) {
    const target = side === "base" ? review.snapshot.base : review.snapshot;
    if (!object(target) || !Array.isArray(target.sessions)) fail();
    const sessions = target.sessions;
    if (
      !structural &&
      !textChange &&
      !completeSchedule(sessions, scheduledTimeInitial)
    )
      issues.push("本次申请的场次或岗位安排无法完整核对，不能通过。");
    if (
      !object(target.activity) ||
      !allocationModes.has(target.activity.allocationModeCode)
    )
      issues.push("申请中的录取方式无法核对。");
    const label = (s: Scope) => {
      if (s.layerCode === "template") return "模板默认";
      if (s.layerCode === "activity") return "活动";
      const found = sessions.find(
        x =>
          object(x) &&
          (x.sessionId === s.sessionId || x.clientRef === s.sessionId)
      );
      if (!object(found)) fail();
      if (s.layerCode === "session") return `场次「${String(found.name)}」`;
      if (!Array.isArray(found.positions)) fail();
      const p = found.positions.find(
        x =>
          object(x) &&
          (x.positionId === s.positionId || x.clientRef === s.positionId)
      );
      if (!object(p)) fail();
      return sessions.length > 1
        ? `场次「${String(found.name)}」 · 岗位「${String(p.name)}」`
        : `岗位「${String(p.name)}」`;
    };
    const prefix = side === "base" ? "变更前" : "申请内容";
    for (const kind of ["time", "contribution"] as const) {
      const raw =
        target[
          kind === "time" ? "timePolicyPointers" : "contributionPolicyPointers"
        ];
      if (raw === null) continue;
      const env = row(raw, [
        "schemaVersion",
        "selectionRevision",
        "proposalSelectionHash",
        "selection",
        "resolved",
        "referenceKinds"
      ]);
      if (env.schemaVersion !== 1 || !hash(env.proposalSelectionHash)) fail();
      integer(env.selectionRevision);
      const selection = row(env.selection, ["schemaVersion", "items"]);
      if (
        selection.schemaVersion !== 1 ||
        !object(selection.items) ||
        !Array.isArray(env.resolved) ||
        !object(env.referenceKinds)
      )
        fail();
      const refs = new Map<string, Scope>();
      const selected: FrozenFact[] = [];
      const resolved: FrozenFact[] = [];
      const lookup = (p: Row, use: string) => {
        const v = byKind[kind].get(pointerKey(p));
        if (
          !v ||
          (kind === "contribution" && p.evaluatorVersion !== v.evaluatorVersion)
        )
          fail();
        if (!v.uses.includes(use)) v.uses.push(use);
        return v;
      };
      const name = (v: PolicyVersionView) => policyVersionLabel(versions, v);
      const items = Object.entries(selection.items);
      let activityContributionKey: string | undefined;
      for (const [key, value] of items) {
        const item = row(value, ["scope", "selection"]),
          s = scope(item.scope);
        if (key !== scopeKey(s)) fail();
        refs.set(key, s);
        const chosen = row(item.selection, ["mode", "pointer"]);
        let display = "沿用原有设置";
        if (chosen.mode === "explicit") {
          const selectedPointer = pointer(chosen.pointer, kind);
          display = name(
            lookup(selectedPointer, `${prefix}·${label(s)}·单独选择`)
          );
          if (kind === "contribution" && s.layerCode === "activity")
            activityContributionKey = pointerKey(selectedPointer);
        } else if (chosen.mode !== "inherit" || chosen.pointer !== null) fail();
        selected.push({
          label: label(s),
          value: display
        });
        if (
          (kind === "time" &&
            !(
              (s.layerCode === "template" && chosen.mode === "explicit") ||
              (s.layerCode !== "template" && scheduledTimeInitial) ||
              (s.layerCode === "activity" && chosen.mode === "inherit")
            )) ||
          (kind === "contribution" &&
            !(
              s.layerCode === "activity" &&
              chosen.mode ===
                (activityContributionOnlyInitial ? "explicit" : "inherit")
            ))
        )
          issues.push("活动、场次或岗位单独改过规则，目前无法通过审核。");
      }
      if (kind === "time" && scheduledTimeInitial) {
        const template = selection.items["template:-:-"];
        if (
          !object(template) ||
          !object(template.selection) ||
          template.selection.mode !== "explicit" ||
          !Object.hasOwn(selection.items, "activity:-:-")
        )
          fail();
      }
      if (
        (kind === "time" &&
          !scheduledTimeInitial &&
          (items.length !== 2 ||
            !Object.values(selection.items).some(
              x =>
                object(x) && object(x.scope) && x.scope.layerCode === "template"
            ))) ||
        (kind === "contribution" && items.length !== 1)
      )
        issues.push("目前只能通过沿用模板全部默认规则的申请。");
      const resolvedKeys = new Set<string>();
      for (const value of env.resolved) {
        const x = row(
          value,
          kind === "time"
            ? [
                "scope",
                "pointer",
                "evaluatorVersion",
                "sourceScope",
                "effectiveFrom",
                "effectiveUntil"
              ]
            : [
                "scope",
                "pointer",
                "sourceLayerCode",
                "effectiveFrom",
                "effectiveUntil"
              ]
        );
        const s = scope(x.scope),
          key = scopeKey(s);
        if (
          resolvedKeys.has(key) ||
          s.layerCode === "template" ||
          (kind === "contribution" && s.layerCode === "session")
        )
          fail();
        resolvedKeys.add(key);
        refs.set(key, s);
        const v = lookup(
            pointer(x.pointer, kind),
            `${prefix}·${label(s)}·实际采用`
          ),
          from = date(x.effectiveFrom),
          until = x.effectiveUntil === null ? null : date(x.effectiveUntil);
        if (until !== null && until <= from) fail();
        let source: string;
        if (kind === "time") {
          const src = scope(x.sourceScope);
          source = label(src);
          if (
            x.evaluatorVersion !== 1 ||
            v.effectiveFrom > from ||
            (v.effectiveUntil !== null &&
              (until === null || v.effectiveUntil < until))
          )
            fail();
          if (scheduledTimeInitial) {
            verifyInitialTime(
              s,
              src,
              selection.items,
              target.activity,
              sessions,
              from,
              until
            );
          } else if (src.layerCode !== "template")
            issues.push("时长规则与模板默认设置不同，目前无法通过审核。");
          const chosen = selection.items[scopeKey(src)];
          if (
            !object(chosen) ||
            !object(chosen.selection) ||
            chosen.selection.mode !== "explicit" ||
            pointerKey(pointer(chosen.selection.pointer, kind)) !==
              pointerKey(x.pointer as Row)
          )
            fail();
        } else {
          if (
            !["template", "activity", "position"].includes(
              String(x.sourceLayerCode)
            )
          )
            fail();
          source = (
            {
              template: "模板默认",
              activity: "活动设置",
              position: "岗位设置"
            } as Record<string, string>
          )[String(x.sourceLayerCode)];
          if (
            from !== date(v.effectiveFrom) ||
            until !==
              (v.effectiveUntil === null ? null : date(v.effectiveUntil))
          )
            fail();
          if (activityContributionOnlyInitial) {
            if (
              x.sourceLayerCode !== "activity" ||
              activityContributionKey !== pointerKey(x.pointer as Row)
            )
              fail();
          } else if (x.sourceLayerCode !== "template") {
            issues.push("贡献分规则与模板默认设置不同，目前无法通过审核。");
          }
        }
        resolved.push({
          label: label(s),
          children: [
            { label: "实际采用", value: name(v), rawValue: v.versionId },
            { label: "来源", value: source },
            {
              label: kind === "time" ? "适用时段" : "规则生效时段",
              value: `${formatReviewTime(from)} 至 ${until ? formatReviewTime(until) : "长期有效"}`
            }
          ]
        });
      }
      const expectedScopes = [
        { layerCode: "activity", sessionId: null, positionId: null } as Scope
      ];
      for (const item of sessions) {
        if (!object(item) || !Array.isArray(item.positions)) fail();
        const sid = text(item.sessionId ?? item.clientRef);
        if (kind === "time")
          expectedScopes.push({
            layerCode: "session",
            sessionId: sid,
            positionId: null
          });
        for (const pos of item.positions) {
          if (!object(pos)) fail();
          expectedScopes.push({
            layerCode: "position",
            sessionId: sid,
            positionId: text(pos.positionId ?? pos.clientRef)
          });
        }
      }
      if (
        canonical([...resolvedKeys].sort()) !==
        canonical(expectedScopes.map(scopeKey).sort())
      )
        fail();
      if (
        kind === "contribution" &&
        new Set(
          env.resolved.map(x =>
            object(x) && object(x.pointer) ? pointerKey(x.pointer) : "invalid"
          )
        ).size !== 1
      )
        issues.push("模板中有岗位单独设置了贡献分规则，目前无法通过审核。");
      if (
        canonical(Object.keys(env.referenceKinds).sort()) !==
        canonical([...refs.keys()].sort())
      )
        fail();
      const refKind = (
        id: string | null,
        candidates: unknown,
        idField: string
      ) => {
        if (id === null) return null;
        if (!Array.isArray(candidates)) fail();
        const found = candidates.find(
          x => object(x) && (x[idField] ?? x.clientRef) === id
        );
        if (!object(found)) fail();
        if (found[idField] === id) return "id";
        if (structural && found[idField] === null && found.clientRef === id)
          return "clientRef";
        fail();
      };
      const refFacts: FrozenFact[] = [];
      for (const [key, s] of refs) {
        const r = row(env.referenceKinds[key], [
          "sessionRefKind",
          "positionRefKind"
        ]);
        const session = sessions.find(
          x => object(x) && (x.sessionId ?? x.clientRef) === s.sessionId
        );
        if (
          r.sessionRefKind !== refKind(s.sessionId, sessions, "sessionId") ||
          r.positionRefKind !==
            refKind(
              s.positionId,
              object(session) ? session.positions : null,
              "positionId"
            )
        )
          fail();
        refFacts.push({ label: label(s), value: "已核对" });
      }
      facts[side][kind] = [
        {
          label: "规则选择次数",
          technical: true,
          value: String(env.selectionRevision)
        },
        {
          label: "所选内容摘要",
          technical: true,
          value: String(env.proposalSelectionHash)
        },
        { label: "采用的规则", children: selected },
        { label: "实际采用的版本及来源", children: resolved },
        { label: "场次和岗位核对结果", children: refFacts }
      ];
    }
  }
  if (versions.some(v => !v.uses.length)) fail();
  if (
    (review.requestType !== "initial" && !structural && !textChange) ||
    review.snapshot.schemaVersion !== 9
  )
    issues.push(
      "暂时只支持审核规则已核对的首次发布、正文修改或场次与岗位调整。"
    );
  if (
    object(review.snapshot.base) &&
    ["timePolicyPointers", "contributionPolicyPointers"].some(k => {
      const before = (review.snapshot.base as Row)[k];
      const after = review.snapshot[k];
      return structural
        ? !unchangedPolicySelection(before, after)
        : canonical(before) !== canonical(after);
    })
  )
    issues.push("申请中的规则与原安排不同，目前无法通过审核。");
  const coverage = freeze({
    reviewId: review.id,
    activityId: review.activityId,
    snapshotHash: String(data.snapshotHash),
    activityContributionOnlyInitial,
    versions,
    facts,
    issues: [...new Set(issues)]
  });
  trusted.set(coverage, {
    snapshot: snapshotKey(review),
    token: canonical(data)
  });
  return coverage;
}
