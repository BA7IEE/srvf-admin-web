type VisibleMemberIdentity = {
  label?: string | null;
  realName?: string | null;
  nickname?: string | null;
  memberNo?: string | null;
};

/** 称呼和编号分列时，仅在称呼列展示姓名。 */
export function visibleMemberName(member: VisibleMemberIdentity): string {
  return member.nickname?.trim() || member.realName?.trim() || "";
}

/** 仅使用当前读取投影已给出的字段。 */
export function formatVisibleMember(
  member?: VisibleMemberIdentity | null
): string {
  if (!member) return "队员不可见";
  const label = member.label?.trim();
  if (label) return label;
  const name = visibleMemberName(member) || "队员";
  const number = member.memberNo?.trim();
  return [name, number].filter(Boolean).join(" · ");
}

/** 报名队员主列优先显示实名，编号独立列不使用此格式化。 */
export function registrationMemberName({
  memberRealName,
  memberNo,
  memberId
}: {
  memberRealName?: string | null;
  memberNo?: string | null;
  memberId: string;
}): string {
  return memberRealName?.trim() || memberNo?.trim() || memberId;
}
