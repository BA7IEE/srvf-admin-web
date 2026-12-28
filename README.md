# srvf-admin-web

深圳公益救援队业务后台，基于 Pure Admin，接入 `srvf-nest-api`。登录支持密码、短信和企业微信，见[接入说明](docs/srvf-integration.md)。[首发验收](https://github.com/BA7IEE/srvf-nest-api/blob/main/docs/stage1/PROGRESS.md)仅供追溯，当前版本和回执从下方规则入口查找。

## 规则入口

协作规则和分层快测梯子见 [AGENTS.md](AGENTS.md)。[Claude Code 入口](CLAUDE.md)导入同一份规则。按需查阅[业务页](src/views/srvf/AGENTS.md)和[路由](src/router/modules/AGENTS.md)的目录规则。

## 权威源(冲突时从高到低)

1. 同版后端契约、生成客户端和服务端实际逻辑。开发代理使用的接口文档须与候选版本一致。
2. 后端 handoff `../srvf-nest-api/docs/handoff/admin-web.md`——任务→端点图 / 轴模型 / gap-ledger
3. 本仓的 `AGENTS.md` 优先于专题文档。[docs/archive/](docs/archive/) 仅供查证历史。

## 仓外参考资产

统一登记于 [`docs/external-refs.md`](./docs/external-refs.md)(占位符 `<coding-root>` / `<refs-root>` 的唯一定义处;`harness-doctor` [4] 段做存在性巡检)。

## 常用命令

```bash
pnpm install --frozen-lockfile        # 按锁文件安装依赖
pnpm dev                              # 主 checkout :8848;worktree 自起自动落 :8849
pnpm contract:check                   # 改代码时先核对契约
node --experimental-strip-types --test tests/*.mjs
pnpm typecheck                        # 完整检查由 GitHub CI 执行
node .claude/hooks/readtax.mjs        # 核对规则文件字符预算
node .claude/hooks/harness-doctor.mjs # 漂移巡检([1]矩阵 [2]契约冻结 [3]拍平反模式 [4]外部参考)
node .claude/hooks/harness.test.mjs   # 动 .claude/hooks/** 后必跑
```

需要在本地复现 CI 时可单独运行 `pnpm lint` 或 `pnpm build`。`pnpm lint` 会自动改写文件，运行后检查差异。

## 核心铁律速览(全文见 AGENTS.md §1~§3)

- 红线 1~4:禁前端发明 / 反推后端字段、schema、RBAC 码、状态机;缺接口 → 后端 gap-ledger 登记后 STOP。
- 禁启用 `asyncRoutes`、禁补 `getMenuList`;菜单 = 前端静态路由 + `permissions[]` 过滤;mock 非契约。
- 依赖变更 human-only;`.env*` 与工程配置属机器闸红区;鉴权改动均须申报（AGENTS.md §2）。`src/utils/http/**`、`src/utils/auth.ts`、`src/views/login/**` 还须事先逐次获得维护者授权。申报不能代替批准。
- 业务改动不回流 starter;上游同步只走 starter → 本仓 cherry-pick(`docs/pure-admin/11-upstream-sync.md`)。

## 派生与授权

- starter:`BA7IEE/u-admin-web-starter`(GitHub Private),base commit `fd24cd4`;派生史冻结于 `docs/archive/srvf-frontend-derivation.md`。
- 上游母版 [pure-admin-thin-max-ts](https://github.com/xiaoxian521/pure-admin-thin-max-ts):**付费授权**,仅购买者可用,不可售卖或公开源代码(购买者所在公司及其离职员工同样受限)。本业务仓的公开状态不改变上游素材授权。
