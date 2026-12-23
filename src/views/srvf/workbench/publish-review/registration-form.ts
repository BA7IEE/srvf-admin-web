import { canonical } from "./metrics";
import type { FrozenFact } from "./snapshot";

const types = {
  short_text: "短文本",
  long_text: "长文本",
  number: "数字",
  date: "日期",
  single_choice: "单选",
  multi_choice: "多选",
  file: "文件附件",
  confirmation: "确认"
};
const visibilities = {
  self_and_registration_staff: "本人和报名工作人员",
  self_and_owner: "本人和活动负责人",
  self_only: "仅本人"
};
const labels = {
  fieldCode: "填报项编号",
  label: "填报项名称",
  typeCode: "填写方式",
  helpText: "填写说明",
  required: "必填",
  visibilityCode: "答案可见范围",
  exportable: "可导出",
  sortOrder: "排序",
  minValue: "最小值",
  maxValue: "最大值",
  minLength: "最短长度",
  maxLength: "最长长度",
  maxSelections: "最多可选项数"
};
const purposes = {
  transport_logistics: "交通安排",
  accommodation_logistics: "住宿安排",
  dietary_accommodation: "餐饮安排",
  equipment_clothing: "装备服装",
  activity_specific_note: "活动说明",
  file_confirmation: "附件确认"
};

function exact(
  value: unknown,
  keys: string[]
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key))
  );
}
const text = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const unsigned = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
function decimal(value: unknown): bigint | null {
  if (
    typeof value !== "string" ||
    value === "-0" ||
    !/^-?(?:0|[1-9]\d{0,11})(?:\.\d{0,5}[1-9])?$/.test(value)
  )
    return null;
  // Preserve all Decimal(18,6) digits when comparing bounds.
  const [integer, fraction = ""] = value.replace(/^-/, "").split(".");
  const magnitude = BigInt(integer + fraction.padEnd(6, "0"));
  return value.startsWith("-") ? -magnitude : magnitude;
}
function caption(choices: Record<string, string>, value: unknown) {
  return typeof value === "string" && Object.hasOwn(choices, value)
    ? choices[value]
    : null;
}
function fact(label: string, value: unknown): FrozenFact {
  if (
    label === labels.fieldCode ||
    label === "选项值" ||
    label === "报名表内容摘要"
  )
    return { label, value: String(value), technical: true };
  if (value === null) return { label, value: "未设置" };
  if (typeof value === "boolean") return { label, value: value ? "是" : "否" };
  return { label, value: value === "" ? "未填写" : String(value) };
}

function governanceFacts(value: unknown): FrozenFact | null {
  if (
    !exact(value, [
      "purposeCode",
      "dataClassCode",
      "retentionPolicyCode",
      "maskingPolicyCode",
      "prefillSourceCode"
    ])
  )
    return null;
  const purpose = caption(purposes, value.purposeCode);
  // The frozen API's B3 writer only permits ordinary governance.
  if (
    !purpose ||
    value.dataClassCode !== "ordinary" ||
    value.retentionPolicyCode !== "activity_lifecycle" ||
    value.maskingPolicyCode !== "none" ||
    value.prefillSourceCode !== null
  )
    return null;
  return {
    label: "报名信息的使用方式",
    children: [
      fact("收集用途", purpose),
      fact("信息类别", "普通信息"),
      fact("保存时间", "在活动存续期间保存"),
      fact("是否隐藏部分内容", "不隐藏"),
      fact("预填来源", null)
    ]
  };
}

