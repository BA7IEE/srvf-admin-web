import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

// 像两个页签那样共享一个会话槽。执行真实 store action，不依赖浏览器或外部服务。
const source = readFileSync(
  new URL("../src/store/modules/user.ts", import.meta.url),
  "utf8"
);
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022
  }
}).outputText;
const peer = { refreshToken: "peer", username: "B" };
const tokens = {
  accessToken: "new",
  refreshToken: "new-family",
  expiresIn: "15m",
  refreshExpiresAt: "2099-01-01T00:00:00.000Z"
};
const valid = async () => ({ code: 0, data: tokens });
const context = [
  {
    code: 0,
    data: { userId: "synthetic", username: "A", role: "USER", status: "ACTIVE" }
  },
  { code: 0, data: { permissions: [] } }
];

function setup(previous) {
  const cell = {
    current: previous,
    writes: [],
    revoked: [],
    epoch: { value: 0 }
  };
  const modules = {
    pinia: { defineStore: (_name, options) => options.actions },
    "../utils": {},
    "@/api/user": {
      getLoginContext: access => cell.identify(access),
      logoutApi: async ({ refreshToken }) => {
        cell.revoked.push(refreshToken);
      }
    },
    "./multiTags": {},
    "@/utils/auth": {
      getToken: () => cell.current,
      recentSessionEpoch: cell.epoch,
      suspendRecentSession: () => cell.epoch.value++,
      parseDurationMs: () => 900000,
      removeToken: () => {
        cell.writes.push("clear");
        cell.current = null;
      },
      setToken: data => {
        cell.writes.push("publish");
        cell.current = data;
      }
    }
  };
  const out = {};
  new Function("exports", "require", compiled)(out, name => modules[name]);
  cell.login = out.useUserStore.login.bind({});
  return cell;
}

test("新登录出错时不持久化半成品，也不清除其他页签的有效会话", async () => {
  const x = setup(peer);
  await assert.rejects(
    x.login(async () => {
      throw new Error("invalid input");
    })
  );
  assert.equal(x.current, peer);
  assert.deepEqual(x.writes, []);
  assert.deepEqual(x.revoked, []);
  x.identify = async () => {
    throw new Error("permission request failed");
  };
  await assert.rejects(x.login(valid));
  assert.equal(x.current, peer);
  assert.deepEqual(x.writes, []);
  assert.deepEqual(x.revoked, ["new-family"]);
});

test("权限回读中另一页签先登录时，过期响应不接管浏览器", async () => {
  const x = setup();
  x.identify = async access => {
    assert.equal(access, tokens.accessToken);
    assert.equal(x.current, undefined);
    x.current = peer;
    return context;
  };
  await assert.rejects(x.login(valid));
  assert.equal(x.current, peer);
  assert.deepEqual(x.writes, []);
  assert.deepEqual(x.revoked, ["new-family"]);
});

test("撤销或切换会话后的迟到身份结果被丢弃", async () => {
  const x = setup();
  x.identify = async () => {
    x.epoch.value++;
    return context;
  };
  await assert.rejects(x.login(valid));
  assert.deepEqual(x.writes, []);
  assert.deepEqual(x.revoked, ["new-family"]);
});

test("停用身份、权限接口拒绝和缺少权限数据都不能进入后台", async () => {
  for (const value of [
    [{ code: 0, data: { ...context[0].data, status: "DISABLED" } }, context[1]],
    [context[0], { code: 40300, data: { permissions: [] } }],
    [context[0], { code: 0, data: {} }]
  ]) {
    const x = setup();
    x.identify = async () => value;
    await assert.rejects(x.login(valid));
    assert.deepEqual(x.writes, []);
    assert.deepEqual(x.revoked, ["new-family"]);
  }
});

test("身份与有效权限都回读后才保存一次，普通队员没有新增权限", async () => {
  const x = setup();
  x.identify = async access => {
    assert.equal(access, tokens.accessToken);
    assert.deepEqual(x.writes, []);
    return context;
  };
  await x.login(valid);
  assert.deepEqual(x.writes, ["publish"]);
  assert.equal(x.current.refreshToken, tokens.refreshToken);
  assert.equal(x.current.username, "A");
  assert.deepEqual(x.current.roles, ["USER"]);
  assert.deepEqual(x.current.permissions, []);
  assert.deepEqual(x.revoked, []);
});
