<script setup lang="ts">
import { onMounted } from "vue";
import { SrvfListPage, SrvfStatusTag } from "@/srvf-kit";
import {
  MEMBERSHIP_STATUS_LABEL,
  MEMBERSHIP_STATUS_TAG
} from "@/api/srvf-labels";
import { useMembershipList } from "./utils/hook";
import { formatMembershipMember } from "./utils/member-label";

defineOptions({
  name: "SrvfMemberships"
});

const {
  canRead,
  canReadMember,
  loading,
  statusFilter,
  statusOptions,
  typeFilter,
  typeOptions,
  keyword,
  columns,
  dataList,
  pagination,
  typeLabel,
  onSearch,
  onFilterChange,
  goMember,
  goConflicts,
  handleSizeChange,
  handleCurrentChange
} = useMembershipList();

onMounted(() => {
  onSearch();
});
</script>

<template>
  <SrvfListPage
    :can-read="canRead"
    title="归属总表"
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    empty-action="查看归属"
    empty-code="membership.list.record"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #buttons>
      <el-input
        v-model="keyword"
        class="w-48! mr-2!"
        placeholder="搜索队员或组织"
        aria-label="搜索队员或组织"
        clearable
        @keyup.enter="onFilterChange"
        @clear="onFilterChange"
      />
      <el-button class="mr-2!" type="primary" @click="onFilterChange">
        查询
      </el-button>
      <el-select
        v-model="typeFilter"
        class="w-32! mr-2!"
        placeholder="归属类型"
        aria-label="归属类型"
        @change="onFilterChange"
      >
        <el-option
          v-for="opt in typeOptions"
          :key="opt.value"
          :label="opt.label"
          :value="opt.value"
        />
      </el-select>
      <el-select
        v-model="statusFilter"
        class="w-36! mr-2!"
        placeholder="归属状态"
        aria-label="归属状态"
        @change="onFilterChange"
      >
        <el-option
          v-for="opt in statusOptions"
          :key="opt.value"
          :label="opt.label"
          :value="opt.value"
        />
      </el-select>
      <el-button type="warning" plain @click="goConflicts">
        检查部门归属冲突
      </el-button>
    </template>
    <template #member="{ row }">
      <el-button
        v-if="canReadMember"
        type="primary"
        link
        @click="goMember(row)"
      >
        {{ formatMembershipMember(row) }}
      </el-button>
      <span v-else>{{ formatMembershipMember(row) }}</span>
    </template>
    <template #membershipType="{ row }">
      <el-tag :type="row.membershipType === 'PRIMARY' ? 'primary' : 'info'">
        {{ typeLabel(row.membershipType) }}
      </el-tag>
    </template>
    <template #status="{ row }">
      <SrvfStatusTag
        :value="row.status"
        :label-dict="MEMBERSHIP_STATUS_LABEL"
        :tag-dict="MEMBERSHIP_STATUS_TAG"
      />
    </template>
  </SrvfListPage>
</template>
