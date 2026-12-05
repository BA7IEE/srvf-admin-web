import type { LocationQuery } from "vue-router";

export const activityListPath = "/srvf/activities-domain/activities";

/** Only forward the list's own query keys; detail tabs and create are not list filters. */
export function activityListQuery(query: LocationQuery) {
  const { q, statusCode, initiatedByMe, page, pageSize, phase } = query;
  return { q, statusCode, initiatedByMe, page, pageSize, phase };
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
