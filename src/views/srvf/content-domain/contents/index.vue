<script setup lang="ts">
import { globalAllowed } from "@/views/srvf/menu-access";
import { onMounted } from "vue";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { useContents } from "./utils/hook";

import AddFill from "~icons/ri/add-circle-line";
import { SrvfFilterBar, SrvfListPage, SrvfStatusTag } from "@/srvf-kit";
import { CONTENT_STATUS_LABEL, CONTENT_STATUS_TAG } from "@/api/srvf-content";

defineOptions({
  name: "SrvfContents"
});

const {
  canRead,
  canCreate,
  canUpdate,
  canEdit,
  canDelete,
  canPublish,
  loading,
  loadFailed,
  retryFailedLoad,
  statusFilter,
  statusOptions,
  keyword,
  columns,
  dataList,
  pagination,
  onSearch,
  onFilterChange,
  clearFilters,
  openDialog,
  runStateAction,
  handleDelete,
  openMedia,
  handleSizeChange,
  handleCurrentChange
} = useContents(globalAllowed);

onMounted(() => {
  onSearch();
});
</script>

<template>
  <div v-if="!canRead">
    <el-empty
      description="当前账号暂无查看权限，请联系管理员核对。"
    /><RouterLink to="/welcome">返回首页</RouterLink>
  </div>
  <div v-else-if="loadFailed" role="alert">
    列表读取失败。<el-button @click="retryFailedLoad()">重新加载</el-button>
  </div>
  <SrvfListPage
    v-else
    :can-read="canRead"
    title="内容发布"
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    flow-on-narrow
    compact-empty
    content-align="left"
    empty-action="查看内容"
    empty-code="content.read.record"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #filters>
      <SrvfFilterBar
        :loading="loading"
        @apply="onFilterChange"
        @reset="clearFilters"
      >
        <el-form-item label="关键词">
          <el-input v-model="keyword" placeholder="标题或正文" clearable />
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="statusFilter" placeholder="全部状态">
            <el-option
              v-for="opt in statusOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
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
        新建内容
      </el-button>
    </template>
    <template #title="{ row }">
      <el-button
        v-if="canEdit(row)"
        link
        type="primary"
        class="content-title srvf-list-link"
        @click="openDialog('编辑', row)"
      >
        {{ row.title }}
      </el-button>
      <span v-else>{{ row.title }}</span>
    </template>
    <template #statusCode="{ row }">
      <SrvfStatusTag
        :value="row.statusCode"
        :label-dict="CONTENT_STATUS_LABEL"
        :tag-dict="CONTENT_STATUS_TAG"
      />
    </template>
    <template #operation="{ row, size }">
      <el-button
        v-if="canEdit(row)"
        class="reset-margin"
        link
        :size="size"
        @click="openDialog('编辑', row)"
      >
        编辑
      </el-button>
      <el-button
        v-if="canPublish && row.statusCode === 'draft'"
        class="reset-margin"
        link
        type="primary"
        :size="size"
        @click="runStateAction(row, 'publish')"
      >
        发布
      </el-button>
      <el-button
        v-if="canRead && row.statusCode === 'archived'"
        link
        :size="size"
        @click="openMedia(row)"
      >
        查看封面和附件
      </el-button>
      <el-dropdown
        v-if="
          (canUpdate && row.statusCode !== 'archived') ||
          canDelete ||
          (canPublish && row.statusCode === 'published')
        "
        trigger="click"
        class="ml-2"
      >
        <el-button link :size="size" :aria-label="`更多操作：${row.title}`">
          更多
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item
              v-if="canUpdate && row.statusCode !== 'archived'"
              @click="openMedia(row)"
            >
              封面和附件
            </el-dropdown-item>
            <template v-if="canPublish && row.statusCode === 'published'">
              <el-dropdown-item @click="runStateAction(row, 'unpublish')">
                撤回
              </el-dropdown-item>
              <el-dropdown-item @click="runStateAction(row, 'archive')">
                归档
              </el-dropdown-item>
            </template>
            <el-dropdown-item
              v-if="canDelete"
              :divided="
                (canUpdate && row.statusCode !== 'archived') ||
                (canPublish && row.statusCode === 'published')
              "
              class="list-destructive"
              @click="handleDelete(row)"
            >
              删除
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </template>
  </SrvfListPage>
</template>

<style scoped>
.content-title {
  max-width: 100%;
  height: auto;
  text-align: left;
  overflow-wrap: anywhere;
  white-space: normal;
}

.list-destructive {
  color: var(--el-color-danger);
}
</style>
