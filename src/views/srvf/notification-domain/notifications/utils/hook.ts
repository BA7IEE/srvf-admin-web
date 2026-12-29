import { getMyGlobalPermissions } from "@/api/srvf-authz";
import { bizErrorMessage } from "@/api/srvf-error";
import { h, ref } from "vue";
import dayjs from "dayjs";
import { ElButton, ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import {
  hasPerms,
  isCurrentSessionEpoch,
  recentSessionEpoch
} from "@/utils/auth";
import { addDialog, closeDialog } from "@/components/ReDialog";
import { useSrvfList } from "@/srvf-kit";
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
  type WechatTemplateListItem,
  type NotificationListQuery
} from "@/api/srvf-notification";

type Option = { label: string; value: string };
type SmsErrorResponse = {
  status?: number;
  data?: { code?: number; message?: string };
};
const previousSmsBusy =
  "上次发布的短信仍在处理中，本次未提交，请稍后重新预览并确认";

export function useNotifications(
  allowed: (code: string) => boolean = hasPerms
) {
  const canRead = allowed("notification.read.record");
  const canCreate = allowed("notification.create.record");
  const canUpdate = allowed("notification.update.record");
  const canDelete = allowed("notification.delete.record");
  const canPublish = allowed("notification.publish.record");

  const statusFilter = ref<string>("");
  const typeFilter = ref<string>("");
  const {
    dataList,
    loading,
    loadFailed,
    retryFailedLoad,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<NotificationListItem, NotificationListQuery>({
    clearRowsOnLoad: true,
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
  const templates = ref<WechatTemplateListItem[]>();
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
        VISIBILITY_LABEL[visibilityCode] ?? "待核对"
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
      text: NOTIFICATION_STATUS_LABEL[code] ?? "状态待核对",
      type: NOTIFICATION_STATUS_TAG[code] ?? ("info" as const)
    };
  }

  async function ensureTypeOptions() {
    if (!canRead || typeStatus.value === "loading") return;
    typeStatus.value = "loading";
    templates.value = undefined;
    try {
      const { code, data } = await getWechatTemplates();
      if (code !== 0 || !Array.isArray(data))
        throw new Error("通知类型读取失败");
      templates.value = data;
      typeOptions.value = data.flatMap(row => {
        const label = row.notificationTypeLabel?.trim();
        return label ? [{ label, value: row.notificationTypeCode }] : [];
      });
      typeStatus.value = "ready";
    } catch {
      typeOptions.value = [];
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
    void ensureTypeOptions();
    void ensureOrgOptions();
    const wecomStatus = ref("开关状态未知");
    const smsStatus = ref("通道状态未知");
    if (allowed("wecom-setting.read.singleton")) {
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
    if (allowed("sms-setting.read.singleton")) {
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
            ? canPublish
              ? "草稿已保存，未发送提醒。下一步请在列表点击「发布」"
              : "草稿已保存，未发送提醒。请交给有发布权限的队员发布"
            : "修改已保存",
          { type: "success" }
        );
        done();
        if (
          result.data.statusCode === "draft" &&
          (!isEdit || published || typeFilter.value)
        ) {
          statusFilter.value = "draft";
          typeFilter.value = "";
          onFilterChange();
        } else onSearch();
      } catch (error: any) {
        message(bizErrorMessage(error, "保存失败"), { type: "error" });
      } finally {
        saving.value = false;
      }
    }

    const FormContent = {
      inheritAttrs: false,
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
      width: "min(1040px, calc(100vw - 32px))",
      top: "5vh",
      class: "srvf-form-dialog",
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
        tip: "归档后不能恢复，请确认这条通知已处理完。"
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

  const smsBusy = ref(false);

  function canSendRowSms(row: NotificationListItem) {
    return (
      allowed("notification.send.sms") &&
      row.statusCode === "published" &&
      row.channels?.includes("sms")
    );
  }

  function smsProblem(
    confirming: boolean,
    response?: SmsErrorResponse,
    logHint = ""
  ) {
    const status = response?.status;
    const code = response?.data?.code;
    // 24030 使用 HTTP 503，但指明通道未就绪。普通超时或网关错误不能据此推断提交失败。
    if (code === 24030) {
      message("短信服务未配置或未启用，请联系管理员核对", { type: "error" });
      return;
    }
    if (code === 31013 && response?.data?.message === previousSmsBusy) {
      message(previousSmsBusy, { type: "error", duration: 6000 });
      return;
    }
    const rejected =
      (status && status >= 400 && status < 500 && status !== 408) ||
      (status === 200 && typeof code === "number" && code > 0 && code < 50000);
    if (confirming && !rejected) {
      message(
        "短信提交结果暂时无法确认，请勿重复提交" +
          (logHint || "。请联系管理员核对"),
        { type: "warning", duration: 0, showClose: true, grouping: true }
      );
      return;
    }
    message(
      bizErrorMessage(
        { response },
        confirming ? "短信提交失败" : "短信预览失败"
      ),
      { type: "error" }
    );
  }

  // 整段只允许一次操作。确认请求没有可供客户端安全重放的操作键。
  async function openSendSms(row: NotificationListItem) {
    if (smsBusy.value || !canSendRowSms(row)) return;
    const epoch = recentSessionEpoch.value;
    smsBusy.value = true;
    let confirming = false;
    let logHint = "";
    try {
      const preview = await sendNotificationSms(row.id, false);
      if (!isCurrentSessionEpoch(epoch)) return;
      if (preview?.code !== 0 || preview.data?.confirmed !== false)
        return smsProblem(false, { status: 200, data: preview });
      const { recipientCount } = preview.data;
      if (!Number.isSafeInteger(recipientCount) || recipientCount < 0) {
        message("短信预览人数有误，请重新预览", { type: "error" });
        return;
      }
      if (recipientCount === 0) {
        message("无可发送收件人（可见且有手机的队员为 0）", {
          type: "warning"
        });
        return;
      }
      // 日志接口只认全局授权。趁用户确认时核对，未查到或尚未返回就不显示入口。
      const logPermission = "sms-send-log.read.list";
      if (allowed(logPermission)) {
        void getMyGlobalPermissions()
          .then(({ code, data }) => {
            if (
              code === 0 &&
              Array.isArray(data?.permissions) &&
              data.permissions.includes(logPermission)
            )
              logHint = "。可在「队务设置」的「短信日志」中核对通道记录";
          })
          .catch(() => {});
      }
      const action = await ElMessageBox.confirm(
        `预览：${recipientCount} 位可见且有手机号的队员，预计 ${recipientCount} 条计费。预览未发送，确认后由系统在后台处理，不代表全部送达。确认发送？`,
        "发送短信 · 计费确认",
        {
          confirmButtonText: `确认发送 ${recipientCount} 条`,
          cancelButtonText: "取消",
          type: "warning"
        }
      ).catch(() => null);
      if (action !== "confirm" || !isCurrentSessionEpoch(epoch)) return;
      if (!canSendRowSms(row)) {
        message("当前无法发送短信，请刷新后核对", { type: "error" });
        return;
      }

      confirming = true;
      const result = await sendNotificationSms(row.id, true);
      if (!isCurrentSessionEpoch(epoch)) return;
      if (result?.code !== 0 || result.data?.confirmed !== true)
        return smsProblem(true, { status: 200, data: result }, logHint);
      const { sent, failed, skipped } = result.data;
      // 新入队任务可全为零，旧版首轮统计也不能当成最终送达结果。
      const summary =
        [sent, failed, skipped].every(n => Number.isSafeInteger(n) && n >= 0) &&
        sent + failed + skipped > 0
          ? `。当前统计：已提交通道 ${sent} 条、尚未确认成功 ${failed} 条、跳过 ${skipped} 条，不代表最终送达情况`
          : "";
      message(
        "短信发送请求已提交，系统将在后台处理，请勿重复提交" +
          summary +
          logHint,
        {
          type: failed > 0 ? "warning" : "success",
          duration: 8000,
          showClose: true
        }
      );
      onSearch();
    } catch (error) {
      if (isCurrentSessionEpoch(epoch))
        smsProblem(
          confirming,
          (error as { response?: SmsErrorResponse })?.response,
          logHint
        );
    } finally {
      smsBusy.value = false;
    }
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
    canSendRowSms,
    smsBusy,
    loading,
    loadFailed,
    retryFailedLoad,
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
