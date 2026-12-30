import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as vue from "vue";
import { compileScript, parse } from "vue/compiler-sfc";
import * as state from "../src/views/srvf/activities-domain/activities/simple/state.ts";
import * as errors from "../src/api/srvf-error.ts";

const filename = "PublishedBodyChange.vue";
const source = readFileSync(
  new URL(
    "../src/views/srvf/activities-domain/activities/components/" + filename,
    import.meta.url
  ),
  "utf8"
);
const { descriptor } = parse(source, { filename });
const compiled = ts.transpileModule(
  compileScript(descriptor, { id: "test" }).content,
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }
).outputText;

async function openEditor() {
  const data = {
    activity: {
      id: "published",
      statusCode: "published",
      content: state.asMarkdownContent("已公开")
    },
    myResponsibility: { responsibilityType: "owner" },
    initiator: { id: "former" },
    publishReview: { status: null }
  };
  const writes = [];
  const api = {
    getManagedChangeState: async () => ({ code: 0, data }),
    submitPublishedChange: async (...args) => {
      writes.push(args);
      return {
        code: 0,
        data: {
          activityId: "published",
          requestType: "change",
          status: "pending"
        }
      };
    }
  };
  let mount;
  const modules = {
    "../submitted/link.vue": {},
    vue: {
      ...vue,
      onMounted: fn => {
        mount = fn;
      },
      onBeforeUnmount() {}
    },
    "@/api/srvf-activity-publish-review": api,
    "@/api/srvf-error": errors,
    "../simple/state": state,
    "./ActivityMarkdownEditor.vue": {}
  };
  const exports = {};
  new Function("require", "exports", compiled)(name => {
    assert.ok(Object.hasOwn(modules, name), name);
    return modules[name];
  }, exports);
  const editor = exports.default.setup(
    { activityId: "published" },
    { expose() {} }
  );
  await mount();
  assert.equal(editor.visible.value, true);
  editor.editing.value = true;
  editor.body.value = "拟修改内容";
  return { editor, data, api, writes };
}

for (const reason of ["换负责人", "改为待审", "权限拒绝", "已不可见"]) {
  test(`已发活动编辑中${reason}，只保留正式详情，不送审也不显示成功`, async () => {
    const { editor, data, api, writes } = await openEditor();
    if (reason === "换负责人") data.myResponsibility = null;
    else if (reason === "改为待审") data.publishReview.status = "pending";
    else
      api.getManagedChangeState = async () => {
        throw { response: { status: reason === "权限拒绝" ? 403 : 404 } };
      };
    await editor.submit();
    assert.equal(writes.length, 0);
    assert.equal(editor.visible.value, false);
    assert.equal(editor.editing.value, false);
    assert.doesNotMatch(editor.notice.value, /已提交|成功/);
    assert.match(editor.notice.value, /权限|状态/);
  });
}

test("提交请求被拒后收起编辑，不能显示已提交", async () => {
  const { editor, api } = await openEditor();
  let attempts = 0;
  api.submitPublishedChange = async () => {
    attempts++;
    throw { response: { status: 403 } };
  };
  await editor.submit();
  await editor.submit();
  assert.equal(attempts, 1);
  assert.equal(editor.visible.value, false);
  assert.equal(editor.editing.value, false);
  assert.match(editor.notice.value, /权限/);
  assert.doesNotMatch(editor.notice.value, /已提交/);
});

test("网络中断保留输入，现负责人重新核对后只能提交变更申请", async () => {
  const { editor, api, writes } = await openEditor();
  const read = api.getManagedChangeState;
  api.getManagedChangeState = async () => {
    throw new Error("offline");
  };
  await editor.submit();
  assert.equal(writes.length, 0);
  assert.equal(editor.editing.value, true);
  assert.equal(editor.body.value, "拟修改内容");
  api.getManagedChangeState = read;
  await editor.submit();
  assert.deepEqual(writes, [
    ["published", { content: state.asMarkdownContent("拟修改内容") }, [], []]
  ]);
  assert.equal(editor.notice.value, "正文变更已提交审核。");
  assert.equal(editor.editing.value, false);
});
