import { hasPerms } from "@/utils/auth";
import { h } from "vue";
import { addDrawer, closeDrawer } from "@/components/ReDrawer";
import { globalAllowed } from "@/views/srvf/menu-access";
import AccessPanel from "./access-panel.vue";

export type AccessSubject = {
  memberId: string | null;
  userId: string | null;
  label: string;
};

export function canViewAccess(
  subject?: Pick<AccessSubject, "memberId" | "userId">
) {
  return [
    "position-assignment.read.record",
    "position-assignment.create.record",
    "rbac.user-role.read",
    "rbac.user-role.create",
    "role-binding.read.record"
  ].some(code => {
    if (subject && code.startsWith("rbac.user-role.") && !subject.userId)
      return false;
    if (subject && code.startsWith("position-assignment.") && !subject.memberId)
      return false;
    return subject ? globalAllowed(code) : hasPerms(code);
  });
}

export function openAccess(subject: AccessSubject, onAssigned?: () => void) {
  if (!canViewAccess(subject)) return;
  addDrawer({
    title: "权限与职务",
    size: "min(760px, 100vw)",
    hideFooter: true,
    contentRenderer: ({ options, index }) =>
      h(AccessPanel, {
        subject,
        onAssigned,
        onDismiss: () => closeDrawer(options, index)
      })
  });
}
