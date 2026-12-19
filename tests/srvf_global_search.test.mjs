import assert from "node:assert/strict";
import { test } from "node:test";
import { loadSearchGroup } from "../src/srvf-kit/composables/global-search-request.ts";

const makeGroup = items => ({ items, label: "活动" });

test("successful results and genuine empty results remain distinct", async () => {
  const items = [{ id: "activity-fixture" }];
  const request = async () => ({ code: 0, data: { items } });
  assert.deepEqual(await loadSearchGroup(request, makeGroup), makeGroup(items));
  assert.equal(
    await loadSearchGroup(
      async () => ({ code: 0, data: { items: [] } }),
      makeGroup
    ),
    null
  );
});

test("denied groups are omitted", async () => {
  for (const code of [30100, 40300]) {
    assert.equal(
      await loadSearchGroup(async () => ({ code, data: null }), makeGroup),
      null
    );
  }
  const request = async () => {
    throw { response: { status: 403 } };
  };
  assert.equal(await loadSearchGroup(request, makeGroup), null);
});

test("network and other request errors can report an unavailable group", async () => {
  const offline = async () => {
    throw new TypeError("disconnected");
  };
  assert.equal(await loadSearchGroup(offline, makeGroup), "failed");
  assert.equal(
    await loadSearchGroup(async () => ({ code: 50000, data: null }), makeGroup),
    "failed"
  );
  assert.equal(
    await loadSearchGroup(async () => ({ code: 0, data: null }), makeGroup),
    "failed"
  );
});
