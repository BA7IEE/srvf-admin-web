# 后台业务接入核对

- **活动考勤。** 当前后台从[活动作战室](../src/views/srvf/activities-domain/activities/cockpit.vue)和[打卡读取接口](../src/api/srvf-activity-checkin.ts)核对场次与打卡记录。早期蓝图中的旧考勤单提交、审核和重开流程已退役；只读打卡证据仍使用现行接口。
- **权限。** 静态菜单和按钮展示依赖当前账号权限。[hasPerms](../src/utils/auth.ts)控制按钮展示；操作可用性和拒绝原因见[授权接口](../src/api/srvf-authz.ts)。提交操作时由服务端核对资源范围、职责与状态。Pure Admin 模板里的角色和通配符仅为框架示例。
- **企微。** 通知发布时的渠道选择见[通知表单](../src/views/srvf/notification-domain/notifications/form.vue)。站内可读与企微实际投递应分别核对。身份登录、成员绑定和手机回跳属于 API 与队员端链路；真实消息通道还需要启用消息开关及具备有效收件人。
