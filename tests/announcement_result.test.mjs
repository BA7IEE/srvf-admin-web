import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
const stub =
  "data:text/javascript," +
  encodeURIComponent(`
export const hasPerms = () => true, message=()=>{}, bizErrorMessage=()=> "请稍后重试"
export const previewAnnouncementImport= async payload => ({code:0,data:{summary:{ok:1}, organizations:[{status:'ok',organizationId:'preview-id'}],positions:[],supervisions:[]}})
export let executeAnnouncementImport
export const setExecute=fn=>{executeAnnouncementImport=fn}
`);
const hook = registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === "@/api/srvf-error")
      return {url:new URL("../src/api/srvf-error.ts",import.meta.url).href,shortCircuit:true};

    if (ctx.parentURL?.endsWith("/announcement-import/utils/hook.ts")) {
      if (specifier.startsWith("@/")) return { url: stub, shortCircuit: true };
      if (specifier === "./payload") return next("./payload.ts", ctx);
    }
    return next(specifier, ctx);
  }
});
const { useAnnouncementImport } =
  await import("../src/views/srvf/tools/announcement-import/utils/hook.ts");
const { setExecute } = await import(stub);
hook.deregister();
async function begin() {
  const ctx = useAnnouncementImport();
  ctx.rawText.value = JSON.stringify({
    organizations: [{ code: "sample", parentCode: "root", name: "甲" }]
  });
  await ctx.runPreview();
  assert.equal(ctx.readyToExecute.value, true);
  return ctx;
}
test("同一行从预览到实际创建时，结果来源与确认按钮保持一致", async () => {
  const ctx = await begin();
  assert.equal(ctx.result.value.phase, "preview");
  const data = {
    summary: { ok: 1 },
    organizations: [{ status: "ok", organizationId: "final-id" }],
    positions: [],
    supervisions: []
  };
  setExecute(async () => ({ code: 0, data }));
  await ctx.runExecute();
  assert.equal(ctx.result.value.phase, "executed");
  assert.equal(ctx.result.value.organizations[0].organizationId, "final-id");
  assert.equal(ctx.readyToExecute.value, false);
  await ctx.runPreview();
  assert.equal(ctx.result.value.phase, "preview");
  ctx.rawText.value = "{}";
  assert.equal(ctx.result.value, null);
  assert.equal(ctx.readyToExecute.value, false);
});
test("改内容再改回来，上一笔执行回包不能占用新输入的结果区", async () => {
  const ctx = await begin();
  const original = ctx.rawText.value;
  const waiting = Promise.withResolvers();
  setExecute(() => waiting.promise);
  const run = ctx.runExecute();
  ctx.rawText.value = "{}";
  ctx.rawText.value = original;
  waiting.resolve({
    code: 0,
    data: {
      summary: { ok: 1 },
      organizations: [],
      positions: [],
      supervisions: []
    }
  });
  await run;
  assert.equal(ctx.result.value, null);
  assert.equal(ctx.readyToExecute.value, false);
});
test("返回失败仍保持预览态，不展示已创建", async () => {
  const ctx = await begin();
  setExecute(async () => {
    throw Error("断开");
  });
  await ctx.runExecute();
  assert.equal(ctx.result.value.phase, "preview");
  assert.equal(ctx.result.value.organizations[0].organizationId, "preview-id");
});
