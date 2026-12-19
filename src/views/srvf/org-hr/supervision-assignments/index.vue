<script setup lang="ts">
import { onMounted } from "vue";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { useSupervisionAssignments } from "./utils/hook";

import AddFill from "~icons/ri/add-circle-line";
import ArrowDown from "~icons/ep/arrow-down";
import { SrvfListPage, SrvfStatusTag } from "@/srvf-kit";
import {
  SUPERVISION_STATUS_LABEL,
  SUPERVISION_STATUS_TAG
} from "@/api/srvf-supervision";

import {
  assignmentDisplayStatus,
  ASSIGNMENT_DISPLAY_LABEL,
  ASSIGNMENT_DISPLAY_TAG
} from "@/api/srvf-position-assignment";
const labels = { ...ASSIGNMENT_DISPLAY_LABEL, ...SUPERVISION_STATUS_LABEL };
const tags = { ...ASSIGNMENT_DISPLAY_TAG, ...SUPERVISION_STATUS_TAG };
defineOptions({
  name: "SrvfSupervisionAssignments"
});

const {
  canRead,
  canReadMember,
  preparingForm,
  canCreate,
  canRevoke,
  loading,
  scopeModeFilter,
  scopeModeOptions,
  statusFilter,
  statusOptions,
  keyword,
  columns,
  dataList,
  pagination,
  scopeModeLabel,
  onSearch,
  onFilterChange,
  openCreateDialog,
  handleRevoke,
  rowSubject,
  goMember,
  handleSizeChange,
  handleCurrentChange
} = useSupervisionAssignments();

onMounted(() => {
  onSearch();
});
</script>

<template>
  <SrvfListPage
    :can-read="canRead"
    title="分管总表"
    :empty-text="
      canCreate
        ? '暂无分管记录；可放宽筛选条件，或点「新建分管」添加'
        : '暂无分管记录；如有筛选条件，可放宽后重试'
    "
    flow-on-narrow
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    empty-action="查看分管"
    empty-code="supervision-assignment.read.record"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #buttons>
      <el-input
        v-model="keyword"
        class="w-40! mr-2!"
        aria-label="搜索分管"
        placeholder="分管人或组织"
        clearable
        @keyup.enter="onFilterChange"
        @clear="onFilterChange"
      />
      <el-button @click="onFilterChange">搜索</el-button>
      <el-select
        v-model="scopeModeFilter"
        class="w-32! mr-2!"
        placeholder="覆盖范围"
        aria-label="覆盖范围"
        @change="onFilterChange"
      >
        <el-option
          v-for="opt in scopeModeOptions"
          :key="opt.value"
          :label="opt.label"
          :value="opt.value"
        />
      </el-select>
      <el-select
        v-model="statusFilter"
        class="w-36! mr-2!"
        placeholder="状态"
        aria-label="状态"
        @change="onFilterChange"
      >
        <el-option
          v-for="opt in statusOptions"
          :key="opt.value"
          :label="opt.label"
          :value="opt.value"
        />
      </el-select>
      <el-button
        v-if="canCreate"
        type="primary"
        :icon="useRenderIcon(AddFill)"
        :loading="preparingForm"
        @click="openCreateDialog()"
      >
        新建分管
      </el-button>
    </template>
    <template #supervisor="{ row }">
      <el-link
        v-if="canReadMember && row.supervisor"
        :href="`#/srvf/members-domain/members/${row.supervisorMemberId}`"
        @click.prevent="goMember(row)"
      >
        {{ rowSubject(row) }}
      </el-link>
      <span v-else>{{ rowSubject(row) }}</span>
    </template>
    <template #scopeMode="{ row }">
      <el-tag :type="row.scopeMode === 'TREE' ? 'primary' : 'info'">
        {{ scopeModeLabel(row.scopeMode) }}
      </el-tag>
    </template>
    <template #status="{ row }">
      <SrvfStatusTag
        :value="assignmentDisplayStatus(row)"
        :label-dict="labels"
        :tag-dict="tags"
      />
    </template>
    <template #operation="{ row, size }">
      <el-button
        v-if="canCreate && canReadMember && row.supervisor"
        class="reset-margin"
        link
        :size="size"
        :disabled="preparingForm"
        :aria-label="`为${rowSubject(row)}新增分管`"
        @click="openCreateDialog(row)"
      >
        新增分管
      </el-button>
      <el-dropdown
        v-if="canRevoke && row.status === 'ACTIVE'"
        trigger="click"
        class="supervision-menu"
      >
        <el-button
          link
          :size="size"
          :aria-label="`${rowSubject(row)}的分管操作`"
        >
          更多
          <el-icon class="el-icon--right"><ArrowDown /></el-icon>
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item @click="handleRevoke(row)"
              >撤销分管</el-dropdown-item
            >
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </template>
  </SrvfListPage>
</template>

<style scoped>
.supervision-menu {
  margin-left: 8px;
  vertical-align: middle;
}
</style>
