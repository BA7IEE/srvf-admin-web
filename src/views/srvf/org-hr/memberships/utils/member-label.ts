import type { MembershipItem } from "@/api/srvf-membership";

/** 使用后端提供的统一队员标签；缺少队员资料时不显示系统内部编号。 */
export function formatMembershipMember({ member }: MembershipItem) {
  return member?.label?.trim() || "队员信息暂不可用";
}
