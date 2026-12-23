import { canonical } from "./metrics";
import { objectValue, structureFields, type FrozenFact } from "./snapshot";

type Row = Record<string, unknown>;
type Kind = "session" | "position";
type Entry = { fields: Row; rules: Row; children: Map<string, Entry> };
const identity = { session: "sessionId", position: "positionId" } as const;
const immutable = {
  session: [
    "sessionId",
    "clientRef",
    "code",
    "locationPolicySourceCode",
    "accuracyWarningMeters"
  ],
  position: ["positionId", "clientRef", "code", "qualificationRuleSetId"]
};
const cancelled = (fields: Row, kind: Kind) =>
  kind === "session"
    ? fields.statusCode === "cancelled"
    : fields.cancelled === true;

function inventory(
  items: unknown,
  resolved: unknown,
  kind: Kind,
  baseline: boolean
) {
  if (
    !Array.isArray(items) ||
    !Array.isArray(resolved) ||
    items.length !== resolved.length
  )
    return null;
  const entries = new Map<string, Entry>();
  const codes = new Set<string>();
  const id = identity[kind];
  for (const [i, item] of items.entries()) {
    const rule: unknown = resolved[i];
    if (!objectValue(item) || !objectValue(rule)) return null;
    const { positions, ...fields } = item;
    const { positions: positionRules, ...rules } = rule;
    const key = fields[id] ?? fields.clientRef ?? fields.code;
    if (
      typeof key !== "string" ||
      !key ||
      entries.has(key) ||
      typeof fields.code !== "string" ||
      !fields.code ||
      codes.has(fields.code) ||
      fields[id] !== rules[id] ||
      fields.code !== rules.code ||
      (fields[id] === null && (baseline || cancelled(fields, kind))) ||
      (kind === "session" &&
        (!["scheduled", "cancelled"].includes(String(fields.statusCode)) ||
          fields.statusCode !== rules.statusCode)) ||
      (kind === "position" && fields.cancelled !== rules.cancelled)
    )
      return null;
    const children =
      kind === "session"
        ? inventory(positions, positionRules, "position", baseline)
        : new Map<string, Entry>();
    if (!children) return null;
    codes.add(fields.code);
    entries.set(key, { fields, rules, children });
  }
  return entries;
}

function changed(row: Row, other: Row) {
  return Object.fromEntries(
    Object.entries(row).filter(
      ([key, value]) => canonical(value) !== canonical(other[key])
    )
  );
}

function compare(
  before: Map<string, Entry>,
  after: Map<string, Entry>,
  kind: Kind,
  changedEntities: Set<Entry>,
  parentCancelled = false
): FrozenFact[] | null {
  if ([...before.keys()].some(key => !after.has(key))) return null;
  const facts: FrozenFact[] = [];
  const id = identity[kind];
  for (const [key, next] of after) {
    const prior = before.get(key);
    const inactive = cancelled(next.fields, kind);
    if (
      (prior
        ? immutable[kind].some(k => prior.fields[k] !== next.fields[k])
        : next.fields[id] !== null) ||
      (prior && cancelled(prior.fields, kind) && !inactive) ||
      (parentCancelled && !inactive)
    )
      return null;
    const children =
      kind === "session"
        ? compare(
            prior?.children ?? new Map(),
            next.children,
            "position",
            changedEntities,
            inactive
          )
        : [];
    if (!children) return null;
    const delta = prior ? changed(next.fields, prior.fields) : next.fields;
    const rules = prior ? changed(next.rules, prior.rules) : next.rules;
    const ownChange = Object.keys(delta).length > 0;
    if (!ownChange && !Object.keys(rules).length && !children.length) continue;
    if (ownChange) changedEntities.add(next);
    const cancellation = prior && !cancelled(prior.fields, kind) && inactive;
    const operation = !prior ? "新增" : cancellation ? "取消" : "更新";
    const label = kind === "session" ? "场次" : "岗位";
    facts.push({
      label: `${operation}${label}：${next.fields.name}`,
      rawValue: String(next.fields.code),
      children: [
        prior
          ? {
              label: "变更前",
              children: structureFields(
                kind,
                cancellation
                  ? prior.fields
                  : changed(prior.fields, next.fields),
                cancellation ? prior.rules : changed(prior.rules, next.rules),
                !cancellation
              )
            }
          : { label: "变更前", value: "不存在" },
        {
          label: "变更后",
          children: structureFields(
            kind,
            cancellation ? next.fields : delta,
            cancellation ? next.rules : rules,
            Boolean(prior && !cancellation)
          )
        },
        ...children
      ]
    });
  }
  return facts;
}

export function structuralChangeFacts(
  base: Row,
  target: Row
): FrozenFact[] | null {
  if (!objectValue(base.resolvedConfig) || !objectValue(target.resolvedConfig))
    return null;
  const { sessions: oldResolved, ...oldRules } = base.resolvedConfig;
  const { sessions: newResolved, ...newRules } = target.resolvedConfig;
  if (canonical(oldRules) !== canonical(newRules)) return null;
  const before = inventory(base.sessions, oldResolved, "session", true);
  const after = inventory(target.sessions, newResolved, "session", false);
  if (!before || !after) return null;
  const changedEntities = new Set<Entry>();
  const facts = compare(before, after, "session", changedEntities);
  return changedEntities.size ? facts : null;
}

// Policy binding separately verifies and displays the resolved entries for every
// scope. Structural edits may change those scopes and times, not policy choices.
export function unchangedPolicySelection(before: unknown, after: unknown) {
  if (canonical(before) === canonical(after)) return true;
  if (!objectValue(before) || !objectValue(after)) return false;
  const selection = (policy: Row) => {
    const { resolved, referenceKinds, ...document } = policy;
    if (!Array.isArray(resolved) || !objectValue(referenceKinds)) return null;
    return {
      document,
      versions: [
        ...new Set(
          resolved.map(rule =>
            objectValue(rule) ? canonical(rule.pointer) : ""
          )
        )
      ].sort()
    };
  };
  const base = selection(before);
  return base !== null && canonical(base) === canonical(selection(after));
}
