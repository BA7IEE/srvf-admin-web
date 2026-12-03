<script setup lang="ts">
import { onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMembers } from "./utils/hook";
import type { MemberItem } from "@/api/srvf-member";
import {
  formatVisibleMember,
  visibleMemberName
} from "@/srvf-kit/utils/member-label";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { SrvfFilterBar, SrvfListPage } from "@/srvf-kit";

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
  applyFilters,
  resetFilters,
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

function openMemberLink(event: MouseEvent, row: MemberItem) {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  openCockpit(row);
}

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
    flow-on-narrow
    compact-empty
    empty-action="查看队员"
    empty-code="member.read.record"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
    @selection-change="handleSelectionChange"
  >
    <template #filters>
      <SrvfFilterBar @apply="applyFilters" @reset="resetFilters">
        <el-form-item label="队员">
          <el-input
            v-model="searchForm.q"
            aria-label="搜索队员"
            placeholder="姓名、称呼或队员编号"
            clearable
          />
        </el-form-item>
        <el-form-item label="队员等级">
          <el-select
            v-model="searchForm.gradeCode"
            aria-label="队员等级"
            placeholder="全部等级"
            clearable
          >
            <el-option
              v-for="opt in gradeOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="在队状态">
          <el-select
            v-model="searchForm.status"
            aria-label="在队状态"
            placeholder="全部状态"
            clearable
          >
            <el-option label="在队" value="ACTIVE" />
            <el-option label="离队" value="INACTIVE" />
          </el-select>
        </el-form-item>
        <el-form-item label="账号状态">
          <el-select
            v-model="searchForm.hasAccount"
            aria-label="账号状态"
            placeholder="全部账号"
            clearable
          >
            <el-option label="已开通" value="true" />
            <el-option label="未开通" value="false" />
          </el-select>
        </el-form-item>
      </SrvfFilterBar>
    </template>
    <template #buttons>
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
    <template #name="{ row }">
      <router-link
        v-slot="{ href }"
        :to="{ name: 'SrvfMemberCockpit', params: { id: row.id } }"
        custom
      >
        <a
          class="member-name"
          :href="href"
          @click="openMemberLink($event, row)"
        >
          {{
            visibleMemberName(row) ||
            row.label?.trim() ||
            row.memberNo?.trim() ||
            "队员档案"
          }}
        </a>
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
.member-name {
  color: var(--srvf-navy);
}

.member-name:hover,
.member-name:focus-visible {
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
</style>
