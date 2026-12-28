# 04 · Auth & Permission · 登录 / Token / 权限体系

> 本页为上游框架参考；SRVF 业务按钮与资源授权见[当前接入说明](../srvf-integration.md)。

## 本文适用任务

- 接入 NestJS 真账号登录
- 排查 token 注入 / 刷新 / 多标签登录态问题
- 添加业务按钮的"显隐"控制（`Auth` / `Perms` / `v-auth` / `v-perms`）
- 决定页面访问权限（`meta.roles`）应该用什么角色名
- 评估"前端权限"与"后端 RBAC"的边界

## 必须先读

- 根 `AGENTS.md` §2、§4（不从前端 permissions/auths 反推后端 RBAC）
- `02-ai-rules.md` §13.3 硬规则 9~11
- `src/utils/http/index.ts` 和 `docs/srvf-integration.md`（本仓会话与接口接入）

## 禁止事项

- ⛔ 禁止把 `roles: ["admin","common"]` / `permissions: ["*:*:*"]` / `auths: ["permission:btn:add"]` 当成 SRVF 正式角色 / 权限 code（裁决 3）
- ⛔ 禁止以 mock 中的命名风格反推后端 `Permission / Role` 表
- ⛔ 禁止把"前端权限隐藏"当成最终安全闸 —— 后端必须做真校验
- ⛔ 禁止改 `src/utils/auth.ts` 主流程（除 token 字段适配，且必须单独 PR）
- ⛔ 禁止改 `src/store/modules/user.ts / permission.ts` 既有结构
- ⛔ 接 NestJS 后保留 `admin / common` 演示角色名跑到上线

## 相关关键文件路径

- `src/views/login/index.vue`
- `src/api/user.ts`
- `src/utils/auth.ts`
- `src/store/modules/user.ts`
- `src/store/modules/permission.ts`
- `src/router/index.ts`（守卫中的角色判断）
- `src/router/utils.ts:filterNoPermissionTree`
- `src/components/ReAuth/src/auth.tsx`、`src/components/RePerms/src/perms.tsx`
- `src/directives/auth/index.ts`、`src/directives/perms/index.ts`
- `mock/login.ts`、`mock/asyncRoutes.ts`

---

## 6. 登录、Token 与权限体系

### 6.1 登录

- 页面：`src/views/login/index.vue`（已含主题切换、暗黑、租户输入框开关 `VITE_ENABLE_TENANT`）。
- 入口在 `src/views/login/utils/entry.ts`，先清理企业微信回调参数，再加载原 `main.ts`。这样打包后 Vue Router 也不会把授权片段写进历史。
- `src/api/user.ts:exchangeLogin` 通过密码、短信或企业微信登录。短信按用户操作发码，企业微信未绑定时不建会话。HTTP 拦截器对这些登录前接口不附加旧凭据，也不自动刷新或重试。
- `src/store/modules/user.ts:login` 收到有效会话后并行请求 `GET /api/admin/v1/me` 与 `GET /api/system/v1/authz/me/effective-permissions`，两项均通过才持久化身份和权限。失败时清理本次未完成的会话，保留其他页签的新登录。
- 登录成功后用 `@/router/utils` 的 `initRouter()` 初始化路由，再恢复已经校验的业务路径，缺少目标时回到首页。

### 6.2 Token 存储

来源：`src/utils/auth.ts`。

- `accessToken / expires / refreshToken` 三个字段，序列化后存 **Cookie** `authorized-token`（key = `TokenKey`），过期时间用 `(expires - now) / 86400000` 天数。
- `multiple-tabs`：会话 cookie，用于"多标签共享登录态"；浏览器全关后 cookie 销毁，重新登录。
- `user-info`（key = `userKey`）：localStorage，存 `avatar / username / nickname / roles / permissions / refreshToken / expires`。
- 路由守卫（`src/router/index.ts:150-`）通过 `Cookies.get(multipleTabsKey)` + `storageLocal().getItem(userKey)` 双条件判断是否已登录。

### 6.3 Token 注入

`src/utils/http/index.ts`：

- 请求拦截器先看 `beforeRequestCallback`（请求级）→ `PureHttp.initConfig.beforeRequestCallback`（全局级）→ 否则进入 token 流程。
- 以 `src/utils/http/index.ts` 的请求与响应拦截器为准。登录、刷新、退出使用 `/api/auth/v1/` 下对应端点，与前端路由白名单分别处理。
- 过期预检与 `40100` 重试共用当前会话的刷新流程。重放前校验会话是否仍有效，避免把旧请求带入新会话。

