import { smsTemplateName, smsProviderName } from "./labels";
import { friendlyText } from "@/api/srvf-error";
import dayjs from "dayjs";
import { ref } from "vue";
import { hasPerms } from "@/utils/auth";
import { useSrvfList } from "@/srvf-kit";
import {
  getSmsSendLogs,
  type SmsSendStatus,
  type SmsSendLog,
  type SmsSendLogListQuery
} from "@/api/srvf-system-settings";

export function useSmsLogs() {
  const canRead = hasPerms("sms-send-log.read.list");
  const phone = ref<string>("");
  const status = ref<SmsSendStatus>();

  const {
    dataList,
    loading,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<SmsSendLog, SmsSendLogListQuery>({
    fetch: getSmsSendLogs,
    buildParams: () => ({
      ...(status.value ? { status: status.value } : {}),
      ...(phone.value ? { phone: phone.value } : {})
    }),
    errorMessage: "加载短信日志失败",
    canRead
  });

  const columns: TableColumnList = [
    { label: "手机号", align: "left", prop: "phone", minWidth: 140 },
    {
      label: "短信内容",
      align: "left",
      prop: "templateKey",
      minWidth: 160,
      formatter: ({ templateKey }) => smsTemplateName(templateKey)
    },
    {
      label: "发送方式",
      align: "left",
      prop: "providerType",
      minWidth: 110,
      formatter: ({ providerType }) => smsProviderName(providerType)
    },
    { label: "状态", prop: "status", minWidth: 100, slot: "status" },
    {
      label: "错误",
      align: "left",
      prop: "errMsg",
      minWidth: 180,
      formatter: ({ errMsg, errCode }) =>
        errMsg || errCode
          ? friendlyText(errMsg, "短信未能发出，请联系管理员核对")
          : "—"
    },
    {
      label: "时间",
      align: "left",
      prop: "createdAt",
      minWidth: 170,
      formatter: ({ createdAt }) =>
        createdAt ? dayjs(createdAt).format("YYYY-MM-DD HH:mm:ss") : "—"
    }
  ];

  return {
    canRead,
    loading,
    phone,
    status,
    columns,
    dataList,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  };
}
