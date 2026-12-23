import { h } from "vue";
import { addDrawer, closeDrawer } from "@/components/ReDrawer";
import { hasPerms } from "@/utils/auth";
import AccessPanel from "./access-panel.vue";

export type AccessSubject = {
  memberId: string | null;
  userId: string | null;
  label: string;
};

export function canViewAccess() {
  return [
    "position-assignment.read.record",
    "position-assignment.create.record",
    "rbac.user-role.read",
    "rbac.user-role.create",
    "role-binding.read.record"
  ].some(code => hasPerms(code));
}

export function openAccess(subject: AccessSubject, onAssigned?: () => void) {
  if (!canViewAccess()) return;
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
