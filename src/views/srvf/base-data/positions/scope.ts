import type { OrgTreeNode } from "@/api/srvf-organization";
import type {
  PositionOptionItem,
  UpdatePositionBody
} from "@/api/srvf-position";

export function establishmentLabel(value: string | null | undefined): string {
  if (value === "formal") return "正式";
  if (value === "provisional") return "筹建";
  if (value === null) return "未登记";
  return "待核对";
}

export function organizationLabel(node: OrgTreeNode) {
  const identity = node.code ? node.name + "（" + node.code + "）" : node.name;
  return node.nodeTypeCode === "group"
    ? identity + " · " + establishmentLabel(node.establishmentStatusCode)
    : identity;
}

export type ScopeOption = { id: string; label: string; disabled: boolean };

export function positionScopeOptions(
  roots: OrgTreeNode[],
  parents: string[] = []
): ScopeOption[] {
  return roots.flatMap(node => {
    const names = [...parents, organizationLabel(node)];
    return [
      {
        id: node.id,
        label: names.join(" / "),
        disabled: node.status !== "ACTIVE"
      },
      ...positionScopeOptions(node.children, names)
    ];
  });
}

export function positionScopePatch(
  original: string | null | undefined,
  selected: string | undefined
): UpdatePositionBody {
  const next = selected || null;
  if (original === undefined || original === next) return {};
  return {
    applicableOrganizationId: next,
    expectedApplicableOrganizationId: original
  };
}

export function positionOptionsFor(
  rows: PositionOptionItem[],
  organizationId: string
) {
  return rows.filter(
    row =>
      organizationId &&
      (row.applicableOrganizationId === null ||
        row.applicableOrganizationId === organizationId)
  );
}
