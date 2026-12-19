import { isEqual } from "@pureadmin/utils";

export type TagLocation = {
  path?: string;
  name?: string | symbol | null;
  query?: object;
  params?: object;
};
export type TagCloseMode = "current" | "left" | "right" | "other";

function routeValues(values: object = {}) {
  return Object.fromEntries(
    Object.entries(values)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [
        key,
        Array.isArray(value)
          ? value.map(item => (item == null ? null : String(item)))
          : value === null
            ? null
            : String(value)
      ])
  );
}

export function matchesTagLocation(tab: TagLocation, location: TagLocation) {
  const sameRoute = Boolean(
    (tab.name && tab.name === location.name) ||
    (tab.path && tab.path === location.path)
  );
  return (
    sameRoute &&
    isEqual(routeValues(tab.query), routeValues(location.query)) &&
    isEqual(routeValues(tab.params), routeValues(location.params))
  );
}

export function findActiveTagIndex(tags: TagLocation[], location: TagLocation) {
  const index = tags.findIndex(tab => matchesTagLocation(tab, location));
  if (index >= 0) return index;
  // Ordinary menu tabs do not store transient filter query strings.
  return tags.findIndex(
    tab =>
      Boolean(tab.path) &&
      tab.path === location.path &&
      !Object.keys(routeValues(tab.params)).length &&
      !Object.keys(routeValues(tab.query)).length
  );
}

export function tabsAfterClose<T extends TagLocation>(
  tags: T[],
  target: TagLocation,
  mode: TagCloseMode,
  fixedCount: number,
  isFixed: (tab: T) => boolean = () => false
) {
  const targetIndex = tags.findIndex(tab => matchesTagLocation(tab, target));
  if (targetIndex < 0 || targetIndex < fixedCount || isFixed(tags[targetIndex]))
    return tags;
  return tags.filter((tab, index) => {
    if (index < fixedCount || isFixed(tab)) return true;
    if (mode === "left") return index >= targetIndex;
    if (mode === "right") return index <= targetIndex;
    if (mode === "other") return index === targetIndex;
    return index !== targetIndex;
  });
}
