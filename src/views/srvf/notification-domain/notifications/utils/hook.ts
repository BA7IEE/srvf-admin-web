import { bizErrorMessage } from "@/api/srvf-error";
import { h, ref } from "vue";
import dayjs from "dayjs";
import { ElButton, ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog, closeDialog } from "@/components/ReDialog";
import { useSrvfList } from "@/srvf-kit";
import { getDictTypes, getDictItems } from "@/api/srvf-dict";
import { getOrganizations } from "@/api/srvf-organization";
import { getSmsSettings } from "@/api/srvf-system-settings";
import NotificationForm, { type NotificationFormModel } from "../form.vue";
import {
  getNotifications,
  getWechatTemplates,
  getWecomNotificationSwitches,
  getNotification,
  createNotification,
  updateNotification,
  deleteNotification,
  publishNotification,
  unpublishNotification,
  archiveNotification,
  sendNotificationSms,
  NOTIFICATION_STATUS_LABEL,
  NOTIFICATION_STATUS_TAG,
  VISIBILITY_LABEL,
  CHANNEL_LABEL,
  type NotificationListItem,
  type WechatTemplate,
  type NotificationListQuery
} from "@/api/srvf-notification";

type Option = { label: string; value: string };

export function useNotifications() {
  const canRead = hasPerms("notification.read.record");
  const canCreate = hasPerms("notification.create.record");
  const canUpdate = hasPerms("notification.update.record");
  const canDelete = hasPerms("notification.delete.record");
  const canPublish = hasPerms("notification.publish.record");
  const canSendSms = hasPerms("notification.send.sms");

  const statusFilter = ref<string>("");
  const typeFilter = ref<string>("");
  const {
    dataList,
    loading,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<NotificationListItem, NotificationListQuery>({
    fetch: getNotifications,
    buildParams: () => ({
      ...(statusFilter.value ? { statusCode: statusFilter.value } : {}),
      ...(typeFilter.value ? { notificationTypeCode: typeFilter.value } : {})
    }),
    errorMessage: "加载通知列表失败",
    canRead
  });

  function clearFilters() {
    statusFilter.value = "";
    typeFilter.value = "";
    onFilterChange();
  }

  /** notification_type 字典下拉(过滤 + 表单)+ 可见部门下拉(懒加载;空 → 退化) */
  const typeOptions = ref<Option[]>([]);
  const orgOptions = ref<Option[]>([]);
  const typeStatus = ref<"idle" | "loading" | "ready" | "failed">("idle");
  let orgResolved = false;

  const statusOptions = [
    { value: "", label: "全部状态" },
    ...Object.keys(NOTIFICATION_STATUS_LABEL).map(code => ({
      value: code,
      label: NOTIFICATION_STATUS_LABEL[code]
    }))
  ];

  const columns: TableColumnList = [
    {
      label: "标题",
      align: "left",
      prop: "title",
      minWidth: 200,
      slot: "title"
    },
    {
      label: "类型",
      align: "left",
      prop: "notificationTypeCode",
      minWidth: 110,
      formatter: ({ notificationTypeCode }) =>
        typeOptions.value.find(item => item.value === notificationTypeCode)
          ?.label ??
        (notificationTypeCode || "—")
    },
    { label: "状态", prop: "statusCode", minWidth: 100, slot: "statusCode" },
    {
      label: "可见性",
      align: "left",
      prop: "visibilityCode",
      minWidth: 120,
      formatter: ({ visibilityCode }) =>
        VISIBILITY_LABEL[visibilityCode] ?? visibilityCode
    },
    {
      label: "渠道",
      align: "left",
      prop: "channels",
      minWidth: 130,
      formatter: ({ channels }) =>
        (channels ?? [])
          .map((c: string) => CHANNEL_LABEL[c] ?? c)
          .join(" / ") || "—"
    },
    {
      label: "置顶",
      prop: "pinned",
      minWidth: 70,
      formatter: ({ pinned }) => (pinned ? "是" : "否")
    },
    { label: "已读", align: "right", prop: "readCount", minWidth: 70 },
    {
      label: "更新时间",
      align: "left",
      prop: "updatedAt",
      minWidth: 165,
      formatter: ({ updatedAt }) =>
        updatedAt ? dayjs(updatedAt).format("YYYY-MM-DD HH:mm") : "—"
    },
    {
      label: "操作",
      fixed: "right" as const,
      width: 130,
      align: "right",
      slot: "operation"
    }
  ];

  function statusMeta(code: string) {
    return {
      text: NOTIFICATION_STATUS_LABEL[code] ?? code,
      type: NOTIFICATION_STATUS_TAG[code] ?? ("info" as const)
    };
  }

  async function ensureTypeOptions() {
    if (typeStatus.value === "loading" || typeStatus.value === "ready") return;
    typeStatus.value = "loading";
    try {
      const { code, data } = await getDictTypes({
        status: "ACTIVE",
        pageSize: 100
      });
      if (code !== 0) throw new Error("通知类型读取失败");
      const t = data.items.find(x => x.code === "notification_type");
      if (!t) throw new Error("未找到通知类型字典");
      const res = await getDictItems({
        typeId: t.id,
        status: "ACTIVE",
        pageSize: 100
      });
      if (res.code === 0) {
        typeOptions.value = res.data.items.map(i => ({
          label: i.label,
          value: i.code
        }));
        typeStatus.value = "ready";
      } else {
        typeStatus.value = "failed";
      }
    } catch {
      typeStatus.value = "failed";
    }
  }

  async function ensureOrgOptions() {
    if (orgResolved) return;
    orgResolved = true;
    try {
      const { code, data } = await getOrganizations({
        status: "ACTIVE",
        pageSize: 100
      });
      if (code === 0) {
        orgOptions.value = data.items.map(o => ({
          label: o.name,
          value: o.id
        }));
      }
    } catch {
      // 无 org 读权限 / 不可达 → 保持空
    }
  }

  /** 新建 / 编辑(编辑先取详情拿 body + 可见部门;archived 冻结由后端拒绝 → 弹 message) */
  async function openDialog(
    title: "新建" | "编辑",
    row?: NotificationListItem
  ) {
    if (typeStatus.value === "idle") void ensureTypeOptions();
    void ensureOrgOptions();
    const templates = ref<WechatTemplate[]>();
    const wecomStatus = ref("开关状态未知");
    const smsStatus = ref("通道状态未知");
    if (canRead) {
      void getWechatTemplates()
        .then(({ code, data }) => {
          if (code === 0 && Array.isArray(data)) templates.value = data;
        })
        .catch(() => {});
    }
    if (hasPerms("wecom-setting.read.singleton")) {
      void getWecomNotificationSwitches()
        .then(({ code, data }) => {
          if (code !== 0) return;
          if (
            data === null ||
            data.enabled === false ||
            data.messageEnabled === false
          ) {
            wecomStatus.value = "消息通道未启用";
          } else if (data.enabled === true && data.messageEnabled === true) {
            wecomStatus.value = "消息开关已开启，实际投递仍需满足通道条件";
          }
        })
        .catch(() => {});
    }
    if (hasPerms("sms-setting.read.singleton")) {
      void getSmsSettings()
        .then(({ code, data }) => {
          if (code !== 0) return;
          if (
            data === null ||
            data.enabled === false ||
            data.templateIdNotification === null
          ) {
            smsStatus.value = "通知短信未启用或未配置模板";
          } else if (data.enabled === true && data.templateIdNotification) {
            smsStatus.value = "已启用并配置通知模板，实际发送以系统校验为准";
          }
        })
        .catch(() => {});
    }
    const formRef = ref<InstanceType<typeof NotificationForm>>();
    const saving = ref(false);
    const isEdit = title === "编辑";
    let initial: NotificationFormModel = {
      title: "",
      body: "",
      notificationTypeCode: "",
      visibilityCode: "member",
      visibleOrganizationIds: [],
      channels: ["in-app"],
      pinned: false
    };
    let published = false;
    if (isEdit && row) {
      try {
        const { code, data } = await getNotification(row.id);
        if (code !== 0) {
          message("加载通知详情失败", { type: "error" });
          return;
        }
        published = data.statusCode === "published";
        initial = {
          title: data.title,
          body: data.body,
          notificationTypeCode: data.notificationTypeCode,
          visibilityCode:
            data.visibilityCode as NotificationFormModel["visibilityCode"],
          visibleOrganizationIds: data.visibleOrganizationIds ?? [],
          channels: (data.channels as NotificationFormModel["channels"]) ?? [
            "in-app"
          ],
          pinned: data.pinned
        };
      } catch (error: any) {
        message(bizErrorMessage(error, "加载通知详情失败"), {
          type: "error"
        });
        return;
      }
    }
    async function save(done: () => void) {
      const form = formRef.value?.getRef();
      if (!form || saving.value) return;
      saving.value = true;
      try {
        const valid = await form.validate().catch(() => false);
        if (!valid) return;
        const payload = {
          title: initial.title,
          body: initial.body,
          notificationTypeCode: initial.notificationTypeCode,
          visibilityCode: initial.visibilityCode,
          visibleOrganizationIds:
            initial.visibilityCode === "department"
              ? initial.visibleOrganizationIds
              : [],
          channels: initial.channels.includes("in-app")
            ? initial.channels
            : ["in-app" as const, ...initial.channels],
          pinned: initial.pinned
        };
        const result =
          isEdit && row
            ? await updateNotification(row.id, payload)
            : await createNotification(payload);
        if (result.code !== 0) {
          message("保存失败", { type: "error" });
          return;
        }
        message(
          result.data.statusCode === "draft"
            ? "草稿已保存，未发送提醒"
            : "修改已保存",
          { type: "success" }
        );
        done();
        onSearch();
      } catch (error: any) {
        message(bizErrorMessage(error, "保存失败"), { type: "error" });
      } finally {
        saving.value = false;
      }
    }

    const FormContent = {
      render: () =>
        h(NotificationForm, {
          ref: formRef,
          formInline: initial,
          typeOptions: typeOptions.value,
          typeStatus: typeStatus.value,
          orgOptions: orgOptions.value,
          templates: templates.value,
          wecomStatus: wecomStatus.value,
          smsStatus: smsStatus.value,
          published,
          onRetryTypes: ensureTypeOptions
        })
    };
    addDialog({
      title: title + "通知",
      width: "800px",
      top: "5vh",
      bodyClass: "srvf-notification-form-body",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      beforeClose: done => {
        if (!saving.value) done();
      },
      contentRenderer: () => FormContent,
      footerRenderer: ({ options, index }) => ({
        render: () =>
          h("div", [
            h(
              ElButton,
              {
                disabled: saving.value,
                onClick: () =>
                  closeDialog(options, index, { command: "cancel" })
              },
              () => "取消"
            ),
            h(
              ElButton,
              {
                type: "primary",
                loading: saving.value,
                onClick: () =>
                  void save(() =>
                    closeDialog(options, index, { command: "sure" })
                  )
              },
              () => (published ? "保存修改" : "保存草稿")
            )
          ])
      })
    });
  }

  /** 状态机动作(发布/撤回/归档)统一确认 + 调用 + 刷新 */
  function runStateAction(
    row: NotificationListItem,
    action: "publish" | "unpublish" | "archive"
  ) {
    const channels = row.channels ?? [];
    const audience = VISIBILITY_LABEL[row.visibilityCode] ?? "可见范围未知";
    const publishTip = [
      "发布后，通知在站内对目标受众可见（" + audience + "）。",
      ...(channels.includes("wechat")
        ? ["微信小程序：模板启用时才尝试提醒可见且有订阅额度的队员。"]
        : []),
      ...(channels.includes("wecom")
        ? ["企业微信：开关状态未知；启用时才尝试提醒可见且已绑定的队员。"]
        : []),
      channels.includes("sms")
        ? "短信不随发布发送；发布后可手动发起，需确认条数及费用。"
        : "短信不随发布发送。",
      "发布成功不代表提醒已送达。"
    ].join(" ");
    const meta = {
      publish: {
        label: "发布",
        fn: publishNotification,
        tip: publishTip
      },
      unpublish: {
        label: "撤回",
        fn: unpublishNotification,
        tip: "已发布通知将撤回为草稿。"
      },
      archive: {
        label: "归档",
        fn: archiveNotification,
        tip: "归档后为终态，不可逆。"
      }
    }[action];
    ElMessageBox.confirm(
      `确定${meta.label}「${row.title}」吗？${meta.tip}`,
      `${meta.label}通知`,
      {
        confirmButtonText: `确定${meta.label}`,
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await meta.fn(row.id);
          message(`${meta.label}成功`, { type: "success" });
          onSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, `${meta.label}失败`), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /**
   * 短信兜底:先 confirmed:false 预览 recipientCount(零发送)→ 二次确认计费 → confirmed:true 真发。
   * 仅对「已发布 + 渠道含 sms」可用(按钮处已门控);受众为 0 时直接提示不进确认。
   */
  async function openSendSms(row: NotificationListItem) {
    let recipientCount = 0;
    try {
      const { code, data } = await sendNotificationSms(row.id, false);
      if (code !== 0) return;
      recipientCount = data.recipientCount;
    } catch (error: any) {
      message(bizErrorMessage(error, "短信预览失败"), {
        type: "error"
      });
      return;
    }
    if (recipientCount <= 0) {
      message("无可发送收件人（可见且有手机的队员为 0）", { type: "warning" });
      return;
    }
    ElMessageBox.confirm(
      `预览：${recipientCount} 位可见且有手机号的队员，预计 ${recipientCount} 条计费。预览未发送；确认后才发起短信发送，不代表全部送达。确认发送？`,
      "发送短信 · 计费确认",
      {
        confirmButtonText: `确认发送 ${recipientCount} 条`,
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          const { code, data } = await sendNotificationSms(row.id, true);
          if (code === 0) {
            message(
              `短信已发送:成功 ${data.sent} / 失败 ${data.failed} / 跳过 ${data.skipped}`,
              { type: "success" }
            );
            onSearch();
          }
        } catch (error: any) {
          message(bizErrorMessage(error, "短信发送失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  function handleDelete(row: NotificationListItem) {
    ElMessageBox.confirm(`确定删除通知「${row.title}」吗？`, "删除通知", {
      confirmButtonText: "确定删除",
      cancelButtonText: "取消",
      type: "warning"
    })
      .then(async () => {
        try {
          await deleteNotification(row.id);
          message("删除成功", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, "删除失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  return {
    canRead,
    canCreate,
    canUpdate,
    canDelete,
    canPublish,
    canSendSms,
    loading,
    statusFilter,
    statusOptions,
    typeFilter,
    typeOptions,
    columns,
    dataList,
    pagination,
    statusMeta,
    ensureTypeOptions,
    onSearch,
    onFilterChange,
    clearFilters,
    openDialog,
    runStateAction,
    openSendSms,
    handleDelete,
    handleSizeChange,
    handleCurrentChange
  };
}
