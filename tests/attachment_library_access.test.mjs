import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as vue from "vue";

const root = "../src/views/srvf/content-domain/attachments/utils/";
const read = name =>
  readFileSync(new URL(root + name + ".ts", import.meta.url), "utf8");
const compile = src =>
  ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText;

function setup(
  codes,
  readPermissions = async () => ({ code: 0, data: { permissions: codes } }),
  overrides = {}
) {
  let configReads = 0;
  const modules = {
    vue,
    "@/utils/http": {
      http: {
        request: (method, path) => {
          assert.equal(method, "get");
          assert.equal(path, "/api/system/v1/rbac/me/permissions");
          return readPermissions();
        }
      }
    },
    "@/api/user": {
      getMyPermissions: async () => ({ code: 0, data: { permissions: codes } })
    },
    "@/api/srvf-attachment-config": {
      getTypeConfigs: async () => {
        configReads++;
        return {
          code: 0,
          data: {
            items: [
              "member",
              "activity",
              "certificate",
              "user-avatar",
              "member-official-portrait",
              "registration-upload-session",
              "content-file",
              "attendance-import-preview"
            ].map(code => ({ code }))
          }
        };
      }
    }
  };
  Object.assign(modules, overrides);
  const load = name => {
    const exp = {};
    new Function("exports", "require", compile(read(name)))(
      exp,
      k => modules[k] || {}
    );
    return exp;
  };
  modules["./access"] = load("access");
  const hook = load("hook");
  const view = hook.useAttachments();
  return {
    view,
    configReads: () => configReads,
    canView: () => view.libraryAccess.allowed.value
  };
}
test("No view code cannot enter the library, even with content upload", async () => {
  for (const codes of [
    [],
    ["attachment.upload.content-image"],
    ["attachment-config.read.type"]
  ]) {
    const ui = setup(codes);
    await ui.view.libraryAccess.refresh();
    assert.equal(ui.canView(), false);
    await ui.view.loadTypeConfigs();
    assert.equal(ui.configReads(), 0);
  }
});
test("A member may see their files without reading system type config", async () => {
  const ui = setup([
    "attachment.view.member.self",
    "attachment.upload.member.self"
  ]);
  await ui.view.libraryAccess.refresh();
  assert.equal(ui.canView(), true);
  assert.equal(ui.view.canView("member"), true);
  assert.equal(ui.view.canView("certificate"), false);
  await ui.view.loadTypeConfigs();
  assert.equal(ui.configReads(), 0);
  ui.view.openUpload();
  assert.equal(ui.view.uploadVisible.value, false);
});
test("Unsupported and disallowed upload types are excluded", async () => {
  const ui = setup([
    "attachment.view.member.self",
    "attachment.upload.member.self",
    "attachment.upload.content-file",
    "attachment-config.read.type"
  ]);
  await ui.view.libraryAccess.refresh();
  await ui.view.loadTypeConfigs();
  assert.equal(ui.configReads(), 1);
  assert.equal(ui.view.canUpload("user-avatar"), false);
  assert.deepEqual(
    ui.view.uploadTypes.value.map(item => item.code),
    ["member", "content-file"]
  );
  ui.view.openUpload();
  assert.equal(ui.view.uploadVisible.value, true);
});
test("A late permissions reply cannot restore a revoked grant", async () => {
  const pending = [];
  const ui = setup([], () => new Promise(resolve => pending.push(resolve)));
  const s = ui.view.libraryAccess;
  const one = s.refresh(),
    two = s.refresh();
  pending[1]({ code: 0, data: { permissions: [] } });
  await two;
  pending[0]({
    code: 0,
    data: { permissions: ["attachment.view.member.self"] }
  });
  await one;
  assert.equal(ui.canView(), false);
  assert.equal(s.failed.value, false);
  const third = s.refresh();
  pending[2]({ code: 50000 });
  await third;
  assert.equal(s.failed.value, true);
  assert.equal(ui.canView(), false);
});

