# SRVF 业务页

[根规则](../../../AGENTS.md)规定授权、接口契约和检查范围。

## 先判断用户要办什么

列表、详情、工作台和其他布局都可以选。决定先呈现什么、哪些动作应直接可用、完成后回到哪里。沿用当前上下文，避免重复找人、找活动或重选筛选条件。修局部问题时控制改动范围。列表优先让人能比较和筛选，行内突出当前能办的事，低频操作可收起。批量与单条操作说清对象和范围。

## 写操作如何验收

用同一个入口查有权和无权的表现，核对发出的请求与最终记录。对支持重试的操作，模拟连点、断网后重试和切换对象。只有单据、阶段、决定等契约规定的字段都匹配才显示成功。结果不明时区分只读刷新与重发，不能把上一条回执套给当前单据。可参考[结算重试](../../../tests/settlement_retry.test.mjs)和[活动发布](../../../tests/activity_lifecycle_publish.test.mjs)，按各自接口约定验证。

## 按需复用

- **批量查询或维护**。参考[证书工作台](members-domain/certificates-workbench/index.vue)和[列表逻辑](members-domain/certificates-workbench/utils/hook.ts)。`SrvfListPage` 已组合 `PureTableBar` 和 `pure-table`，分页加载优先用 `useSrvfList`。局部预览可只用其中合适的部分。
- **围绕一个对象办事**。参考[活动详情](activities-domain/activities/cockpit.vue)的 `SrvfDetailShell` 和带边框的 `el-descriptions`。已有活动或队员上下文时，沿路由参数进入对应子资源，避免另设顶级菜单要求重选父对象。结算按场次处理。复用已有业务逻辑，调整共享逻辑时回归原入口。
- **跨对象处理待办**。参考[审批工作台](workbench/index.vue)及[待办数据](workbench/utils/todos.ts)。共用可见队列、计数与原审批动作，保留指定队列、详情链接和返回位置。数量未知与零分开呈现。需要按阶段查看人数并进入名单时可参考[招新概览](recruitment-domain/overview/index.vue)。
- **弹窗、抽屉与确认**。表单优先用 `addDialog`、`addDrawer`，内容组件只管业务，参考[权限管理](system/rbac/utils/hook.ts)。与页内状态强关联的抽屉可内嵌。简单确认或输入原因可沿用 [`ElMessageBox`](workbench/utils/hook.ts)。
- **其他能力**。按任务检索[完整版索引](../../../docs/pure-admin/14-full-version-reference-index.md)和本仓同类用法。先用现成 API、插槽和组合函数。确有缺口时局部补齐，避免重复实现通用组件、复制审批逻辑或为了单页新增公共框架。

## 保持一致

- 对齐本仓已有样式。主操作与链接跟随主题红，盾蓝用于辅助图形。页面标题、区块标题、正文、说明沿用 18、16、14、12px 层级。标题使用相应语义和样式，状态用 `SrvfStatusTag`，无权限与普通空结果区分，可用 `SrvfPermEmpty`、`el-empty`。
- 常规列表用 `SrvfFilterBar` 或紧凑表单。桌面优先单行，左置标签，查询与重置紧跟字段，低频条件可收起。表格正文默认左对齐，窄屏保证主要操作可达。

## 功能边界

- 接口放在 `src/api/srvf-*.ts`，字段、枚举、状态、权限码以目标版本契约为准。缺口标明并暂停依赖部分。上游仅参考交互，不复制演示 API、mock 或角色。新增业务 store 用 `srvf*` 前缀，业务代码禁用 `any`，通过类型检查。
- 沿用[静态路由约定](../../router/modules/AGENTS.md)。隐藏详情保持 `showLink: false` 和正确的 `activePath`。按真实权限独立控制页面、请求和操作。`hasPerms` 查用户权限，`v-auth` 查当前路由声明，不能互相替代。保留服务端校验和敏感字段保护。
