# 后台业务接入核对

> 按[协作入口](../AGENTS.md)核对本次后台、API、队员端回调及工作器版本。隔离联测使用独立数据库，登录和业务请求经同源 HTTPS 进入同一套服务。旧验收站已退役，原机的限时分流已撤。部署和切换另需批准。

- **后台登录。** [登录页](../src/views/login/index.vue)保留密码登录，用户点击后才能请求短信验证码。企业微信内走网页授权，其他浏览器走扫码。回调先在可信队员端域名清理查询参数，再把一次性参数交回固定的后台原页签。后台在路由初始化前清理片段，只消费一次。已绑定账号沿用现有身份、有效权限、登录后回跳及退出机制。未绑定请在队员端办理，后台登录不开户、不绑定、不增加权限。
- **会话核验。** [登录 API](../src/api/user.ts)在 `/api/auth/v1/` 下分别使用 `login`、`login-sms`、`login-wecom`。短信先由本人请求 `login-sms/send-code`，企微先经 `login-wecom/authorize` 授权。[用户状态](../src/store/modules/user.ts)并行请求 `GET /api/admin/v1/me` 和 `GET /api/system/v1/authz/me/effective-permissions`，两项通过后才初始化业务入口。登录不证明通知送达。
- **活动考勤。** 当前后台从[活动作战室](../src/views/srvf/activities-domain/activities/cockpit.vue)和[打卡读取接口](../src/api/srvf-activity-checkin.ts)核对场次与打卡记录。早期蓝图中的旧考勤单提交、审核和重开流程已退役；只读打卡证据仍使用现行接口。
- **权限。** 静态菜单和按钮展示依赖当前账号权限。[hasPerms](../src/utils/auth.ts)控制按钮展示；操作可用性和拒绝原因见[授权接口](../src/api/srvf-authz.ts)。提交操作时由服务端核对资源范围、职责与状态。Pure Admin 模板里的角色和通配符仅为框架示例。
- **企微。** 通知发布时的渠道选择见[通知表单](../src/views/srvf/notification-domain/notifications/form.vue)。站内可读与企微实际投递应分别核对。真实消息通道还需要启用消息开关及具备有效收件人。
