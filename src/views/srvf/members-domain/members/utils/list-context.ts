import type { LocationQuery } from "vue-router";
import { getRecentAccountId, recentSessionEpoch } from "@/utils/auth";

export const memberListName = "SrvfMembers";

// A new document cannot inherit private state even if a browser duplicates its history.
const documentKey = Math.random().toString(36).slice(2);
const scrollPositions = new Map<string, { outer: number; table: number }>();
let entrySequence = 0;

export function memberScrollEntry(scope: string) {
  const saved = window.history.state?.srvfMemberScroll;
  if (saved?.scope === scope && typeof saved.key === "string") return saved.key;
  const key = `${scope}:${++entrySequence}`;
  window.history.replaceState(
    { ...window.history.state, srvfMemberScroll: { scope, key } },
    ""
  );
  return key;
}

// On popstate the browser has already left the entry. Store only scroll
// coordinates here, keyed by the departing entry rather than by its URL.
export function saveMemberScroll(key: string, outer: number, table: number) {
  scrollPositions.delete(key);
  scrollPositions.set(key, { outer, table });
  if (scrollPositions.size > 64) {
    const oldest = scrollPositions.keys().next();
    if (!oldest.done) scrollPositions.delete(oldest.value);
  }
}

export function memberScrollPosition(key: string) {
  return scrollPositions.get(key);
}

export function memberListScope() {
  const account = getRecentAccountId();
  return account && `${documentKey}:${recentSessionEpoch.value}:${account}`;
}

export function memberListQuery(query: LocationQuery) {
  const { gradeCode, status, hasAccount, page, pageSize } = query;
  return {
    gradeCode:
      typeof gradeCode === "string" && /^[a-z\d_-]{1,100}$/i.test(gradeCode)
        ? gradeCode
        : undefined,
    status: status === "ACTIVE" || status === "INACTIVE" ? status : undefined,
    hasAccount:
      hasAccount === "true" || hasAccount === "false" ? hasAccount : undefined,
    page: typeof page === "string" && /^\d+$/.test(page) ? page : undefined,
    pageSize:
      typeof pageSize === "string" && /^\d+$/.test(pageSize)
        ? pageSize
        : undefined
  } as const;
}
