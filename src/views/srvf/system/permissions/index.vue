<script setup lang="ts">
import { onMounted } from "vue";
import { permissionModules, permissionResources } from "./utils/filter-choices";
import { usePermissions } from "./utils/hook";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { SrvfFilterBar, SrvfListPage } from "@/srvf-kit";

import EditPen from "~icons/ep/edit-pen";
import Delete from "~icons/ep/delete";

defineOptions({
  name: "SrvfPermissions"
});

const {
  canRead,
  canUpdate,
  canDelete,
  loading,
  columns,
  dataList,
  pagination,
  filterForm,
  catalogLabels,
  catalogLoading,
  catalogFailed,
  loadCatalog,
  onSearch,
  handleFilterReset,
  handleFilterSearch,
  handleSizeChange,
  handleCurrentChange,
  openDialog,
  handleDelete
} = usePermissions();

onMounted(() => {
  onSearch();
  loadCatalog();
});
</script>

<template>
  <SrvfListPage
    :can-read="canRead"
    title="权限管理"
    intro="查看各项权限能做什么。需要给账号授权时，请到角色管理中设置。"
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    flow-on-narrow
    empty-action="查看权限"
    empty-code="rbac.permission.read"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #filters>
      <SrvfFilterBar
        :loading="loading"
        @apply="handleFilterSearch"
        @reset="handleFilterReset"
      >
        <el-form-item label="功能模块">
          <el-autocomplete
            v-model="filterForm.module"
            :fetch-suggestions="permissionModules.suggest"
            clearable
            placeholder="选择或搜索功能模块"
            @clear="handleFilterSearch"
          />
        </el-form-item>
        <el-form-item label="记录类型">
          <el-autocomplete
            v-model="filterForm.resourceType"
            :fetch-suggestions="permissionResources.suggest"
            clearable
            placeholder="选择或搜索记录类型"
            @clear="handleFilterSearch"
          />
        </el-form-item>
      </SrvfFilterBar>
    </template>
    <template #banner>
      <p class="mb-2">系统自带的权限只能查看，不能在这里新建。</p>
      <el-alert
        v-if="catalogFailed"
        class="mb-2"
        type="warning"
        show-icon
        :closable="false"
        title="暂时无法读取权限名称和说明，请重试。"
        role="status"
      >
        <el-button link type="primary" @click="loadCatalog">重试目录</el-button>
      </el-alert>
    </template>
    <template #permission="{ row }">
      <div class="permission-label">
        <template v-if="catalogLabels?.has(row.code)">
          <strong>{{ catalogLabels.get(row.code)?.displayName }}</strong>
          <span>{{ catalogLabels.get(row.code)?.businessDescription }}</span>
        </template>
        <span v-else>{{
          catalogLoading ? "正在读取权限名称…" : "权限名称暂不可用"
        }}</span>
        <details class="permission-meta">
          <summary>技术详情（仅排查用）</summary>
          <code>{{ row.code }}</code>
          <p>
            模块：{{ row.module }} · 动作：{{ row.action }} · 记录类型：{{
              row.resourceType
            }}
          </p>
          <p v-if="row.description">原描述：{{ row.description }}</p>
        </details>
      </div>
    </template>
    <template #operation="{ row, size }">
      <span v-if="row.isSeedPermission === true">系统自带，只能查看</span>
      <span v-else-if="row.isSeedPermission !== false"
        >暂时无法确认能否修改，请刷新后查看</span
      >
      <el-button
        v-if="canUpdate && row.isSeedPermission === false"
        class="reset-margin"
        link
        :size="size"
        :icon="useRenderIcon(EditPen)"
        @click="openDialog(row)"
      >
        编辑
      </el-button>
      <el-button
        v-if="canDelete && row.isSeedPermission === false"
        class="reset-margin"
        link
        type="danger"
        :size="size"
        :icon="useRenderIcon(Delete)"
        @click="handleDelete(row)"
      >
        删除
      </el-button>
    </template>
  </SrvfListPage>
</template>

<style scoped>
.permission-label {
  display: grid;
  gap: 2px;
  padding-block: 4px;
  overflow-wrap: anywhere;
}

.permission-meta {
  color: var(--el-text-color-secondary);
}
</style>
