import type { RoleBindingItem, PrincipalType } from "@/api/srvf-role-binding";
import type { UserRoleItem } from "@/api/srvf-role";
import type { AccessSubject } from "./access";

export async function readAllPages<T extends { id: string }>(
  read: (
    page: number
  ) => Promise<{ code: number; data: { items: T[]; total: number } }>,
  current: () => boolean
) {
  const result: T[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  for (let page = 1; current(); page++) {
    const { code, data } = await read(page);
    if (!current()) return [];
    if (
      code !== 0 ||
      !Array.isArray(data?.items) ||
      !Number.isSafeInteger(data.total) ||
      (total !== undefined && total !== data.total) ||
      result.length + data.items.length > data.total
    )
      throw Error();
    total = data.total;
    for (const row of data.items) {
      if (!row.id || seen.has(row.id)) throw Error();
      seen.add(row.id);
      result.push(row);
    }
    if (result.length >= data.total) return result;
    if (data.items.length === 0) throw Error();
  }
  return [];
}

export function accessPrincipals(
  subject: AccessSubject,
  positions: { id: string }[]
) {
  const principals: { type: PrincipalType; id: string }[] = [];
  if (subject.userId) principals.push({ type: "USER", id: subject.userId });
  if (subject.memberId) {
    principals.push({ type: "MEMBER", id: subject.memberId });
    for (const position of positions)
      principals.push({ type: "POSITION_ASSIGNMENT", id: position.id });
  }
  return principals;
}

export function withoutDuplicateGlobals(
  bindings: RoleBindingItem[],
  globalRoles: UserRoleItem[]
) {
  const ids = new Set(globalRoles.map(role => role.roleId));
  return bindings.filter(
    row =>
      row.principalType !== "USER" ||
      row.scopeType !== "GLOBAL" ||
      !ids.has(row.roleId)
  );
}
