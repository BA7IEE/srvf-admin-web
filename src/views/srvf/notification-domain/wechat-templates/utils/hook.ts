import { bizErrorMessage } from "@/api/srvf-error";
import { h, ref } from "vue";
import dayjs from "dayjs";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import WechatTemplateForm, { type WechatTemplateFormModel } from "../form.vue";
import {
  getWechatTemplates,
  putWechatTemplate,
  type WechatTemplateListItem
} from "@/api/srvf-notification";

type TemplateRow = WechatTemplateListItem & { typeLabel: string };

export function useWechatTemplates() {
  const canRead = hasPerms("notification.read.record");
  const canUpdate = hasPerms("notification.update.template");

  const dataList = ref<TemplateRow[]>([]);
  const loading = ref(false);
  const formRef = ref();

  const columns: TableColumnList = [
    { label: "通知类型", prop: "typeLabel", minWidth: 120 },
    {
      label: "微信渠道",
      prop: "enabled",
      width: 92,
      slot: "enabled"
    },
    {
      label: "类型代码",
      prop: "notificationTypeCode",
      minWidth: 160,
      hide: true
    },
    {
      label: "微信模板 ID",
      prop: "templateId",
      minWidth: 220,
      formatter: ({ templateId }) => templateId || "未配置",
      hide: true
    },
    {
      label: "更新时间",
      prop: "updatedAt",
      minWidth: 165,
      formatter: ({ updatedAt }) =>
        updatedAt ? dayjs(updatedAt).format("YYYY-MM-DD HH:mm") : "—",
      hide: true
    },
    { label: "操作", fixed: "right" as const, width: 96, slot: "operation" }
  ];

  async function onSearch() {
    if (!canRead) {
      dataList.value = [];
      return;
    }
    loading.value = true;
    try {
      const { code, data } = await getWechatTemplates();
      if (code !== 0 || !Array.isArray(data))
        throw new Error("加载微信模板配置失败");
      dataList.value = data.map(row => ({
        ...row,
        typeLabel:
          row.notificationTypeLabel?.trim() ||
          (row.notificationTypeLabel === null
            ? `已失效（${row.notificationTypeCode}）`
            : row.notificationTypeCode)
      }));
    } catch (error: unknown) {
      dataList.value = [];
      message(bizErrorMessage(error, "加载微信模板配置失败"), {
        type: "error"
      });
    } finally {
      loading.value = false;
    }
  }

  function openDialog(row: TemplateRow) {
    if (!canUpdate || row.notificationTypeLabel == null) return;
    const initial: WechatTemplateFormModel = {
      notificationTypeCode: row.notificationTypeCode,
      typeLabel: row.typeLabel,
      templateId: row.templateId ?? "",
      enabled: row.enabled,
      remarks: row.remarks ?? ""
    };
    addDialog({
      title: `配置「${row.typeLabel}」的微信模板`,
      width: "600px",
      draggable: true,
      fullscreen: deviceDetection(),
      closeOnClickModal: false,
      confirmButtonText: "保存模板",
      sureBtnLoading: true,
      props: { formInline: initial },
      contentRenderer: () => h(WechatTemplateForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const curData = options.props.formInline as WechatTemplateFormModel;
        (async () => {
          try {
            await putWechatTemplate(curData.notificationTypeCode, {
              templateId: curData.templateId,
              enabled: curData.enabled,
              remarks: curData.remarks
            });
            message("配置成功", { type: "success" });
            done();
            onSearch();
          } catch (error: any) {
            message(bizErrorMessage(error, "配置失败"), {
              type: "error"
            });
            closeLoading();
          }
        })();
      }
    });
  }

  return {
    canRead,
    canUpdate,
    loading,
    columns,
    dataList,
    onSearch,
    openDialog
  };
}
