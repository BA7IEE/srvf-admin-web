type OrgTreeOption = { id: string; label: string; children: OrgTreeOption[] };

export function principalSearch(keyword: string): { principalQ?: string } {
  const value = keyword.trim();
  return value ? { principalQ: value } : {};
}

export function collectOrganizationNames(
  tree: OrgTreeOption[]
): Map<string, string> {
  const names = new Map<string, string>();
  const queue = tree.map(node => ({ node, ancestors: [] as string[] }));
  const totals = new Map<string, number>();
  while (queue.length) {
    const { node, ancestors } = queue.shift()!;
    const name = node.label.trim();
    const path = [...ancestors, name || "组织名称暂不可用"];
    if (name) {
      const fullName = path.join(" / ");
      names.set(node.id, fullName);
      totals.set(fullName, (totals.get(fullName) ?? 0) + 1);
    }
    queue.push(
      ...node.children.map(child => ({ node: child, ancestors: path }))
    );
  }
  // 在同一次读取的目录里按显示顺序区分同一层级下的重名组织。
  const seen = new Map<string, number>();
  for (const [id, label] of names) {
    if ((totals.get(label) ?? 0) <= 1) continue;
    const nth = (seen.get(label) ?? 0) + 1;
    seen.set(label, nth);
    names.set(id, `${label}（同名组织 ${nth}）`);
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
  return `${type}：${name || "组织名称暂不可用"}`;
}

export function organizationScopeActionBlockReason(
  scope: string,
  organizationId: string | null,
  pending: boolean
): string | null {
  if (scope !== "ORGANIZATION" && scope !== "ORGANIZATION_TREE") return null;
  if (pending) return "组织名称读取中，暂不可操作。";
  if (!organizationId?.trim())
    return "缺少组织信息，无法确认范围，暂不可操作。";
  return null;
}

export function organizationScopeNotice(
  scope: string,
  organizationId: string | null,
  pending: boolean,
  names: Map<string, string>
): string | null {
  const reason = organizationScopeActionBlockReason(
    scope,
    organizationId,
    pending
  );
  if (reason) return reason;
  if (
    (scope === "ORGANIZATION" || scope === "ORGANIZATION_TREE") &&
    organizationId &&
    !names.get(organizationId)?.trim()
  )
    return "组织名称暂不可用，请展开技术详情核对组织编号后再操作。";
  return null;
}

/** 选择组织时显示可读层级，重名时按列表顺序区分。 */
export function organizationOptionLabel(
  id: string,
  fallback: string,
  names: Map<string, string>
): string {
  const label = names.get(id) || fallback || "组织名称暂不可用";
  const matches = [...names].filter(([, name]) => name === label);
  const index = matches.findIndex(([key]) => key === id);
  return matches.length > 1 && index >= 0
    ? `${label}（同名组织 ${index + 1}）`
    : label;
}
