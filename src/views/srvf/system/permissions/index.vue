<script setup lang="ts">
import { onMounted } from "vue";
import { usePermissions } from "./utils/hook";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { SrvfListPage } from "@/srvf-kit";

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
    title="权限点管理"
    intro="系统权限的最小单元（技术配置页）：一般由系统管理员维护，日常无需改动。"
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    flow-on-narrow
    empty-action="查看权限点"
    empty-code="rbac.permission.read"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #banner>
      <p class="mb-2">权限点随系统版本发布，不能在这里新建。内置权限点只读。</p>
      <div v-if="catalogFailed" class="mb-2" role="status">
        官方中文目录暂不可用，仍可查看原权限码和描述。
        <el-button link type="primary" @click="loadCatalog">重试目录</el-button>
      </div>
      <el-form :inline="true" :model="filterForm" class="mb-2">
        <el-form-item label="模块">
          <el-input
            v-model="filterForm.module"
            clearable
            placeholder="精确匹配，如 attachment"
            class="w-50!"
            @keyup.enter="handleFilterSearch"
            @clear="handleFilterSearch"
          />
        </el-form-item>
        <el-form-item label="资源类型">
          <el-input
            v-model="filterForm.resourceType"
            clearable
            placeholder="精确匹配，如 cert"
            class="w-50!"
            @keyup.enter="handleFilterSearch"
            @clear="handleFilterSearch"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleFilterSearch">搜索</el-button>
          <el-button @click="handleFilterReset">重置</el-button>
        </el-form-item>
      </el-form>
    </template>
    <template #permission="{ row }">
      <div class="permission-label">
        <template v-if="catalogLabels?.has(row.code)">
          <strong>{{ catalogLabels.get(row.code)?.displayName }}</strong>
          <span>{{ catalogLabels.get(row.code)?.businessDescription }}</span>
        </template>
        <span v-else-if="catalogLabels" class="permission-meta">
          官方目录未收录
        </span>
        <code class="permission-meta">{{ row.code }}</code>
        <span v-if="row.description" class="permission-meta">
          原描述：{{ row.description }}
        </span>
      </div>
    </template>
    <template #operation="{ row, size }">
      <span v-if="row.isSeedPermission === true">内置，只读</span>
      <span v-else-if="row.isSeedPermission !== false"
        >保护状态未知，暂不可操作</span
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