test("An appointment-only permission does not grant global attachment access", async () => {
  const ui = setup(["attachment.view.member.other"], async () => ({
    code: 0,
    data: { permissions: [] }
  }));
  await ui.view.libraryAccess.refresh();
  assert.equal(ui.canView(), false);
});

const image = {
  id: "proof",
  ownerType: "certificate",
  ownerId: "cert",
  mime: "image/png",
  accessUrl: "previous"
};

async function viewer(getAttachmentById) {
  const { view } = setup(["attachment.view.certificate.self"], undefined, {
    "@/api/srvf-attachment": { getAttachmentById }
  });
  await view.libraryAccess.refresh();
  view.dataList.value = [image];
  return view;
}

test("Preview reads a current scoped link and only opens supported raster images", async () => {
  const calls = [];
  const view = await viewer(async id => {
    calls.push(id);
    return { code: 0, data: { ...image, accessUrl: "fresh" } };
  });
  await view.openPreview({ ...image, mime: "application/pdf" });
  await view.openPreview({ ...image, mime: "image/svg+xml" });
  await view.openPreview({ ...image, id: "missing" });
  assert.deepEqual(calls, []);
  await view.openPreview(image);
  assert.deepEqual(calls, ["proof"]);
  assert.equal(view.previewUrl.value, "fresh");
  view.closePreview();
  assert.equal(view.previewUrl.value, "");
  assert.equal(view.previewRow.value, null);
});
test("A late preview reply cannot survive a library reset or a newer selection", async () => {
  const pending = [];
  const view = await viewer(
    () => new Promise(resolve => pending.push(resolve))
  );
  const other = { ...image, id: "second" };
  view.dataList.value.push(other);
  const first = view.openPreview(image),
    second = view.openPreview(other);
  pending[1]({ code: 0, data: { ...other, accessUrl: "second-current" } });
  await second;
  pending[0]({ code: 0, data: image });
  await first;
  assert.equal(view.previewUrl.value, "second-current");
  const last = view.openPreview(image);
  view.clearLibrary();
  pending[2]({ code: 0, data: image });
  await last;
  assert.equal(view.previewUrl.value, "");
  assert.equal(view.previewRow.value, null);
  await view.openPreview(image);
  assert.equal(pending.length, 3);
});
test("Wrong owner, missing link, unreadable file or unavailable preview never reuses a signed link", async () => {
  const view = await viewer(async () => {
    const data = responses.shift();
    if (!data) throw new Error("unavailable");
    return { code: 0, data };
  });
  const responses = [
    image,
    { ...image, ownerId: "different" },
    { ...image, accessUrl: null },
    { ...image, mime: "application/pdf" },
    null
  ];
  await view.openPreview(image);
  assert.equal(view.previewUrl.value, image.accessUrl);
  while (responses.length) {
    await view.openPreview(image);
    assert.equal(view.previewUrl.value, "");
    assert.equal(view.previewFailed.value, true);
  }
});
test("Content state guidance applies only to content deletion, preserving reference errors", async () => {
  const messages = [];
  let code = 29030;
  const { view } = setup(["attachment.delete.content-image"], undefined, {
    "element-plus": { ElMessageBox: { confirm: async () => true } },
    "@/api/srvf-attachment": {
      deleteAttachment: async () => {
        throw { response: { data: { code } } };
      }
    },
    "@/utils/message": { message: text => messages.push(text) },
    "@/api/srvf-content": {
      contentBizErrorMessage: () => (code === 29031 ? "请移除引用" : "原始提示")
    }
  });
  const content = { ...image, ownerType: "content-image" };
  await view.handleDelete(content);
  await view.handleDelete({ ...content, ownerType: "content-file" });
  await view.handleDelete(image);
  code = 29031;
  await view.handleDelete(content);
  assert.match(messages[0], /撤回/);
  assert.match(messages[1], /归档/);
  assert.deepEqual(messages.slice(2), ["原始提示", "请移除引用"]);
});
