<script setup lang="ts">
import { SrvfFilterBar, SrvfListPage } from "@/srvf-kit";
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
    compact-empty
    empty-action="查看审计日志"
    empty-code="audit-log.read.entry"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #filters>
      <SrvfFilterBar @apply="apply" @reset="clear">
        <el-form-item label="开始日期" for="audit-start-date">
          <el-date-picker
            id="audit-start-date"
            v-model="filters.start"
            type="date"
            value-format="YYYY-MM-DD"
            format="YYYY-MM-DD"
            placeholder="选择开始日期"
            :editable="false"
            :value-on-clear="''"
          />
        </el-form-item>
        <el-form-item label="结束日期（含当日）" for="audit-end-date">
          <el-date-picker
            id="audit-end-date"
            v-model="filters.end"
            type="date"
            value-format="YYYY-MM-DD"
            format="YYYY-MM-DD"
            placeholder="选择结束日期"
            :editable="false"
            :value-on-clear="''"
          />
        </el-form-item>
        <el-form-item label="事件" for="audit-event-filter">
          <el-autocomplete
            id="audit-event-filter"
            v-model="filters.event"
            :fetch-suggestions="input => auditSuggestions(auditEvents, input)"
            :debounce="0"
            :maxlength="128"
            placeholder="选择或输入事件"
          />
        </el-form-item>
        <el-form-item label="资源类型" for="audit-resource-filter">
          <el-autocomplete
            id="audit-resource-filter"
            v-model="filters.resourceType"
            :fetch-suggestions="
              input => auditSuggestions(auditResources, input)
            "
            :debounce="0"
            :maxlength="64"
            placeholder="选择或输入资源类型"
          />
        </el-form-item>
        <template #advanced>
          <el-form-item label="资源 ID" for="audit-resource-id">
            <el-input
              id="audit-resource-id"
              v-model="filters.resourceId"
              :maxlength="64"
              placeholder="输入完整资源 ID"
              clearable
            />
          </el-form-item>
        </template>
        <template #feedback>
          <p class="filter-timezone">日期按北京时间计算。</p>
          <p v-if="formError" class="filter-error" role="alert">
            {{ formError }}
          </p>
        </template>
      </SrvfFilterBar>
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
:deep(.el-pagination) {
  flex-wrap: wrap;
  row-gap: 6px;
}

.filter-error {
  margin: 8px 0 0;
  color: var(--el-color-danger);
}

.filter-timezone {
  margin: 8px 0 0;
  color: var(--el-text-color-secondary);
}

.event-code {
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}
</style>
