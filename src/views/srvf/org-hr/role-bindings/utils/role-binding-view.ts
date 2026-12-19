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
  while (queue.length) {
    const { node, ancestors } = queue.pop()!;
    const name = node.label.trim();
    const path = [...ancestors, name || `名称不可用（组织标识：${node.id}）`];
    if (name) names.set(node.id, path.join(" / "));
    queue.push(
      ...node.children.map(child => ({ node: child, ancestors: path }))
    );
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
  return name
    ? `${type}：${name}（组织标识：${organizationId}）`
    : `${type}：组织名称不可用（组织标识：${organizationId}）`;
}

export function organizationScopeActionBlockReason(
  scope: string,
  organizationId: string | null,
  pending: boolean
): string | null {
  if (scope !== "ORGANIZATION" && scope !== "ORGANIZATION_TREE") return null;
  if (pending) return "组织名称读取中，暂不可操作。";
  if (!organizationId?.trim())
    return "缺少组织标识，无法确认范围，暂不可操作。";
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
    return "组织名称不可用，请核对完整组织标识后操作。";
  return null;
}

/** 选择组织时同时显示可读层级和唯一标识，避免同名选项不可区分。 */
export function organizationOptionLabel(
  id: string,
  fallback: string,
  names: Map<string, string>
): string {
  return `${names.get(id) || fallback}（组织标识：${id}）`;
}
