import type { LocationQuery } from "vue-router";
import { getRecentAccountId } from "@/utils/auth";

export const activityListPath = "/srvf/activities-domain/activities";

/** Only forward the list's own query keys; detail tabs and create are not list filters. */
export function activityListQuery(query: LocationQuery) {
  if (query.view === "submitted")
    return { view: query.view, page: query.page, pageSize: query.pageSize };
  const {
    view,
    statusCode,
    initiatedByMe,
    page,
    pageSize,
    phase,
    organizationId,
    includeDescendants,
    activityTypeCode,
    requestType,
    dateFrom,
    dateTo
  } = query;
  return {
    view,
    statusCode,
    initiatedByMe,
    page,
    pageSize,
    phase,
    organizationId,
    includeDescendants,
    activityTypeCode,
    requestType,
    dateFrom,
    dateTo,
    q:
      view === "drafts" || view === "reviews" || statusCode === "draft"
        ? undefined
        : query.q
  };
}

// 私人检索词与返回焦点只跟随本账号的当前浏览历史，不写到链接和页签。
export function activityListState(query: LocationQuery) {
  const saved = window.history.state?.srvfActivityList;
  const account = getRecentAccountId();
  if (!account || saved?.account !== account) return {};
  return { srvfActivityList: { ...saved, view: saved.view ?? query.view } };
}

export function listContext(query: LocationQuery): LocationQuery {
  if (query.view === "submitted") return activityListQuery(query);
  const saved = activityListState(query).srvfActivityList;
  if (query.view && query.view !== saved?.view) return query;
  return saved ?? query;
}

export function listPageNumber(
  value: unknown,
  fallback: number,
  max = Number.MAX_SAFE_INTEGER
) {
  const number =
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : 0;
  return Number.isSafeInteger(number) && number > 0 && number <= max
    ? number
    : fallback;
}
