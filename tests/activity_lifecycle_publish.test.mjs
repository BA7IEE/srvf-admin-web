import assert from "node:assert/strict";
import { test } from "node:test";
import { publishReceiptMessage } from "../src/views/srvf/activities-domain/activities/utils/publish-receipt.ts";

const target = "target-activity";

test("a successful compatibility draft receipt reports a submitted review", () => {
  assert.deepEqual(
    publishReceiptMessage(target, {
      code: 0,
      data: { id: target, statusCode: "draft" }
    }),
    { text: "已提交发布审核，请等待审核结果。", type: "success" }
  );
});

test("a published receipt confirms that the activity was published", () => {
  assert.deepEqual(
    publishReceiptMessage(target, {
      code: 0,
      data: { id: target, statusCode: "published" }
    }),
    { text: "活动已发布。", type: "success" }
  );
});

test("an unrecognized receipt prompts a refresh without reporting success", () => {
  for (const receipt of [
    null,
    { code: 0, data: null },
    { code: 0, data: { id: "other-activity", statusCode: "published" } },
    { code: 0, data: { id: target, statusCode: "cancelled" } },
    { code: 30100, data: { id: target, statusCode: "published" } }
  ]) {
    assert.deepEqual(publishReceiptMessage(target, receipt), {
      text: "暂时无法确认发布状态，请刷新活动详情后核对。",
      type: "warning"
    });
  }
});
