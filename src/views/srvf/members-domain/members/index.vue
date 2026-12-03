<script setup lang="ts">
import { onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMembers } from "./utils/hook";
import { formatVisibleMember } from "@/srvf-kit/utils/member-label";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { SrvfListPage } from "@/srvf-kit";

import ArrowDown from "~icons/ep/arrow-down";
import AddFill from "~icons/ri/add-circle-line";

defineOptions({
  name: "SrvfMembers"
});

const route = useRoute();
const router = useRouter();

/** 工作台「快捷发起」入口：带 ?create=1 进来时自动打开新建弹窗（无创建权限则静默忽略） */
function consumeQuickCreate() {
  if (route.query.create !== "1") return;
  router.replace({ path: route.path });
  if (canCreate) openDialog("新建");
}

const {
  canRead,
  canCreate,
  canUpdate,
  canDelete,
  canUpdateStatus,
  canBulkGrant,
  loading,
  columns,
  dataList,
  pagination,
  searchForm,
  gradeOptions,
  ensureGradeOptions,
  onSearch,
  onFilterChange,
  handleSelectionChange,
  openBulkGrantDialog,
  openDialog,
  openCockpit,
  handleDelete,
  handleToggleStatus,
  handleSizeChange,
  handleCurrentChange
} = useMembers();

const canManageRows = canUpdate || canUpdateStatus || canDelete;

onMounted(() => {
  consumeQuickCreate();
  onSearch();
  // 等级筛选下拉的数据源（member_grade 字典；无权限/失败时静默为空）
  ensureGradeOptions();
});
</script>

<template>
  <SrvfListPage
    :can-read="canRead"
    title="队员列表"
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    empty-action="查看队员"
    empty-code="member.read.record"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
    @selection-change="handleSelectionChange"
  >
    <template #buttons>
      <div class="member-filters">
        <div class="member-query">
          <el-input
            v-model="searchForm.q"
            aria-label="搜索队员"
            placeholder="姓名、称呼或队员编号"
            clearable
            @keyup.enter="onFilterChange"
            @clear="onFilterChange"
          />
          <el-button @click="onFilterChange">搜索</el-button>
        </div>
        <el-select
          v-model="searchForm.gradeCode"
          aria-label="队员等级"
          placeholder="队员等级"
          clearable
          @change="onFilterChange"
        >
          <el-option
            v-for="opt in gradeOptions"
            :key="opt.value"
            :label="opt.label"
            :value="opt.value"
          />
        </el-select>
        <el-select
          v-model="searchForm.status"
          aria-label="在队状态"
          placeholder="在队状态"
          clearable
          @change="onFilterChange"
        >
          <el-option label="在队" value="ACTIVE" />
          <el-option label="离队" value="INACTIVE" />
        </el-select>
        <el-select
          v-model="searchForm.hasAccount"
          aria-label="账号状态"
          placeholder="账号状态"
          clearable
          @change="onFilterChange"
        >
          <el-option label="已开通" value="true" />
          <el-option label="未开通" value="false" />
        </el-select>
      </div>
      <el-button
        v-if="canCreate"
        type="primary"
        :icon="useRenderIcon(AddFill)"
        @click="openDialog('新建')"
      >
        新建队员
      </el-button>
      <el-button v-if="canBulkGrant" @click="openBulkGrantDialog">
        批量开通账号
      </el-button>
    </template>
    <template #number="{ row }">
      <router-link
        class="member-number"
        :to="`/srvf/members-domain/members/${row.id}`"
        @click.prevent="openCockpit(row)"
      >
        {{ row.memberNo?.trim() || "查看档案" }}
      </router-link>
    </template>
    <template #status="{ row }">
      <el-tag :type="row.status === 'ACTIVE' ? 'success' : 'info'">
        {{ row.status === "ACTIVE" ? "在队" : "离队" }}
      </el-tag>
    </template>
    <template #account="{ row }">
      <el-tag v-if="!row.hasAccount" type="info">未开通</el-tag>
      <el-tag
        v-else
        :type="row.accountStatus === 'ACTIVE' ? 'success' : 'danger'"
      >
        {{ row.accountStatus === "ACTIVE" ? "已开通" : "已停用" }}
      </el-tag>
    </template>
    <template #operation="{ row, size }">
      <el-button
        class="reset-margin"
        link
        :size="size"
        @click="openCockpit(row)"
      >
        档案
      </el-button>
      <el-dropdown v-if="canManageRows" trigger="click" class="member-menu">
        <el-button
          link
          :size="size"
          :aria-label="`${formatVisibleMember(row)}的更多操作`"
        >
          更多
          <el-icon class="el-icon--right"><ArrowDown /></el-icon>
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item v-if="canUpdate" @click="openDialog('编辑', row)">
              编辑队员资料
            </el-dropdown-item>
            <el-dropdown-item
              v-if="canUpdateStatus"
              @click="handleToggleStatus(row)"
            >
              {{ row.status === "ACTIVE" ? "办理离队" : "恢复在队" }}
            </el-dropdown-item>
            <el-dropdown-item
              v-if="canDelete"
              divided
              @click="handleDelete(row)"
            >
              <span class="member-delete">删除档案</span>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </template>
  </SrvfListPage>
</template>

<style scoped>
.member-filters,
.member-query {
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
}

.member-filters {
  flex-wrap: wrap;
  max-width: 100%;
  margin-right: 8px;
}

.member-query {
  width: 252px;
  max-width: 100%;
}

.member-filters > :deep(.el-select) {
  width: 112px;
}

.member-number {
  color: var(--el-text-color-regular);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.member-menu {
  margin-left: 8px;
  vertical-align: middle;
}

.member-delete {
  color: var(--el-color-danger);
}

@media (width <= 640px) {
  .member-filters {
    width: 100%;
    margin-right: 0;
  }
}
</style>
