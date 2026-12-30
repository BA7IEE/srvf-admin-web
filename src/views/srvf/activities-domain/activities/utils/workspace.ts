import type { OrgTreeOptionItem } from "@/api/srvf-organization";
import type { ActivityItem } from "@/api/srvf-activity";
import type {
  ManagedDraftListItem,
  PublishReview
} from "@/api/srvf-activity-publish-review";
import type { ActionStateItem, ActionStateResultItem } from "@/api/srvf-authz";

// 同名部门按上级路径区分；提交时仍只传组织 ID，由服务端判断包含下级的范围。
export function departmentChoices(tree: OrgTreeOptionItem[]) {
  const result: { id: string; label: string; path: string }[] = [];
  function collect(nodes: OrgTreeOptionItem[], parent: string) {
    for (const { id, label, children } of nodes) {
      const path = parent ? `${parent} / ${label}` : label;
      result.push({ id, label, path });
      if (children?.length) collect(children, path);
    }
  }
  collect(tree, "");
  return result;
}

export type WorkspaceRow =
  | {
      id: string;
      title: string;
      activity: ActivityItem;
      managed?: never;
      review?: never;
    }
  | {
      id: string;
      title: string;
      activity?: never;
      managed: ManagedDraftListItem;
      review?: never;
    }
  | {
      id: string;
      title: string;
      activity?: never;
      managed?: never;
      review: PublishReview;
    };

type Page<T> = { page: number; pageSize: number; total: number; items: T[] };

// 本人管理列表可能另含协作记录，审核读范围也可能包含本人申请。
// 先验证连续分页再分类。断页、重复或中途失权都不能产出一个看似准确的总数。
export async function scopedRows<T>(
  read: (
    page: number,
    size: number
  ) => Promise<{ code: number; data: Page<T> }>,
  id: (row: T) => string,
  select: (rows: T[]) => Promise<WorkspaceRow[]>,
  current: () => boolean
) {
  const rows: WorkspaceRow[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  const size = 100;
  const failed = () => new Error("列表已改变，请重新加载");
  for (let page = 1; current(); page++) {
    const { code, data } = await read(page, size);
    if (
      !current() ||
      code !== 0 ||
      !Array.isArray(data?.items) ||
      data.page !== page ||
      data.pageSize !== size ||
      !Number.isSafeInteger(data.total) ||
      data.total < 0 ||
      (total !== undefined && total !== data.total) ||
      data.items.length !== Math.min(size, data.total - seen.size)
    )
      throw failed();
    total = data.total;
    for (const row of data.items) {
      const key = id(row);
      if (!key || seen.has(key)) throw failed();
      seen.add(key);
    }
    rows.push(...(await select(data.items)));
    if (!current()) throw failed();
    if (seen.size === total) return rows;
  }
  throw failed();
}

export function matchesTitle(title: string, q?: string) {
  return !q || title.toLocaleLowerCase().includes(q.toLocaleLowerCase());
}

export function ownDrafts(
  items: ManagedDraftListItem[],
  q?: string
): WorkspaceRow[] {
  return items
    .filter(
      row =>
        row.relationship === "initiator" &&
        row.statusCode === "draft" &&
        matchesTitle(row.title, q)
    )
    .map(managed => ({
      id: managed.activityId,
      title: managed.title,
      managed
    }));
}

// 动作码只表示可以申请核验。审批范围要逐条取服务端裁决。
export function canVerifyReviews(actions: string[], permissions: string[]) {
  return (
    actions.length > 0 && permissions.includes("authz.action-state.decision")
  );
}

// 只认服务端回显的同一份申请、同一动作。缺失或错位不能推断允许。
export function actionableIds(
  asked: ActionStateItem[],
  answers: ActionStateResultItem[]
) {
  if (!Array.isArray(answers) || answers.length !== asked.length)
    throw Error("无法核实可办范围");
  const allowed = new Set<string>();
  asked.forEach((item, i) => {
    const answer = answers[i];
    if (
      answer?.resourceId !== item.resourceId ||
      answer.resourceType !== item.resourceType ||
      answer.action !== item.action ||
      typeof answer.allowed !== "boolean"
    )
      throw Error("申请范围已变化");
    if (answer.allowed) allowed.add(answer.resourceId);
  });
  return allowed;
}
