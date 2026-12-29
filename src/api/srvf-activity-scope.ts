import type {
  ActivityDetail,
  ActivityItem,
  ActivityListQuery,
  ActivityListResult
} from "./srvf-activity";

// 旧版列表没有发布审计，取消和归档可能来自未发布的私人稿。
// 只有详情的 publishedAt 能区分这两种来源。
export const formalStatuses = ["published", "completed", "terminated"];
const personalStatuses = ["draft", "cancelled", "archived"];

export function activityScopes(status?: string, restricted = false) {
  // Q-A7 固定返回 published + completed，传任何状态也不会进一步缩小。
  if (restricted) return [{ statusCode: "published" }];
  if (!status) return formalStatuses.map(statusCode => ({ statusCode }));
  if (formalStatuses.includes(status)) return [{ statusCode: status }];
  if (personalStatuses.includes(status))
    return [{ statusCode: status, initiatedByMe: true }];
  throw new Error("活动状态无法核实");
}

export function verifiedStatus(
  row: Pick<ActivityItem, "statusCode">,
  status: string,
  restricted: boolean
) {
  return restricted
    ? ["published", "completed"].includes(row.statusCode)
    : row.statusCode === status;
}

export function wasPublished(
  row: Pick<ActivityDetail, "statusCode" | "publishedAt">
) {
  return (
    formalStatuses.includes(row.statusCode) ||
    (["cancelled", "archived"].includes(row.statusCode) &&
      !!row.publishedAt &&
      Number.isFinite(Date.parse(row.publishedAt)))
  );
}

export function canOpenActivity(
  row: ActivityDetail,
  id: string,
  memberId?: string | null
) {
  if (!id || row?.id !== id) return false;
  return (
    wasPublished(row) ||
    (personalStatuses.includes(row.statusCode) &&
      !!memberId?.trim() &&
      memberId === row.initiatorMemberId)
  );
}

/**
 * 只请求确定范围，在服务端计数后按状态分组拼页。默认三次分页请求，
 * 跨页时只补齐需要的片段，不扫描全部记录，不在每行读取详情。
 */
export async function readActivityPage(
  query: ActivityListQuery,
  restricted: boolean,
  read: (query: ActivityListQuery) => Promise<ActivityListResult>,
  current: () => boolean
): Promise<ActivityListResult> {
  const { page = 1, pageSize = 20 } = query;
  const scopes = activityScopes(query.statusCode, restricted);
  const invalid = () => new Error("活动范围或分页已改变，请重新查询");
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > 100 ||
    !Number.isSafeInteger(page * pageSize)
  )
    throw invalid();
  async function part(
    scope: (typeof scopes)[number],
    index: number,
    total?: number
  ) {
    if (!current()) throw invalid();
    const { data, code } = await read({
      ...query,
      ...scope,
      page: index,
      pageSize
    });
    if (
      !current() ||
      code !== 0 ||
      data?.page !== index ||
      data.pageSize !== pageSize ||
      !Number.isSafeInteger(data.total) ||
      data.total < 0 ||
      (total !== undefined && data.total !== total) ||
      !Array.isArray(data.items) ||
      data.items.length !==
        Math.min(pageSize, Math.max(0, data.total - (index - 1) * pageSize)) ||
      data.items.some(
        row => !row?.id || !verifiedStatus(row, scope.statusCode, restricted)
      )
    ) {
      throw invalid();
    }
    return data;
  }
  const parts = await Promise.all(
    scopes.map((scope, i) => part(scope, i ? 1 : page))
  );
  const total = parts.reduce((n, group) => n + group.total, 0);
  const items: ActivityItem[] = [];
  let skip = (page - 1) * pageSize;
  for (const [i, group] of parts.entries()) {
    if (skip >= group.total) {
      skip -= group.total;
      continue;
    }
    while (items.length < pageSize && skip < group.total) {
      const index = Math.floor(skip / pageSize) + 1;
      const result =
        index === group.page
          ? group
          : await part(scopes[i], index, group.total);
      const rows = result.items.slice(
        skip % pageSize,
        (skip % pageSize) + pageSize - items.length
      );
      items.push(...rows);
      skip += rows.length;
    }
    skip = 0;
    if (items.length === pageSize) break;
  }
  if (!current() || new Set(items.map(row => row.id)).size !== items.length)
    throw invalid();
  return { code: 0, message: "ok", data: { items, total, page, pageSize } };
}
