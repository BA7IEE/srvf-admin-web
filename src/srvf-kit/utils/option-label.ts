/** 字典读取失败或旧选项停用时，只改变显示，表单和查询仍使用原来的值。 */
interface DictionaryReader {
  label: (type: string, code?: string | null) => string;
}
const gradeNames = new Map([
  ["volunteer", "志愿者"],
  ["reserve", "后备队员"]
]);
const roleNames = new Map([
  ["member", "队员"],
  ["instructor", "讲师"],
  ["assistant", "助教"],
  ["coach", "教练"],
  ["front_command", "前方指挥"],
  ["back_command", "后方指挥"],
  ["info", "信息员"]
]);
const statusNames = new Map([
  ["pending", "待审核"],
  ["approved", "已通过"],
  ["rejected", "未通过"],
  ["cancelled", "已取消"],
  ["waitlisted", "候补中"]
]);
export function optionLabel(
  dict: DictionaryReader,
  type: string,
  code?: string | null
) {
  if (!code) return "—";
  const label = dict.label(type, code)?.trim();
  if (label && label !== code && /[\p{Script=Han}]/u.test(label)) return label;
  if (type === "member_grade") {
    const match = /^level-([1-7])$/.exec(code);
    return match
      ? `正式队员 ${match[1]} 级`
      : (gradeNames.get(code) ?? "等级待核对");
  }
  if (type === "attendance_role")
    return roleNames.get(code) ?? "考勤角色待核对";
  if (type === "registration_status")
    return statusNames.get(code) ?? "报名状态待核对";
  if (type === "gender_requirement")
    return code === "any"
      ? "不限"
      : code === "male"
        ? "男"
        : code === "female"
          ? "女"
          : "性别要求待核对";
  if (/[\p{Script=Han}]/u.test(code)) return code;
  return "选项名称暂不可用";
}