### 6.4 用户信息

- Pinia 存储：`src/store/modules/user.ts:useUserStore`，state 中 `avatar/username/nickname/roles/permissions/isRemembered/loginDay`。
- 主组件可通过 `useUserStoreHook()` 直接拿；layout 顶栏头像也来源于此。

### 6.5 页面权限

SRVF 使用静态路由。新增路由按[目录规则](../../src/router/modules/AGENTS.md)用真实 `meta.auths`，保留已有 `SrvfUsers` 例外。菜单过滤、页面判权、无权提示和后端实时校验缺一不可。

### 6.6 按钮权限

两种机制并存（**前端只做"显隐"，后端做真校验**）：

| 机制                          | 数据源                         | 用法                                                                             |
| ----------------------------- | ------------------------------ | -------------------------------------------------------------------------------- |
| `Auth` 组件 / `v-auth` 指令   | 当前路由 `meta.auths`          | `<Auth value="permission:btn:add">`；`v-auth="['xxx']"`                          |
| `Perms` 组件 / `v-perms` 指令 | 有效权限接口的 `permissions[]` | `<Perms value="...">`；`v-perms="['xxx']"`；`permissions === ['*:*:*']` 表示全开 |

### 6.6.1 底座示例的适用范围

以下仅解释底座示例，不作为 SRVF 路由模板。业务会话里的角色来自 `me.role`，按钮权限来自有效权限接口。前端持有的是查询时的结果，不能替代服务端判权。

```
要控制什么？
├── 整个页面是否可访问 → 路由 meta.roles（页面级）
│     · 数据源：登录返回 user.roles[]
│     · 实现：路由守卫 + filterNoPermissionTree
│     · 适用：菜单/页面进入控制
│
├── 页面内某按钮显隐，且与"该按钮所在的菜单"绑定（meta-based）
│     · 数据源：路由 meta.auths[]（由菜单管理 / mock 配置）
│     · 实现:<Auth value="..."> 或 v-auth
│     · 适用：菜单结构稳定、按钮固定挂在某页面下
│
└── 页面内某按钮显隐，且与"当前登录用户实时权限"绑定（api-based）
      · 数据源：登录返回 user.permissions[]（pinia store）
      · 实现：<Perms value="..."> 或 v-perms
      · 适用：权限高度动态、跨页面通用 code
```

SRVF 业务按钮与路由按根 `AGENTS.md` 及 `src/router/modules/AGENTS.md` 核对，动态菜单保持关闭。

### 6.6.2 ⛔ 演示角色名不得作为正式角色（裁决 3）

以下为首次接入时的约束。业务代码继续禁用演示码；不要据此启用动态菜单或重做历史迁移。

- mock 中的 `roles: ["admin"]` / `["common"]`、`permissions: ["*:*:*"]` / `["permission:btn:add"]` 等**仅为演示**。
- 正式角色名必须由 NestJS 后端独立设计后给出（如 `srvf_superadmin / srvf_captain / srvf_member`，具体以后端为准）。
- 接入 NestJS 登录的同时，必须**全量替换**：
  - `mock/asyncRoutes.ts` 中所有 `roles: ["admin", "common"]` → 替换为后端真实角色名（或在生产前删除整个 mock 链路）；
  - `mock/login.ts` 返回的 `roles` 字段（如保留 mock 演示）；
  - `src/router/modules/srvf-*.ts` 等业务静态路由的 `meta.roles`。
- **绝不允许**保留 `admin / common` 一直跑到上线。

### 6.7 前端权限 vs 后端权限的边界（⛔ P0 红线，裁决 3）

- **前端**：仅决定**看不看得见 / 点不点得到**，目的是体验。
- **后端**：**最终安全闸**——任何写操作必须在 NestJS controller / service 层校验 `JwtAuthGuard / RolesGuard / PermissionsGuard / BizCode`。
- 前端 `roles / auths / permissions` 三个字段只是 **UI 显隐 key**，它们：
  - **不等于**后端 BizCode；
  - **不等于**后端 Permission 表；
  - **不是** RBAC 设计依据。
- 后端权限模型（角色 / 权限 / 范围 / 业务码）由 NestJS 独立设计。前端按登录返回结构**适配**，**不反向定义**。
- **绝不能**因为前端模板里写了 `permissions = ["permission:btn:add"]`，就反过来让后端建一个 `permissions` 字符串列。
