<script setup lang="ts">
import { h, onMounted } from "vue";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { addDrawer } from "@/components/ReDrawer";
import { SrvfListPage, SrvfStatusTag } from "@/srvf-kit";
import {
  BINDING_STATUS_LABEL,
  BINDING_STATUS_TAG
} from "@/api/srvf-role-binding";
import { globalAllowed } from "@/views/srvf/menu-access";
import { useUserStoreHook } from "@/store/modules/user";
import { hasPerms } from "@/utils/auth";
import { useRoleBindings } from "./utils/hook";
import AuthzExplainDrawer from "./authz-explain-drawer.vue";

import EditPen from "~icons/ep/edit-pen";
import AddFill from "~icons/ri/add-circle-line";
import Delete from "~icons/ep/delete";
import Guide from "~icons/ri/compass-3-line";

defineOptions({
  name: "SrvfRoleBindings"
});

/** 权限诊断入口（蓝图 §7：诊断是排查工具,入口放本页） */
const canExplain = globalAllowed("authz.explain.decision");
const canOpenAccounts =
  globalAllowed("user.read.account") &&
  useUserStoreHook().roles.some(
    role => role === "ADMIN" || role === "SUPER_ADMIN"
  );
function openExplain() {
  addDrawer({
    title: "权限诊断",
    size: "620px",
    hideFooter: true,
    contentRenderer: () => h(AuthzExplainDrawer)
  });
}

const {
  canRead,
  canCreate,
  canUpdate,
  canDelete,
  loading,
  loadFailed,
  principalTypeFilter,
  principalTypeOptions,
  scopeTypeFilter,
  scopeTypeOptions,
  statusFilter,
  statusOptions,
  includeExpired,
  keyword,
  principalLabel,
  principalLocked,
  clearPrincipalFilter,
  columns,
  dataList,
  pagination,
  bindingScopeLabel,
  isScopeActionBlocked,
  organizationActionNotice,
  sessionChanged,
  onSearch,
  retryFailedLoad,
  onFilterChange,
  openCreateDialog,
  openEditDialog,
  handleToggleSuspend,
  effectiveMeta,
  canResume,
  handleDelete,
  handleSizeChange,
  handleCurrentChange
} = useRoleBindings();

function reloadAfterSessionChange() {
  window.location.reload();
}

onMounted(() => {
  onSearch();
});
</script>

