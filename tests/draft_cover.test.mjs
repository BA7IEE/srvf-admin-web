import test from "node:test";
import assert from "node:assert/strict";
import {
  canSetCover,
  draftCover
} from "../src/views/srvf/activities-domain/activities/simple/draft-cover.ts";
test("创建权不能代替活动更新和附件上传双授权", () => {
  const codes = [
    "activity.create.record",
    "activity.update.record",
    "attachment.upload.activity"
  ];
  assert.ok(canSetCover(codes));
  assert.ok(!canSetCover(codes.slice(0, 2)));
  assert.ok(!canSetCover(codes.slice(2)));
});
test("同草稿绑定重试不重复上传，更换图片或活动不复用旧附件", async () => {
  const c = draftCover(),
    file = new File(["x"], "a.png"),
    calls = [];
  const upload = async id => ({ id: id + calls.push(id) });
  const save = (id, image, code) =>
    c.save(
      id,
      image,
      upload,
      async () => ({ code }),
      () => true
    );
  await assert.rejects(save("a", file, 1));
  await save("a", file, 0);
  await save("a", new File(["z"], "b.png"), 0);
  await save("b", file, 0);
  assert.deepEqual(calls, ["a", "a", "b"]);
  let live = true,
    bind = 0;
  c.clear();
  await assert.rejects(
    c.save(
      "b",
      file,
      async () => {
        live = false;
        return { id: "att" };
      },
      async () => {
        bind++;
        return { code: 0 };
      },
      () => live
    )
  );
  assert.equal(bind, 0);
});
