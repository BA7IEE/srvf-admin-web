<script setup lang="ts">
import { ref, onMounted } from "vue";
import { useUserAccounts } from "./utils/hook";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";

import AddFill from "~icons/ri/add-circle-line";
import ArrowDown from "~icons/ep/arrow-down";
import { SrvfListPage } from "@/srvf-kit";
import GrantWizard from "@/views/srvf/components/grant-wizard.vue";
import { hasPerms } from "@/utils/auth";

defineOptions({
  name: "SrvfUsers"
});

/** 授权向导（任一授权类写码即可见;向导内部再按场景细分门控） */
const grantWizardVisible = ref(false);
const canOpenGrantWizard =
  hasPerms("position-assignment.create.record") ||
  hasPerms("role-binding.create.record") ||
  hasPerms("rbac.user-role.create");

const {
  canRead,
  canReadMember,
  canCreate,
  canUpdateAccount,
  canResetPassword,
  canUpdateStatus,
  canUpdateRole,
  canClearPhone,
  canClearWechat,
  canDelete,
  canRbacRoleManage,
  loading,
  columns,
  dataList,
  pagination,
  searchForm,
  roleMeta,
  onSearch,
  onFilterChange,
  linkedMemberLabel,
  goMemberProfile,
  goUserAuthz,
  openDialog,
  handleResetPassword,
  handleToggleStatus,
  openRoleDialog,
  handleClearPhone,
  handleClearWechat,
  handleDelete,
  handleSizeChange,
  handleCurrentChange,
  openRbacRolesDrawer
} = useUserAccounts();

const canMoreOps =
  canUpdateStatus ||
  canResetPassword ||
  canUpdateRole ||
  canRbacRoleManage ||
  canClearPhone ||
  canClearWechat ||
  canDelete;

onMounted(() => {
  onSearch();
});
</script>

<template>
  <div>
    <SrvfListPage
      :can-read="canRead"
      title="系统账号"
      :columns="columns"
      :loading="loading"
      :data-list="dataList"
      :pagination="pagination"
      empty-action="查看用户"
      empty-code="user.read.account"
      @refresh="onSearch"
      @page-size-change="handleSizeChange"
      @page-current-change="handleCurrentChange"
    >
      <template #buttons>
        <div class="account-filters">
          <div class="account-query">
            <el-input
              v-model="searchForm.q"
              aria-label="搜索账号"
              placeholder="用户名、昵称、邮箱或手机"
              clearable
              @keyup.enter="onFilterChange"
              @clear="onFilterChange"
            />
            <el-button @click="onFilterChange">搜索</el-button>
          </div>
          <el-select
            v-model="searchForm.role"
            aria-label="系统角色"
            placeholder="系统角色"
            clearable
            @change="onFilterChange"
          >
            <el-option label="超级管理员" value="SUPER_ADMIN" />
            <el-option label="管理员" value="ADMIN" />
            <el-option label="普通用户" value="USER" />
          </el-select>
          <el-select
            v-model="searchForm.status"
            aria-label="账号状态"
            placeholder="账号状态"
            clearable
            @change="onFilterChange"
          >
            <el-option label="正常" value="ACTIVE" />
            <el-option label="已停用" value="DISABLED" />
          </el-select>
        </div>
        <el-button
          v-if="canCreate"
          type="primary"
          :icon="useRenderIcon(AddFill)"
          @click="openDialog('新建')"
        >
          新建账号
        </el-button>
        <el-button v-if="canOpenGrantWizard" @click="grantWizardVisible = true">
          授权向导
        </el-button>
      </template>
      <template #role="{ row }">
        <el-tag :type="roleMeta(row.role).type">
          {{ roleMeta(row.role).text }}
        </el-tag>
      </template>
      <template #status="{ row }">
        <el-tag :type="row.status === 'ACTIVE' ? 'success' : 'danger'">
          {{ row.status === "ACTIVE" ? "正常" : "已停用" }}
        </el-tag>
      </template>
      <template #member="{ row }">
        <el-link
          v-if="canReadMember && row.memberId"
          class="linked-member"
          :href="`#/srvf/members-domain/members/${row.memberId}`"
          @click.prevent="goMemberProfile(row)"
        >
          {{ linkedMemberLabel(row) }}
        </el-link>
        <span v-else>{{ linkedMemberLabel(row) }}</span>
      </template>
      <template #operation="{ row, size }">
        <el-button
          v-if="canUpdateAccount"
          class="reset-margin"
          link
          :size="size"
          @click="openDialog('编辑', row)"
        >
          编辑
        </el-button>
        <el-dropdown v-if="canMoreOps" trigger="click" class="account-menu">
          <el-button
            link
            :size="size"
            :aria-label="`${row.username}的更多操作`"
          >
            更多
            <el-icon class="el-icon--right"><ArrowDown /></el-icon>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                v-if="canRbacRoleManage"
                @click="goUserAuthz(row)"
              >
                查看授权
              </el-dropdown-item>
              <el-dropdown-item
                v-if="canRbacRoleManage"
                @click="openRbacRolesDrawer(row)"
              >
                业务角色绑定
              </el-dropdown-item>
              <el-dropdown-item
                v-if="canUpdateRole"
                @click="openRoleDialog(row)"
              >
                修改系统角色
              </el-dropdown-item>
              <el-dropdown-item
                v-if="canUpdateStatus"
                @click="handleToggleStatus(row)"
              >
                {{ row.status === "ACTIVE" ? "停用账号" : "启用账号" }}
              </el-dropdown-item>
              <el-dropdown-item
                v-if="canResetPassword"
                @click="handleResetPassword(row)"
              >
                重置密码
              </el-dropdown-item>
              <el-dropdown-item
                v-if="canClearPhone"
                @click="handleClearPhone(row)"
              >
                清除手机绑定
              </el-dropdown-item>
              <el-dropdown-item
                v-if="canClearWechat"
                @click="handleClearWechat(row)"
              >
                清除微信绑定
              </el-dropdown-item>
              <el-dropdown-item
                v-if="canDelete"
                divided
                @click="handleDelete(row)"
              >
                <span class="account-delete">删除账号</span>
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </template>
    </SrvfListPage>

    <GrantWizard v-model="grantWizardVisible" />
  </div>
</template>

<style scoped>
.account-filters,
.account-query {
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 0;
}

.account-filters {
  flex-wrap: wrap;
  max-width: 100%;
  margin-right: 8px;
}

.account-query {
  width: 252px;
  max-width: 100%;
}

.account-filters > :deep(.el-select) {
  width: 112px;
}

@media (width <= 640px) {
  .account-filters {
    justify-content: flex-start;
    width: 100%;
    margin-right: 0;
  }
}

.linked-member {
  color: var(--el-text-color-regular);
}

.account-menu {
  margin-left: 8px;
  vertical-align: middle;
}

.account-delete {
  color: var(--el-color-danger);
}
</style>
