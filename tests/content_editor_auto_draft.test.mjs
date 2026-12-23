import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const editor = readFileSync(
  resolve(root, "src/views/srvf/content-domain/contents/markdown-editor.vue"),
  "utf8"
);
const form = readFileSync(
  resolve(root, "src/views/srvf/content-domain/contents/form.vue"),
  "utf8"
);
const hook = readFileSync(
  resolve(root, "src/views/srvf/content-domain/contents/utils/hook.ts"),
  "utf8"
);

test("new-content image upload auto-saves a draft instead of only blocking", () => {
  assert.match(editor, /ensureUploadContentId\?: \(\) => Promise<string>/);
  assert.match(editor, /if \(!contentId && props\.ensureUploadContentId\)/);
  assert.match(editor, /contentId = await props\.ensureUploadContentId\(\)/);
  assert.match(editor, /请先填写标题和内容类型，系统会自动保存草稿并插入图片/);
  // The old hard stop must not run before ensureUploadContentId is tried.
  const ensureIdx = editor.indexOf("props.ensureUploadContentId()");
  const blockIdx = editor.indexOf("请先保存草稿，再插入图片");
  assert.ok(ensureIdx > 0, "editor must call ensureUploadContentId");
  assert.ok(blockIdx > ensureIdx, "blocking prompt is only a fallback");

  assert.match(form, /ensureUploadContentId\?: \(\) => Promise<string>/);
  assert.match(form, /:ensure-upload-content-id="ensureUploadContentId"/);

  assert.match(hook, /async function ensureDraft\(\): Promise<string>/);
  assert.match(hook, /ensureUploadContentId: ensureDraft/);
  assert.match(hook, /if \(ensureInFlight\) return ensureInFlight/);
  assert.match(
    hook,
    /const (\w+) = buildPayload\(curData\);\s*const \{ code, data \} = await createContent\(\1\);/
  );
  assert.match(hook, /persistedId = data\.id/);
  assert.match(hook, /contentId: persistedId/);
  assert.match(
    hook,
    /if \(persistedId\) \{\s*const \{ contentTypeCode, body, \.\.\.otherChanges \} = payload;\s*result\s*=\s*await updateContent\(\s*persistedId,/
  );
  assert.match(hook, /请先填写标题和内容类型，系统会自动保存草稿并插入图片/);
  assert.match(hook, /body !== savedBody \? \{ body \} : \{\}/);
  assert.match(editor, /att\.ownerId !== contentId/);
  assert.match(editor, /insertImage\(f, att\.id\)/);
  assert.doesNotMatch(hook, /contentId: isEdit && row \? row\.id : ""/);
});

test("content editor requires original Markdown, never reconstructed preview addresses", () => {
  const api = readFileSync(resolve(root, "src/api/srvf-content.ts"), "utf8");
  assert.match(api, /\brawBody:\s*string;/);
  assert.match(hook, /typeof data\.rawBody !== "string"/);
  assert.match(hook, /body:\s*data\.rawBody,/);
  assert.doesNotMatch(hook, /\bdetail\.body\b|\bdata\.body\b/);
});
