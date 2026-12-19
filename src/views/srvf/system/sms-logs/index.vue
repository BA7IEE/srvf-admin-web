<script setup lang="ts">
import { onMounted } from "vue";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { SrvfListPage, SrvfStatusTag } from "@/srvf-kit";
import { SMS_STATUS_LABEL, SMS_STATUS_TAG } from "@/api/srvf-labels";
import { useSmsLogs } from "./utils/hook";

import Search from "~icons/ri/search-line";

defineOptions({
  name: "SrvfSmsLogs"
});

const {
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
} = useSmsLogs();

onMounted(() => {
  onSearch();
});
</script>

<template>
  <SrvfListPage
    :can-read="canRead"
    title="短信日志"
    empty-text="没有符合条件的短信记录"
    intro="可按发送状态或完整手机号查询。“已提交通道”仅表示服务商已受理，收件人是否收到或阅读需另行确认。"
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    empty-action="查看短信日志"
    empty-code="sms-send-log.read.list"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #buttons>
      <el-select
        v-model="status"
        class="w-40!"
        clearable
        placeholder="全部发送状态"
        aria-label="发送状态"
        @change="onFilterChange"
      >
        <el-option
          v-for="(label, code) in SMS_STATUS_LABEL"
          :key="code"
          :value="code"
          :label="label"
        />
      </el-select>
      <el-input
        v-model="phone"
        class="w-52!"
        placeholder="按手机号精确查"
        aria-label="按手机号精确查"
        clearable
        :prefix-icon="useRenderIcon(Search)"
        @keyup.enter="onFilterChange"
        @clear="onFilterChange"
      />
      <el-button type="primary" @click="onFilterChange">查询</el-button>
    </template>
    <template #status="{ row }">
      <SrvfStatusTag
        :value="row.status"
        :label-dict="SMS_STATUS_LABEL"
        :tag-dict="SMS_STATUS_TAG"
      />
    </template>
  </SrvfListPage>
</template>
