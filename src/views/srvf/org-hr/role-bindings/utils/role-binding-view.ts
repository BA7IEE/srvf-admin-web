type OrgTreeOption = { id: string; label: string; children: OrgTreeOption[] };

export function principalSearch(keyword: string): { principalQ?: string } {
  const value = keyword.trim();
  return value ? { principalQ: value } : {};
}

export function collectOrganizationNames(
  tree: OrgTreeOption[]
): Map<string, string> {
  const names = new Map<string, string>();
  const queue = [...tree];
  while (queue.length) {
    const item = queue.pop()!;
    names.set(item.id, item.label.trim());
    queue.push(...item.children);
  }
  return names;
}

export function organizationScopeLabel(
  scope: string,
  organizationId: string | null,
  pending: boolean,
  names: Map<string, string>
): string | null {
  const type =
    scope === "ORGANIZATION"
      ? "指定组织"
      : scope === "ORGANIZATION_TREE"
        ? "组织+下级"
        : null;
  if (type === null) return null;
  if (!organizationId?.trim()) return `${type}：未提供组织`;
  if (pending) return `${type}：正在读取组织名称`;
  const name = names.get(organizationId);
  return name ? `${type}：${name}` : `${type}：组织名称不可用`;
}

export function organizationScopeActionBlockReason(
  scope: string,
  organizationId: string | null,
  pending: boolean,
  names: Map<string, string>
): string | null {
  if (scope !== "ORGANIZATION" && scope !== "ORGANIZATION_TREE") return null;
  if (pending) return "组织名称读取中，暂不可操作。";
  if (!organizationId?.trim() || !names.get(organizationId)?.trim()) {
    return "无法确认组织范围，暂不可操作；请检查组织是否存在及读取权限后刷新。";
  }
  return null;
}
