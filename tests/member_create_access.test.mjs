import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { ref } from "vue";
const source = readFileSync(
  new URL(
    "../src/views/srvf/members-domain/members/utils/create-access.ts",
    import.meta.url
  ),
  "utf8"
);
const js = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;
function mount() {
  const lifecycle = {},
    requests = [];
  const imports = {
    vue: {
      ref,
      ...Object.fromEntries(
        ["onMounted", "onActivated", "onDeactivated", "onBeforeUnmount"].map(
          key => [
            key,
            fn => {
              lifecycle[key] = fn;
            }
          ]
        )
      )
    },
    "@/utils/http": {
      http: {
        request(method, url) {
          const { promise, resolve, reject } = Promise.withResolvers();
          requests.push({ method, url, resolve, reject });
          return promise;
        }
      }
    }
  };
  const out = {};
  new Function("require", "exports", js)(mod => imports[mod], out);
  const access = out.useMemberCreateAccess();
  lifecycle.onMounted();
  lifecycle.onActivated();
  return { ...access, lifecycle, requests };
}
const ok = { code: 0, data: { permissions: ["member.create.record"] } };
test("录队员只认全局新建授权，拒绝其他码和损坏的响应", async () => {
  const { canCreate, refreshCreateAccess, requests } = mount();
  assert.equal(canCreate.value, false);
  for (const [i, resp] of [
    ok,
    { code: 0, data: { permissions: ["member.read.record"] } },
    { code: 0, data: { permissions: "member.create.record" } },
    { ...ok, code: 30100 },
    null
  ].entries()) {
    const read = refreshCreateAccess();
    assert.equal(requests.length, i + 1);
    assert.equal(requests[i].method, "get");
    assert.equal(requests[i].url, "/api/system/v1/rbac/me/permissions");
    if (resp) requests[i].resolve(resp);
    else requests[i].reject(new Error("offline"));
    assert.equal(await read, i === 0);
    assert.equal(canCreate.value, i === 0);
  }
});
test("离开前尚未完成的授权请求不能在返回或卸载后重新开放入口", async () => {
  const { canCreate, refreshCreateAccess, requests, lifecycle } = mount();
  const old = refreshCreateAccess();
  lifecycle.onDeactivated();
  lifecycle.onActivated();
  const now = refreshCreateAccess();
  requests[0].resolve(ok);
  assert.equal(await old, false);
  assert.equal(canCreate.value, false);
  assert.equal(requests.length, 2);
  requests[1].resolve(ok);
  assert.equal(await now, true);
  assert.equal(canCreate.value, true);
  const revoked = refreshCreateAccess();
  lifecycle.onBeforeUnmount();
  requests[2].resolve(ok);
  assert.equal(await revoked, false);
  assert.equal(canCreate.value, false);
});

test("名单读权不替代批量开户或修改权，失联后收起已授权操作", async () => {
  const { globallyAllowed, refreshCreateAccess, requests } = mount();
  const read = refreshCreateAccess();
  requests[0].resolve({code:0, data:{permissions:["member.update.record"]}});
  await read;
  assert.equal(globallyAllowed("member.grant.account"), false);
  assert.equal(globallyAllowed("member.update.record"), true);
  const retry = refreshCreateAccess();
  requests[1].reject(new Error("offline"));
  await retry;
  assert.equal(globallyAllowed("member.update.record"), false);
});
