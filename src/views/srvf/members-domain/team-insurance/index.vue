<script setup lang="ts">
import { onMounted } from "vue";
import { hasPerms } from "@/utils/auth";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { coverageName, useTeamInsurancePolicies } from "./utils/hook";

import AddFill from "~icons/ri/add-circle-line";
import { SrvfListPage } from "@/srvf-kit";

defineOptions({
  name: "SrvfTeamInsurancePolicies"
});

const {
  canRead,
  canCreate,
  canUpdate,
  canDelete,
  canAddMember,
  canRemoveMember,
  canReadMember,
  loading,
  columns,
  dataList,
  pagination,
  onSearch,
  openDialog,
  handleDelete,
  openCoverage,
  handleSizeChange,
  handleCurrentChange,
  coverageVisible,
  coveragePolicy,
  coverageList,
  coverageLoading,
  coverageError,
  coveragePagination,
  coverageSearch,
  coverageSizeChange,
  coverageCurrentChange,
  handleAddMember,
  handleAddAll,
  handleRemoveMember
} = useTeamInsurancePolicies();

onMounted(() => {
  onSearch();
});
</script>

<template>
  <div>
    <SrvfListPage
      :can-read="canRead"
      title="队保单"
      intro="管理团队统一购买的保险单，并维护每张保单覆盖哪些队员。"
      :columns="columns"
      :loading="loading"
      :data-list="dataList"
      :pagination="pagination"
      empty-action="查看队保单"
      empty-code="team-insurance-policy.read.record"
      @refresh="onSearch"
      @page-size-change="handleSizeChange"
      @page-current-change="handleCurrentChange"
    >
      <template #buttons>
        <RouterLink
          v-if="hasPerms('member-insurance.read.other')"
          class="mr-3 srvf-list-link"
          :to="{ name: 'SrvfInsuranceReview' }"
          >保险审核</RouterLink
        >
        <el-button
          v-if="canCreate"
          type="primary"
          :icon="useRenderIcon(AddFill)"
          @click="openDialog('新建')"
        >
          新建保单
        </el-button>
      </template>
      <template #policyNumber="{ row, size }">
        <el-button link type="primary" :size="size" @click="openCoverage(row)">
          {{ row.policyNumber || "覆盖名单" }}
        </el-button>
      </template>
      <template #operation="{ row, size }">
        <el-button
          v-if="canUpdate"
          class="reset-margin"
          link
          :size="size"
          @click="openDialog('编辑', row)"
        >
          编辑
        </el-button>
        <el-button
          v-if="canDelete"
          class="reset-margin"
          link
          type="danger"
          :size="size"
          @click="handleDelete(row)"
        >
          删除
        </el-button>
      </template>
    </SrvfListPage>

    <!-- 覆盖名单 drawer：某保单的覆盖队员 + 单加/全体一键加/移除 -->
    <el-drawer
      v-model="coverageVisible"
      :title="
        coveragePolicy
          ? `覆盖名单 · ${coveragePolicy.insurerName} ${coveragePolicy.policyNumber}`
          : '覆盖名单'
      "
      size="min(100%, max(56vw, 38rem))"
      destroy-on-close
    >
      <div class="coverage-actions">
        <el-button
          v-if="canAddMember && !coverageError"
          type="primary"
          :disabled="coverageLoading"
          :icon="useRenderIcon(AddFill)"
          @click="handleAddMember"
        >
          单加队员
        </el-button>
        <el-button @click="coverageSearch">刷新</el-button>
      </div>
      <el-alert v-if="coverageError" :closable="false" type="error" show-icon>
        {{ coverageError }}
      </el-alert>
      <el-table
        v-else
        v-loading="coverageLoading"
        :data="coverageList"
        border
        size="small"
        row-key="id"
      >
        <el-table-column label="队员编号" min-width="115">
          <template #default="{ row }">
            <router-link
              v-if="row.memberNo?.trim() && row.memberId && canReadMember"
              class="member-number"
              :to="{ name: 'SrvfMemberCockpit', params: { id: row.memberId } }"
              @click="coverageVisible = false"
            >
              {{ row.memberNo }}
            </router-link>
            <span v-else>{{
              row.memberNo?.trim() ? row.memberNo : "编号不可用"
            }}</span>
          </template>
        </el-table-column>
        <el-table-column label="姓名" min-width="115">
          <template #default="{ row }">
            {{ coverageName(row) || "姓名不可用" }}
          </template>
        </el-table-column>
        <el-table-column label="加入时间" min-width="105">
          <template #default="{ row }">
            {{ row.createdAt ? row.createdAt.slice(0, 10) : "—" }}
          </template>
        </el-table-column>
        <el-table-column
          v-if="canRemoveMember"
          label="操作"
          fixed="right"
          width="68"
        >
          <template #default="{ row }">
            <el-button
              link
              type="danger"
              size="small"
              @click="handleRemoveMember(row)"
            >
              移除
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination
        v-if="!coverageError"
        class="coverage-pager"
        background
        layout="prev, pager, next"
        :total="coveragePagination.total"
        :page-size="coveragePagination.pageSize"
        :current-page="coveragePagination.currentPage"
        @size-change="coverageSizeChange"
        @current-change="coverageCurrentChange"
      />
      <section v-if="canAddMember && !coverageError" class="bulk-actions">
        <h3 class="srvf-subtitle">批量加入</h3>
        <el-button
          plain
          type="warning"
          :disabled="coverageLoading"
          @click="handleAddAll"
        >
          全体在册一键加
        </el-button>
      </section>
    </el-drawer>
  </div>
</template>

<style scoped lang="scss">
.coverage-actions {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.coverage-pager {
  justify-content: flex-end;
  margin-top: 12px;
}

.member-number {
  color: var(--el-color-primary);
  text-decoration: underline;
}

.bulk-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding-top: 12px;
  margin-top: 16px;
  border-top: 1px solid var(--el-border-color);
}
</style>
