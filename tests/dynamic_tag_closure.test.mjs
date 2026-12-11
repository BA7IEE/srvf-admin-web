import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(
  new URL("../src/layout/components/lay-tag/index.vue", import.meta.url),
  "utf8"
);

test("the toolbar and the context menu retain a complete tab identity", () => {
  assert.ok(source.includes("selectRoute ?? activeTag.value"));
  assert.ok(source.includes("tabsAfterClose"));
});

const home = { path: "/welcome" };
const list = { path: "/activities", name: "activities" };
const tabA = {
  path: "/activities/:id",
  name: "detail",
  params: { id: "a" },
  query: { q: "x", unused: undefined }
};
const tabB = {
  path: "/activities/:id",
  name: "detail",
  params: { id: "b" },
  query: { q: "x" }
};
const tabC = {
  path: "/activities/:id",
  name: "detail",
  params: { id: "a" },
  query: { q: "y" }
};
const activeA = {
  path: "/activities/a",
  name: "detail",
  params: { id: "a" },
  query: { q: "x" }
};
const tags = [home, list, tabA, tabB, tabC];

test("a resolved detail matches both route parameters and query, regardless of object identity", async () => {
  const { findActiveTagIndex, matchesTagLocation } =
    await import("../src/layout/components/lay-tag/tag-location.ts");
  assert.equal(findActiveTagIndex(tags, activeA), 2);
  assert.equal(matchesTagLocation(tabB, activeA), false);
  assert.equal(matchesTagLocation(tabC, activeA), false);
  assert.equal(
    findActiveTagIndex(tags, { ...list, query: { q: "ordinary filter" } }),
    1
  );
});

test("close current and close right keep unrelated tabs and reject an unknown route", async () => {
  const { tabsAfterClose } =
    await import("../src/layout/components/lay-tag/tag-location.ts");
  assert.deepEqual(tabsAfterClose(tags, activeA, "current", 1), [
    home,
    list,
    tabB,
    tabC
  ]);
  assert.deepEqual(tabsAfterClose(tags, activeA, "right", 1), [
    home,
    list,
    tabA
  ]);
  assert.strictEqual(
    tabsAfterClose(tags, { ...activeA, query: { q: "absent" } }, "current", 1),
    tags
  );
  assert.strictEqual(
    tabsAfterClose(tags, { ...activeA, query: { q: "absent" } }, "right", 1),
    tags
  );
  const fixed = { name: "other-fixed", meta: { fixedTag: true } };
  assert.deepEqual(
    tabsAfterClose(
      [...tags, fixed],
      activeA,
      "right",
      1,
      tab => tab.meta?.fixedTag
    ),
    [home, list, tabA, fixed]
  );
});
