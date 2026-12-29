<script setup lang="ts">
import { friendlyText } from "@/api/srvf-error";
import { computed, onMounted } from "vue";
import { useRoles } from "./utils/hook";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { isProtectedRole } from "@/api/srvf-role";
import { globalAllowed } from "@/views/srvf/menu-access";

import Refresh from "~icons/ri/refresh-line";
import AddFill from "~icons/ri/add-circle-line";
import ArrowDown from "~icons/ep/arrow-down";
import { SrvfListPage } from "@/srvf-kit";

// 仅说明内置角色的用途，当前可用权限仍由权限清单和绑定范围决定。
const builtInPurpose = new Map([
  ["ops-admin", "维护系统设置、组织配置和账号授权。"],
  ["biz-admin", "办理日常队务，活动审批按具体职责授权。"],
  ["member", "查看活动和使用本人相关的附件。"],
  ["org-admin", "办理任职组织内的日常队务。"],
  ["org-readonly", "查看任职组织内可见的队务资料。"],
  ["group-manager", "管理本组资料，并查看本组报名和考勤。"],
  ["group-readonly", "查看本组可见的队务资料。"],
  ["org-supervisor", "查看分管范围内的队员、证书、报名和考勤。"],
  ["attendance-final-reviewer", "查看授权范围内的考勤，办理结算终审。"],
  ["activity-publish-reviewer", "审核授权范围内的活动发布申请。"],
  ["activity-cross-org-initiator", "发起授权范围内的跨组织活动。"],
  ["attendance-first-reviewer", "查看授权范围内的考勤，办理结算一审。"],
  ["activity-owner", "按活动分工处理筹备、报名、考勤和结算。"],
  ["activity-registration-collaborator", "按活动分工协助处理报名。"],
  ["activity-attendance-collaborator", "按活动分工协助处理考勤和结算。"]
]);

defineOptions({
  name: "SrvfRbac"
});

const {
  canRead,
  refreshingPermissions,
  canCreate,
  canUpdate,
  canDelete,
  loading,
  columns,
  dataList,
  pagination,
  onSearch,
  refreshCurrentPermissions,
  handleSizeChange,
  handleCurrentChange,
  openDialog,
  handleDelete,
  openPermissionsDrawer
} = useRoles();

const canReadBindings = computed(() =>
  globalAllowed("role-binding.read.record")
);

onMounted(() => {
  onSearch();
});
</script>

<template>
  <SrvfListPage
    :can-read="canRead"
    title="角色权限"
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    empty-action="查看角色"
    empty-code="rbac.role.read"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #buttons>
      <router-link
        v-if="canReadBindings"
        class="role-bindings-link"
        to="/srvf/org-hr/role-bindings"
      >
        人员授权
      </router-link>
      <el-button
        v-if="canCreate"
        type="primary"
        :icon="useRenderIcon(AddFill)"
        @click="openDialog('新建')"
      >
        新建角色
      </el-button>
      <el-tooltip
        content="当你的权限刚有调整时，可重新读取当前登录账号的权限。"
      >
        <el-button
          :loading="refreshingPermissions"
          :icon="useRenderIcon(Refresh)"
          @click="refreshCurrentPermissions"
        >
          重新读取我的权限
        </el-button>
      </el-tooltip>
    </template>
    <template #purpose="{ row }">
      <template v-if="isProtectedRole(row.code)">
        <span>{{ builtInPurpose.get(row.code) || "系统内置角色" }}</span>
      </template>
      <span v-else>{{
        friendlyText(row.description, "该角色暂无中文说明")
      }}</span>
      <details class="role-notes">
        <summary>技术详情（仅排查用）</summary>
        <p>角色标识：{{ row.code }}</p>
        <p v-if="row.description">原始说明：{{ row.description }}</p>
      </details>
    </template>
    <template #operation="{ row, size }">
      <el-button
        class="reset-margin"
        link
        :size="size"
        @click="openPermissionsDrawer(row)"
      >
        查看权限
      </el-button>
      <el-dropdown
        v-if="canUpdate || (canDelete && !isProtectedRole(row.code))"
        trigger="click"
        class="role-menu"
      >
        <el-button
          link
          :size="size"
          :aria-label="`${row.displayName}的更多操作`"
        >
          更多
          <el-icon class="el-icon--right"><ArrowDown /></el-icon>
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item v-if="canUpdate" @click="openDialog('编辑', row)">
              编辑角色资料
            </el-dropdown-item>
            <el-dropdown-item
              v-if="canDelete && !isProtectedRole(row.code)"
              @click="handleDelete(row)"
            >
              <span class="role-delete">删除角色</span>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </template>
  </SrvfListPage>
</template>

<style scoped>
.role-bindings-link {
  margin-right: 12px;
  color: var(--el-text-color-regular);
}

.role-bindings-link:hover {
  text-decoration: underline;
}

.role-notes {
  color: var(--el-text-color-secondary);
}

.role-notes summary {
  cursor: pointer;
}

.role-notes p {
  margin: 4px 0;
  overflow-wrap: anywhere;
}

.role-menu {
  margin-left: 8px;
  vertical-align: middle;
}

.role-delete {
  color: var(--el-color-danger);
}
</style>
