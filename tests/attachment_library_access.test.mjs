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
  readPermissions = async () => ({ code: 0, data: { permissions: codes } })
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
