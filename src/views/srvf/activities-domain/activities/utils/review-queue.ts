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
  current: () => boolean
): Promise<WorkspaceRow[] | null> {
  const [effective, global] = await Promise.all([
    getMyPermissions(),
    getMyGlobalPermissions()
  ]);
  if (
    !current() ||
    !userId ||
    effective.code !== 0 ||
    global.code !== 0 ||
    !effective.data.permissions.includes(readPermission)
  )
    throw Error("无法核对当前审核权限");
  const actions = Object.values(actionPermission).filter(action =>
    effective.data.permissions.includes(action)
  );
  const canVerify = global.data.permissions.includes(
    "authz.action-state.decision"
  );
  const globalAction = actions.some(action =>
    global.data.permissions.includes(action)
  );
  if (!actions.length || (!canVerify && !globalAction)) return null;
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
      let allowed: Set<string> | undefined;
      if (canVerify && items.length) {
        const result = await actionStateBatch(items);
        if (!current() || result.code !== 0) throw Error("无法核对申请范围");
        allowed = actionableIds(items, result.data.items);
      }
      return candidates
        .filter(row => (allowed ? allowed.has(row.id) : globalAction))
        .map(review => ({
          id: review.id,
          title: frozenTitle(review.snapshot),
          review
        }));
    },
    current
  );
}
