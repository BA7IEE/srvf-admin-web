import {
  gradeLabel,
  gradeOptions
} from "../../activities-domain/activities/components/participation-settings";
import type { FrozenFact } from "./snapshot";

function readableGrades(values: readonly string[]) {
  return values.every(value => gradeOptions.some(opt => opt.value === value))
    ? gradeLabel(values)
    : "队员等级待核对";
}

const conditions = {
  grade: { label: "队员等级限制", operator: "in", fields: ["codes"] },
  gender: { label: "性别限制", operator: "in", fields: ["codes"] },
  organization: {
    label: "所属组织",
    operator: "in_subtree",
    fields: ["organizationIds"]
  },
  certificate: { label: "证书", operator: "has_any", fields: ["standardIds"] },
  training: { label: "培训", operator: "has_any", fields: ["standardIds"] },
  age: { label: "年龄", operator: "between", fields: ["minYears", "maxYears"] },
  insurance: { label: "保险", operator: "covers_activity", fields: [] }
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exact(
  value: unknown,
  keys: string[]
): value is Record<string, unknown> {
  return (
    record(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key))
  );
}

const text = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const unsigned = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function ruleFact(rule: Record<string, unknown>): FrozenFact | null {
  const code = rule.ruleTypeCode;
  if (typeof code !== "string" || !Object.hasOwn(conditions, code)) return null;
  const { label, operator, fields } =
    conditions[code as keyof typeof conditions];
  const { sortOrder, enforcementCode, warnScore, message } = rule;
  if (
    !exact(rule, [
      "ruleTypeCode",
      "operator",
      "sortOrder",
      "enforcementCode",
      "warnScore",
      "message",
      ...fields
    ]) ||
    rule.operator !== operator ||
    !unsigned(sortOrder) ||
    !(message === null || text(message)) ||
    !(
      (enforcementCode === "block" && warnScore === null) ||
      (enforcementCode === "warn" && unsigned(warnScore) && warnScore <= 100)
    )
  )
    return null;

  let condition: string;
  let rawValue: string | undefined;
  if (code === "age") {
    const { minYears, maxYears } = rule;
    if (
      !(minYears === null || unsigned(minYears)) ||
      !(maxYears === null || unsigned(maxYears)) ||
      (minYears === null && maxYears === null) ||
      (minYears !== null && maxYears !== null && minYears > maxYears)
    )
      return null;
    condition = [
      minYears === null ? null : `至少 ${minYears} 岁`,
      maxYears === null ? null : `最多 ${maxYears} 岁`
    ]
      .filter(Boolean)
      .join("，");
  } else if (code === "insurance") {
    condition = "保险须覆盖活动时段";
  } else {
    const values = rule[fields[0]];
    if (
      !Array.isArray(values) ||
      !values.length ||
      !values.every(text) ||
      new Set(values).size !== values.length
    )
      return null;
    rawValue = values.join("、");
    if (code === "gender")
      condition = values
        .map(value =>
          value === "male" ? "男" : value === "female" ? "女" : "性别选项待核对"
        )
        .join("、");
    else if (code === "grade") condition = readableGrades(values);
    else if (operator === "in_subtree")
      condition = `属于所选的 ${values.length} 个组织之一或其下级组织`;
    else condition = `符合所选的 ${values.length} 项标准中的任意一项`;
  }

  const children: FrozenFact[] = [
    { label: "条件", value: condition, rawValue },
    {
      label: "处理方式",
      value: enforcementCode === "block" ? "不符合时不能报名" : "提示"
    }
  ];
  if (warnScore !== null)
    children.push({ label: "提示分值", value: String(warnScore) });
  if (text(message)) children.push({ label: "队员提示", value: message });
  return { label: `${sortOrder + 1}. ${label}`, children };
}

// Match the canonical qualification rule sets in the API's frozen review snapshot.
export function qualificationRuleFacts(
  value: unknown,
  sessions: unknown
): FrozenFact[] | null {
  if (
    !exact(value, ["ruleSets"]) ||
    !Array.isArray(value.ruleSets) ||
    !Array.isArray(sessions)
  )
    return null;
  const seen = new Set<string>();
  const result: FrozenFact[] = [];
  for (const set of value.ruleSets) {
    if (
      !exact(set, ["scope", "rules", "definitionHash"]) ||
      typeof set.definitionHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(set.definitionHash) ||
      !exact(set.scope, ["sessionId", "positionId"]) ||
      !Array.isArray(set.rules) ||
      !set.rules.length
    )
      return null;
    const { sessionId, positionId } = set.scope;
    const scope = JSON.stringify([sessionId, positionId]);
    if (seen.has(scope)) return null;
    seen.add(scope);
    let title = "参加活动的条件";
    if (sessionId !== null) {
      if (!text(sessionId)) return null;
      const session = sessions.find(
        item => record(item) && (item.sessionId ?? item.clientRef) === sessionId
      );
      if (
        !record(session) ||
        session.statusCode !== "scheduled" ||
        !text(session.name)
      )
        return null;
      title = `场次 ${session.name}`;
      if (positionId !== null) {
        if (!text(positionId) || !Array.isArray(session.positions)) return null;
        const position = session.positions.find(
          item =>
            record(item) && (item.positionId ?? item.clientRef) === positionId
        );
        if (
          !record(position) ||
          position.cancelled !== false ||
          !text(position.name)
        )
          return null;
        title += ` · 岗位 ${position.name}`;
      }
    } else if (positionId !== null) return null;

    const children: FrozenFact[] = [];
    let previousOrder = -1;
    for (const rule of set.rules) {
      if (
        !record(rule) ||
        !unsigned(rule.sortOrder) ||
        rule.sortOrder <= previousOrder
      )
        return null;
      const fact = ruleFact(rule);
      if (!fact) return null;
      previousOrder = rule.sortOrder;
      children.push(fact);
    }
    children.push({
      label: "条件内容摘要",
      technical: true,
      value: set.definitionHash
    });
    result.push({ label: title, children });
  }

  // A stored position pointer must have a corresponding scoped rule set in this snapshot.
  for (const session of sessions) {
    if (!record(session) || !Array.isArray(session.positions)) return null;
    for (const position of session.positions) {
      if (!record(position)) return null;
      if (
        position.qualificationRuleSetId !== null &&
        (!text(position.qualificationRuleSetId) ||
          !seen.has(
            JSON.stringify([
              session.sessionId ?? session.clientRef,
              position.positionId ?? position.clientRef
            ])
          ))
      )
        return null;
    }
  }
  return result;
}

// Only summarize grade conditions when their scope and enforcement are known.
// More specific rules stay in the full review so they are not mistaken for
// a restriction on the entire activity.
export function reviewGrades(snapshot: Record<string, unknown>) {
  const sets = snapshot.qualificationRuleSets;
  if (!record(sets) || !Array.isArray(sets.ruleSets)) return undefined;
  if (!qualificationRuleFacts(sets, snapshot.sessions))
    return "请核对申请中的资格条件";
  let limit: string | undefined;
  for (const set of sets.ruleSets) {
    for (const rule of set.rules) {
      if (rule.ruleTypeCode !== "grade") continue;
      if (
        set.scope.sessionId !== null ||
        rule.enforcementCode !== "block" ||
        limit
      ) {
        return "各项要求见下方「资格条件」";
      }
      limit = readableGrades(rule.codes);
    }
  }
  return limit ?? "不限";
}
