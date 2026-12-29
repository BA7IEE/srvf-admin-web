import test from "node:test";
import assert from "node:assert/strict";
import { draftGallery } from "../src/views/srvf/activities-domain/activities/simple/draft-gallery.ts";

test("相册部分上传失败只重试未确认图片，按原顺序绑定，换草稿不复用", async () => {
  const save = draftGallery(), files = [new File(["a"], "a"), new File(["b"], "b")];
  const calls = [], bindings = [];
  const submit = id => save(id, files, async (owner,file) => {
    calls.push(owner + file.name);
    if (calls.length === 2) throw Error();
    return { id: owner + file.name };
  }, async (owner, ids) => { bindings.push([owner,...ids]); return { code: 0 }; }, () => true, () => {});
  await assert.rejects(submit("one"));
  assert.deepEqual(bindings, []);
  await submit("one");
  await submit("two");
  assert.deepEqual(calls, ["onea","oneb","oneb","twoa","twob"]);
  assert.deepEqual(bindings, [["one","onea","oneb"],["two","twoa","twob"]]);
});
test("账号变更阻断绑定，重复点击不并发上传", async () => {
  const save = draftGallery(), file = new File(["a"], "a");
  let active = true, count = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  const submit = () => save("one", [file], async () => {
    count++;
    await gate;
    return { id: "a" };
  }, async () => assert.fail("不得绑定"), () => active, () => {});
  const first = submit();
  await assert.rejects(submit());
  active = false;
  release();
  await assert.rejects(first);
  assert.equal(count, 1);
});
