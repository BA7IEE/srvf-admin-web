<script setup lang="ts">
import { computed, h, onMounted } from "vue";
import { addDrawer } from "@/components/ReDrawer";
import { hasPerms } from "@/utils/auth";
import AssignmentsDrawer from "@/views/srvf/base-data/organizations/assignments-drawer.vue";
import { usePositionAssignmentList } from "./utils/hook";
import { SrvfListPage, SrvfStatusTag } from "@/srvf-kit";
import {
  ASSIGNMENT_DISPLAY_LABEL,
  ASSIGNMENT_DISPLAY_TAG,
  assignmentDisplayStatus
} from "@/api/srvf-position-assignment";

defineOptions({
  name: "SrvfPositionAssignments"
});

const {
  canRead,
  canRevoke,
  canHistory,
  loading,
  statusFilter,
  statusOptions,
  positionFilter,
  positionOptions,
  orgFilter,
  orgOptions,
  includeDescendants,
  keyword,
  columns,
  dataList,
  pagination,
  onSearch,
  onFilterChange,
  handleRevoke,
  openHistory,
  goMember,
  handleSizeChange,
  handleCurrentChange
} = usePositionAssignmentList();

const canAppoint = hasPerms("position-assignment.create.record");
const selectedOrganization = computed(() =>
  orgOptions.value.find(option => option.id === orgFilter.value)
);

function openOrganizationAppointments(orgId: string, orgName: string) {
  if (!canAppoint || !orgId || !orgName) return;
  addDrawer({
    title: `${orgName} · 在任职务`,
    size: "min(100vw, max(520px, 58vw))",
    hideFooter: true,
    contentRenderer: () =>
      h(AssignmentsDrawer, { orgId, orgName, onAssigned: onSearch })
  });
}

function openFilteredOrganization() {
  const organization = selectedOrganization.value;
  if (organization) {
    openOrganizationAppointments(organization.id, organization.label);
  }
}

onMounted(() => {
  onSearch();
});
</script>

<template>
  <SrvfListPage
    :can-read="canRead"
    title="任命记录"
    empty-text="暂无任命记录；如有筛选条件，可放宽后重试"
    flow-on-narrow
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    empty-action="查看任职"
    empty-code="position-assignment.read.record"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #buttons>
      <el-input
        v-model="keyword"
        class="w-40! mr-2!"
        placeholder="搜队员/组织（回车）"
        aria-label="搜队员/组织（回车）"
        clearable
        @keyup.enter="onFilterChange"
        @clear="onFilterChange"
      />
      <el-select
        v-model="orgFilter"
        class="w-36! mr-2!"
        placeholder="全部组织"
        aria-label="全部组织"
        clearable
        filterable
        @change="onFilterChange"
      >
        <el-option
          v-for="opt in orgOptions"
          :key="opt.id"
          :label="opt.label"
          :value="opt.id"
        />
      </el-select>
      <el-checkbox
        v-if="orgFilter"
        v-model="includeDescendants"
        class="mr-2!"
        @change="onFilterChange"
      >
        含下级组织
      </el-checkbox>
      <el-select
        v-model="positionFilter"
        class="w-32! mr-2!"
        placeholder="全部职务"
        aria-label="全部职务"
        clearable
        filterable
        @change="onFilterChange"
      >
        <el-option
          v-for="opt in positionOptions"
          :key="opt.id"
          :label="opt.label"
          :value="opt.id"
        />
      </el-select>
      <el-select
        v-model="statusFilter"
        class="w-36!"
        placeholder="全部状态"
        aria-label="全部状态"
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
        v-if="canAppoint"
        type="primary"
        :disabled="!selectedOrganization"
        @click="openFilteredOrganization"
      >
        {{ selectedOrganization ? "去任命" : "选组织后任命" }}
      </el-button>
    </template>
    <template #organization="{ row, size }">
      <el-button
        v-if="canAppoint && row.organization?.name"
        link
        type="primary"
        :size="size"
        :aria-label="`前往${row.organization.name}办理任命`"
        @click="
          openOrganizationAppointments(
            row.organizationId,
            row.organization.name
          )
        "
      >
        {{ row.organization.name }}
      </el-button>
      <span v-else>{{ row.organization?.name ?? "—" }}</span>
    </template>
    <template #status="{ row }">
      <SrvfStatusTag
        :value="assignmentDisplayStatus(row)"
        :label-dict="ASSIGNMENT_DISPLAY_LABEL"
        :tag-dict="ASSIGNMENT_DISPLAY_TAG"
      />
    </template>
    <template #isConcurrent="{ row }">
      <el-tag :type="row.isConcurrent ? 'warning' : 'info'">
        {{ row.isConcurrent ? "是" : "否" }}
      </el-tag>
    </template>
    <template #operation="{ row, size }">
      <el-button class="reset-margin" link :size="size" @click="goMember(row)">
        队员档案
      </el-button>
      <el-button
        v-if="canHistory"
        class="reset-margin"
        link
        :size="size"
        @click="openHistory(row)"
      >
        历史
      </el-button>
      <el-button
        v-if="canRevoke && row.status === 'ACTIVE'"
        class="reset-margin"
        link
        type="danger"
        :size="size"
        @click="handleRevoke(row)"
      >
        撤销
      </el-button>
    </template>
  </SrvfListPage>
</template>
