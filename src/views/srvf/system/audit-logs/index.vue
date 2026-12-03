<script setup lang="ts">
import { SrvfListPage } from "@/srvf-kit";
import {
  auditEvents,
  auditResources,
  auditSuggestions,
  eventLabel
} from "./utils/business";
import { useAuditLogs } from "./utils/hook";

defineOptions({ name: "SrvfAuditLogs" });

const {
  canRead,
  loading,
  failed,
  formError,
  filters,
  columns,
  dataList,
  pagination,
  onSearch,
  apply,
  clear,
  handleCurrentChange,
  handleSizeChange,
  openDetail
} = useAuditLogs();
</script>

<template>
  <SrvfListPage
    :can-read="canRead"
    title="审计日志"
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    flow-on-narrow
    empty-action="查看审计日志"
    empty-code="audit-log.read.entry"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #banner>
      <form class="audit-filters" @submit.prevent="apply">
        <label>
          开始日期（北京时间）
          <input v-model="filters.start" type="date" max="9999-12-31" />
        </label>
        <label>
          结束日期（含当日）
          <input v-model="filters.end" type="date" max="9999-12-31" />
        </label>
        <div class="audit-lookup">
          <label for="audit-event-filter">事件</label>
          <el-autocomplete
            id="audit-event-filter"
            v-model="filters.event"
            :fetch-suggestions="input => auditSuggestions(auditEvents, input)"
            :debounce="0"
            :maxlength="128"
            placeholder="选择或输入事件名称／原始码"
          />
        </div>
        <div class="audit-lookup">
          <label for="audit-resource-filter">资源类型</label>
          <el-autocomplete
            id="audit-resource-filter"
            v-model="filters.resourceType"
            :fetch-suggestions="
              input => auditSuggestions(auditResources, input)
            "
            :debounce="0"
            :maxlength="64"
            placeholder="选择或输入资源名称／原始码"
          />
        </div>
        <label>
          资源 ID
          <input
            v-model="filters.resourceId"
            maxlength="64"
            placeholder="输入完整资源 ID"
          />
        </label>
        <div>
          <el-button type="primary" native-type="submit">查询</el-button>
          <el-button native-type="button" @click="clear">清除筛选</el-button>
        </div>
        <p v-if="formError" role="alert">{{ formError }}</p>
      </form>
    </template>
    <template #empty>
      <span v-if="loading" role="status">正在查询审计日志…</span>
      <div v-else-if="failed" role="alert">
        查询审计日志失败
        <el-button link type="primary" @click="onSearch">重试</el-button>
      </div>
      <span v-else role="status">没有符合条件的审计记录</span>
    </template>
    <template #event="{ row }">
      <div>{{ eventLabel(row.event) }}</div>
      <code v-if="!auditEvents.has(row.event)" class="event-code">
        {{ row.event }}
      </code>
    </template>
    <template #success="{ row }">
      <el-tag :type="row.success ? 'success' : 'danger'">
        {{ row.success ? "成功" : "失败" }}
      </el-tag>
    </template>
    <template #operation="{ row, size }">
      <el-button link :size="size" @click="openDetail(row)">查看详情</el-button>
    </template>
  </SrvfListPage>
</template>

<style scoped>
.audit-filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(170px, 100%), 1fr));
  gap: 12px;
  align-items: end;
  padding: 12px;
  margin-bottom: 12px;
  background: var(--el-bg-color);
  border-radius: 6px;
}

.audit-filters label,
.audit-lookup {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.audit-lookup :deep(.el-autocomplete) {
  width: 100%;
}

.audit-filters input {
  width: 100%;
  min-width: 0;
  padding: 5px 8px;
  color: var(--el-text-color-primary);
  background: var(--el-fill-color-blank);
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
}

:deep(.el-pagination) {
  flex-wrap: wrap;
  row-gap: 6px;
}

.audit-filters p[role="alert"] {
  grid-column: 1 / -1;
  color: var(--el-color-danger);
}

.event-code {
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}
</style>