<template>
  <div v-if="sessionChanged" class="main">
    <el-alert type="warning" :closable="false" show-icon>
      <template #title>
        <span>登录状态已在其他页面发生变化，请重新加载后继续。</span>
        <el-button link type="primary" @click="reloadAfterSessionChange">
          重新加载
        </el-button>
      </template>
    </el-alert>
  </div>
  <SrvfListPage
    v-else
    :can-read="canRead"
    title="角色授权"
    intro="日常任命和授予全队角色，请从队员档案或系统账号打开「权限与职务」。在这里管理指定组织、活动或任职的授权范围。"
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    empty-action="查看角色授权"
    empty-code="role-binding.read.record"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #banner>
      <div
        v-if="hasPerms('member.read.record') || canOpenAccounts"
        class="flex flex-wrap gap-3 mb-2"
      >
        <span>打开「权限与职务」</span>
        <RouterLink
          v-if="hasPerms('member.read.record')"
          class="srvf-list-link"
          to="/srvf/members-domain/members"
          >从队员档案进入</RouterLink
        >
        <RouterLink
          v-if="canOpenAccounts"
          class="srvf-list-link"
          to="/srvf/system/users"
          >从系统账号进入</RouterLink
        >
      </div>
      <el-alert
        v-if="loadFailed"
        type="error"
        :closable="false"
        show-icon
        class="mb-2"
      >
        <template #title>
          <span>第 {{ pagination.currentPage }} 页加载失败。</span>
          <el-button link type="primary" @click="retryFailedLoad">
            重试本页
          </el-button>
        </template>
      </el-alert>
      <el-alert
        v-if="principalLocked"
        type="warning"
        :closable="false"
        show-icon
        class="mb-2"
      >
        <template #title>
          <span>正在查看「{{ principalLabel }}」的授权记录</span>
          <el-button link type="primary" @click="clearPrincipalFilter">
            清除筛选，查看全部
          </el-button>
        </template>
      </el-alert>
    </template>
    <template #buttons>
      <el-input
        v-model="keyword"
        class="w-40! mr-2!"
        placeholder="搜授权对象（回车）"
        aria-label="搜授权对象（回车）"
        clearable
        @keyup.enter="onFilterChange"
        @clear="onFilterChange"
      />
      <el-select
        v-model="principalTypeFilter"
        :disabled="principalLocked"
        class="w-32! mr-2!"
        placeholder="对象类型"
        aria-label="对象类型"
        @change="onFilterChange"
      >
        <el-option
          v-for="opt in principalTypeOptions"
          :key="opt.value"
          :label="opt.label"
          :value="opt.value"
        />
      </el-select>
      <el-select
        v-model="scopeTypeFilter"
        class="w-32! mr-2!"
        placeholder="生效范围"
        aria-label="生效范围"
        @change="onFilterChange"
      >
        <el-option
          v-for="opt in scopeTypeOptions"
          :key="opt.value"
          :label="opt.label"
          :value="opt.value"
        />
      </el-select>
      <el-select
        v-model="statusFilter"
        class="w-28! mr-2!"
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
      <el-checkbox
        v-model="includeExpired"
        class="mr-2!"
        @change="onFilterChange"
      >
        含历史
      </el-checkbox>
      <el-button
        v-if="canExplain"
        :icon="useRenderIcon(Guide)"
        @click="openExplain"
      >
        权限诊断
      </el-button>
      <el-button
        v-if="canCreate"
        type="primary"
        :icon="useRenderIcon(AddFill)"
        @click="openCreateDialog()"
      >
        新增授权
      </el-button>
    </template>
    <template #scopeType="{ row }">
      <span>{{ bindingScopeLabel(row) }}</span>
      <details>
        <summary>技术详情（仅排查用）</summary>
        <p>授权记录编号：{{ row.id }}</p>
        <p v-if="row.principalId">授权对象编号：{{ row.principalId }}</p>
        <p v-if="row.scopeOrgId">组织标识：{{ row.scopeOrgId }}</p>
        <p v-if="row.scopeActivityId">活动编号：{{ row.scopeActivityId }}</p>
        <p v-if="row.scopeResourceId">记录编号：{{ row.scopeResourceId }}</p>
      </details>
      <div v-if="organizationActionNotice(row)">
        {{ organizationActionNotice(row) }}
      </div>
    </template>
    <template #status="{ row }">
      <SrvfStatusTag
        :value="row.status"
        :label-dict="BINDING_STATUS_LABEL"
        :tag-dict="BINDING_STATUS_TAG"
      />
    </template>
    <template #effectiveState="{ row }">
      <template v-if="effectiveMeta(row).meta">
        <el-tag :type="effectiveMeta(row).meta.type">
          {{ effectiveMeta(row).meta.text }}
        </el-tag>
      </template>
      <el-tag v-else type="success">生效中</el-tag>
    </template>
    <template #operation="{ row, size }">
      <el-button
        v-if="canUpdate"
        class="reset-margin"
        link
        :size="size"
        :icon="useRenderIcon(EditPen)"
        :disabled="isScopeActionBlocked(row)"
        @click="openEditDialog(row)"
      >
        备注
      </el-button>
      <!--
        范围已失效的绑定不给「恢复」：它指向的组织已停用/已删，恢复了照样不产生权限。
        置灰并说明，比让人点一次以为修好了要诚实。
      -->
      <el-tooltip
        v-if="canUpdate && row.status === 'SUSPENDED' && !canResume(row)"
        content="所属组织已停用或删除。请先恢复组织，或重新选择有效的组织授权。"
        placement="top"
      >
        <span>
          <el-button
            class="reset-margin"
            link
            type="success"
            disabled
            :size="size"
          >
            恢复
          </el-button>
        </span>
      </el-tooltip>
      <el-button
        v-else-if="canUpdate && row.status !== 'ENDED'"
        class="reset-margin"
        link
        :type="row.status === 'SUSPENDED' ? 'success' : 'warning'"
        :size="size"
        :disabled="isScopeActionBlocked(row)"
        @click="handleToggleSuspend(row)"
      >
        {{ row.status === "SUSPENDED" ? "恢复" : "暂停" }}
      </el-button>
      <el-button
        v-if="canDelete && row.status !== 'ENDED'"
        class="reset-margin"
        link
        type="danger"
        :size="size"
        :icon="useRenderIcon(Delete)"
        :disabled="isScopeActionBlocked(row)"
        @click="handleDelete(row)"
      >
        收回
      </el-button>
    </template>
  </SrvfListPage>
</template>
