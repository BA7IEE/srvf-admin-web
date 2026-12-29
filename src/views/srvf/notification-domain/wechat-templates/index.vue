<script setup lang="ts">
import { globalAllowed } from "@/views/srvf/menu-access";
import { onMounted } from "vue";
import { PureTableBar } from "@/components/RePureTableBar";
import { useWechatTemplates } from "./utils/hook";
import { SrvfPermEmpty } from "@/srvf-kit";

defineOptions({
  name: "SrvfNotificationWechatTemplates"
});

const { canRead, canUpdate, loading, columns, dataList, onSearch, openDialog } =
  useWechatTemplates(globalAllowed);

onMounted(() => {
  onSearch();
});
</script>

<template>
  <div class="main">
    <template v-if="canRead">
      <PureTableBar :columns="columns" @refresh="onSearch">
        <template #title>
          <h1 class="srvf-page-title truncate">微信通知模板</h1>
        </template>
        <template v-slot="{ size, dynamicColumns }">
          <pure-table
            row-key="notificationTypeCode"
            adaptive
            class="srvf-adaptive-table"
            :adaptiveConfig="{ offsetBottom: 108 }"
            align-whole="left"
            table-layout="fixed"
            :loading="loading"
            :size="size"
            :data="dataList"
            :columns="dynamicColumns"
            :header-cell-style="{
              background: 'var(--el-fill-color-light)',
              color: 'var(--el-text-color-primary)'
            }"
          >
            <template #technical="{ row }">
              <details>
                <summary>技术详情（仅排查用）</summary>
                <p>通知类型标识：{{ row.notificationTypeCode }}</p>
                <p>微信模板编号：{{ row.templateId || "未配置" }}</p>
              </details>
            </template>
            <template #enabled="{ row }">
              <el-tag v-if="!row.templateId" type="info">未配置</el-tag>
              <el-tag v-else :type="row.enabled ? 'success' : 'info'">
                {{ row.enabled ? "已启用" : "已停用" }}
              </el-tag>
            </template>
            <template #operation="{ row }">
              <el-button
                v-if="canUpdate && row.notificationTypeLabel != null"
                class="reset-margin"
                link
                :size="size"
                @click="openDialog(row)"
              >
                编辑模板
              </el-button>
              <span v-else class="text-xs text-gray-400">只读</span>
            </template>
          </pure-table>
        </template>
      </PureTableBar>
    </template>
    <SrvfPermEmpty
      v-else
      action="查看微信模板配置"
      code="notification.read.record"
    />
  </div>
</template>

<style scoped lang="scss">
.main {
  margin: 24px 24px 0 !important;
}
</style>
