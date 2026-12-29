import { getMyPermissions } from "@/api/user";
import {
  actionStateBatch,
  getMyGlobalPermissions,
  type ActionStateItem
} from "@/api/srvf-authz";
import {
  getPendingPublishReviews,
  type PendingReviewFilter
} from "@/api/srvf-activity-publish-review";
import {
  actionPermission,
  readPermission,
  reviewRecord
} from "../../../workbench/publish-review/state";
import {
  getOrgTreeOptions,
  type OrgTreeOptionItem
} from "@/api/srvf-organization";
import {
  frozenOrganizationId,
  frozenTitle
} from "../../../workbench/publish-review/snapshot";
import {
  actionableIds,
  canVerifyReviews,
  matchesTitle,
  scopedRows,
  type WorkspaceRow
} from "./workspace";

async function selectedOrganizations(
  filter: PendingReviewFilter,
  permissions: string[]
) {
  const root = filter.organizationId;
  if (!root) return null;
  const ids = new Set([root]);
  if (!filter.includeDescendants) return ids;
  if (!permissions.includes("org.read.node")) throw Error("无法核实下级部门");
  const { code, data } = await getOrgTreeOptions();
  if (code !== 0 || !Array.isArray(data)) throw Error("无法核实下级部门");
  function walk(rows: OrgTreeOptionItem[], selected = false) {
    for (const row of rows) {
      const matches = selected || row.id === root;
      if (matches) ids.add(row.id);
      if (row.children) walk(row.children, matches);
    }
  }
  walk(data);
  return ids;
}

export async function reviewQueue(
  userId: string,
  filter: PendingReviewFilter,
  q: string | undefined,
  current: () => boolean,
  onReadVerified?: () => void
): Promise<WorkspaceRow[] | null> {
  const [effective, global] = await Promise.all([
    getMyPermissions(),
    getMyGlobalPermissions().catch(() => null)
  ]);
  if (
    !current() ||
    !userId ||
    effective.code !== 0 ||
    !Array.isArray(effective.data?.permissions)
  )
    throw Error("无法核对当前审核权限");
  // 菜单仍可能保留旧许可。只有本次确实可读时，才提供单独查阅的入口。
  if (!effective.data.permissions.includes(readPermission)) return null;
  onReadVerified?.();
  const actions = Object.values(actionPermission).filter(action =>
    effective.data.permissions.includes(action)
  );
  if (!actions.length) return null;
  if (global?.code !== 0 || !Array.isArray(global.data?.permissions))
    throw Error("无法核对逐条查验权限");
  if (!canVerifyReviews(actions, global.data.permissions)) return null;
  const orgs = await selectedOrganizations(filter, effective.data.permissions);
  return scopedRows(
    (page, size) =>
      getPendingPublishReviews(page, size, { requestType: filter.requestType }),
    row => row.id,
    async rows => {
      // 旧接口的 activityQ 和 activityTitle 可能来自送审后的私人稿。
      // 只在已获权的申请快照内查找，不把实时标题或其命中数量带给审核人。
      const candidates = rows
        .map(row => reviewRecord(row, row.id))
        .filter(
          row =>
            row.status === "pending" &&
            !row.directPublish &&
            (!orgs || orgs.has(frozenOrganizationId(row.snapshot))) &&
            row.submittedByUserId !== userId &&
            matchesTitle(frozenTitle(row.snapshot), q)
        );
      const items: ActionStateItem[] = candidates.flatMap(row =>
        actions.map(action => ({
          resourceType: "activity_publish_review",
          resourceId: row.id,
          action
        }))
      );
      if (!items.length) return [];
      const result = await actionStateBatch(items);
      if (!current() || result.code !== 0) throw Error("无法核对申请范围");
      const allowed = actionableIds(items, result.data.items);
      return candidates
        .filter(row => allowed.has(row.id))
        .map(review => ({
          id: review.id,
          title: frozenTitle(review.snapshot),
          review
        }));
    },
    current
  );
}
