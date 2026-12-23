export const registrationModeOptions = [
  { value: "open_apply", label: "公开报名" },
  { value: "invitation_only", label: "仅邀请" },
  { value: "admin_only", label: "仅管理员" },
  { value: "paused", label: "暂停报名" }
] as const;

export const activityVisibilityOptions = [
  { value: "internal", label: "全队可见" },
  { value: "department", label: "仅本部门可见" },
  { value: "invitation", label: "仅受邀人可见" }
] as const;

export function activityVisibilityLabel(code: string | null | undefined) {
  return activityVisibilityOptions.find(
    item => item.value === (code ?? "internal")
  )?.label;
}

export type RegistrationMode =
  (typeof registrationModeOptions)[number]["value"];
export type ActivityVisibility =
  (typeof activityVisibilityOptions)[number]["value"];

export type LocationSelection = {
  address: string;
  longitude: number;
  latitude: number;
  coordinateSystem: "wgs84";
};

export const formalGrades = Array.from(
  { length: 7 },
  (_, i) => `level-${i + 1}`
);
export const gradeOptions = [
  { value: "volunteer", label: "志愿者" },
  { value: "reserve", label: "后备队员" },
  ...formalGrades.map((value, i) => ({ value, label: `正式队员 ${i + 1} 级` }))
];

export function gradeLabel(grades?: readonly string[]) {
  if (!grades) return "请查看详细资格条件";
  if (!grades.length) return "不限";
  if (
    grades.length === formalGrades.length &&
    formalGrades.every(code => grades.includes(code))
  )
    return "仅正式队员";
  return grades
    .map(
      code =>
        gradeOptions.find(item => item.value === code)?.label ??
        "队员等级待核对"
    )
    .join("、");
}

export function orderedGrades(grades: readonly string[]) {
  const codes = new Set(grades);
  const selected = gradeOptions
    .map(item => item.value)
    .filter(code => codes.delete(code));
  return [...selected, ...codes];
}