function fieldFacts(field: Record<string, unknown>): FrozenFact[] | null {
  const {
    fieldCode,
    label,
    typeCode,
    helpText,
    required,
    visibilityCode,
    exportable,
    sortOrder,
    minValue,
    maxValue,
    minLength,
    maxLength,
    maxSelections,
    options
  } = field;
  const type = caption(types, typeCode);
  const visibility = caption(visibilities, visibilityCode);
  if (
    !text(fieldCode) ||
    !text(label) ||
    !type ||
    !visibility ||
    !(helpText === null || typeof helpText === "string") ||
    typeof required !== "boolean" ||
    typeof exportable !== "boolean" ||
    !unsigned(sortOrder)
  )
    return null;

  const isText = typeCode === "short_text" || typeCode === "long_text";
  const number = typeCode === "number";
  const multi = typeCode === "multi_choice";
  const choice = multi || typeCode === "single_choice";
  const min = decimal(minValue);
  const max = decimal(maxValue);
  if (
    (minValue !== null && (!number || min === null)) ||
    (maxValue !== null && (!number || max === null)) ||
    (min !== null && max !== null && min > max) ||
    (minLength !== null && (!isText || !unsigned(minLength))) ||
    (maxLength !== null && (!isText || !unsigned(maxLength))) ||
    (typeof minLength === "number" &&
      typeof maxLength === "number" &&
      minLength > maxLength) ||
    (maxSelections !== null &&
      (!multi || !unsigned(maxSelections) || maxSelections < 1))
  )
    return null;

  const shown: Record<string, unknown> = {
    ...field,
    typeCode: type,
    visibilityCode: visibility
  };
  const facts = Object.entries(labels).map(([key, name]) =>
    fact(name, shown[key])
  );
  if (choice) {
    if (
      !Array.isArray(options) ||
      !options.length ||
      (typeof maxSelections === "number" && maxSelections > options.length)
    )
      return null;
    const values = new Set<string>();
    const children: FrozenFact[] = [];
    for (const option of options) {
      if (
        !exact(option, ["value", "label"]) ||
        !text(option.value) ||
        !text(option.label) ||
        values.has(option.value)
      )
        return null;
      values.add(option.value);
      children.push({
        label: option.label,
        children: [fact("选项值", option.value)]
      });
    }
    facts.push({ label: "选项", children });
  } else {
    if (options !== null) return null;
    facts.push(fact("选项", null));
  }
  if (Object.hasOwn(field, "governance")) {
    const governance = governanceFacts(field.governance);
    if (!governance || exportable) return null;
    facts.push(governance);
  }
  return facts;
}

const verifiedForms = new WeakMap<object, string>();

/** Canonical frozen form target, not the editable form DTO or submitted answers. */
function parseForm(value: unknown) {
  if (
    !exact(value, ["definition", "schemaHash"]) ||
    typeof value.schemaHash !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.schemaHash) ||
    !exact(value.definition, ["fields"]) ||
    !Array.isArray(value.definition.fields) ||
    !value.definition.fields.length
  )
    return null;
  const fields: {
    field: Record<string, unknown>;
    code: string;
    order: number;
    fact: FrozenFact;
  }[] = [];
  const codes = new Set<string>();
  const modes = new Set<boolean>();
  for (const field of value.definition.fields) {
    const governed = field != null && Object.hasOwn(field, "governance");
    const keys = [...Object.keys(labels), "options"];
    if (governed) keys.push("governance");
    if (
      !exact(field, keys) ||
      !text(field.fieldCode) ||
      !unsigned(field.sortOrder) ||
      codes.has(field.fieldCode)
    )
      return null;
    const children = fieldFacts(field);
    if (!children) return null;
    codes.add(field.fieldCode);
    modes.add(governed);
    fields.push({
      field,
      code: field.fieldCode,
      order: field.sortOrder,
      fact: { label: String(field.label), children }
    });
  }
  if (modes.size !== 1) return null;
  // Match API #1493's field ordering without using the reviewer's locale.
  // Choice order is meaningful and remains unchanged.
  fields.sort(
    (a, b) => a.order - b.order || a.code.localeCompare(b.code, "en-US")
  );
  return {
    bytes: canonical({ fields: fields.map(entry => entry.field) }),
    schemaHash: value.schemaHash,
    fields: fields.map(entry => entry.fact)
  };
}

async function verifyForm(value: unknown) {
  if (!exact(value, ["definition", "schemaHash"])) return;
  verifiedForms.delete(value);
  const form = parseForm(value);
  if (!form) return;
  try {
    const digest = await globalThis.crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(form.bytes)
    );
    const hex = Array.from(new Uint8Array(digest), byte =>
      byte.toString(16).padStart(2, "0")
    ).join("");
    if (hex === form.schemaHash) verifiedForms.set(value, hex + form.bytes);
  } catch {
    // Unavailable or failed verification blocks approval, not return.
  }
}

export function supportsFrozenFormVersion(value: unknown): value is 7 | 8 | 9 {
  return value === 7 || value === 8 || value === 9;
}

export async function verifyRegistrationForms(
  snapshot: Record<string, unknown>
) {
  if (!supportsFrozenFormVersion(snapshot.schemaVersion)) return;
  const base = snapshot.base as Record<string, unknown> | null | undefined;
  await Promise.all([
    verifyForm(base?.registrationForm),
    verifyForm(snapshot.registrationForm)
  ]);
}

export function registrationFormFacts(value: unknown): FrozenFact[] | null {
  if (!exact(value, ["definition", "schemaHash"])) return null;
  const proof = verifiedForms.get(value);
  if (!proof) return null;
  const form = parseForm(value);
  if (!form || proof !== form.schemaHash + form.bytes) return null;
  return [
    { label: "报名填写项", children: form.fields },
    fact("报名表内容摘要", form.schemaHash)
  ];
}
