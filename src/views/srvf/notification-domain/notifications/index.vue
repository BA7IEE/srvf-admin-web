<script setup lang="ts">
import { onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { useNotifications } from "./utils/hook";

import AddFill from "~icons/ri/add-circle-line";
import { SrvfFilterBar, SrvfListPage, SrvfStatusTag } from "@/srvf-kit";
import {
  NOTIFICATION_STATUS_LABEL,
  NOTIFICATION_STATUS_TAG,
  type NotificationListItem
} from "@/api/srvf-notification";

defineOptions({
  name: "SrvfNotifications"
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
  canPublish,
  canSendSms,
  loading,
  statusFilter,
  statusOptions,
  typeFilter,
  typeOptions,
  columns,
  dataList,
  pagination,
  ensureTypeOptions,
  onSearch,
  onFilterChange,
  clearFilters,
  openDialog,
  runStateAction,
  openSendSms,
  handleDelete,
  handleSizeChange,
  handleCurrentChange
} = useNotifications();

function canSendRowSms(row: NotificationListItem) {
  return (
    canSendSms &&
    row.statusCode === "published" &&
    row.channels?.includes("sms")
  );
}

function canManagePublished(row: NotificationListItem) {
  return (canPublish && row.statusCode === "published") || canSendRowSms(row);
}

onMounted(() => {
  consumeQuickCreate();
  onSearch();
  ensureTypeOptions();
});
</script>

<template>
  <SrvfListPage
    :can-read="canRead"
    title="通知管理"
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    flow-on-narrow
    compact-empty
    content-align="left"
    empty-action="查看通知"
    empty-code="notification.read.record"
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
        <el-form-item label="类型">
          <el-select
            v-model="typeFilter"
            placeholder="全部类型"
            aria-label="全部类型"
            :value-on-clear="''"
            clearable
          >
            <el-option
              v-for="opt in typeOptions"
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
        新建通知
      </el-button>
    </template>
    <template #title="{ row }">
      <el-button
        v-if="canUpdate && row.statusCode !== 'archived'"
        class="notification-title srvf-list-link"
        link
        type="primary"
        @click="openDialog('编辑', row)"
      >
        {{ row.title }}
      </el-button>
      <span v-else>{{ row.title }}</span>
    </template>
    <template #statusCode="{ row }">
      <SrvfStatusTag
        :value="row.statusCode"
        :label-dict="NOTIFICATION_STATUS_LABEL"
        :tag-dict="NOTIFICATION_STATUS_TAG"
      />
    </template>
    <template #operation="{ row, size }">
      <el-button
        v-if="canPublish && row.statusCode === 'draft'"
        link
        :size="size"
        class="notification-publish"
        @click="runStateAction(row, 'publish')"
      >
        发布
      </el-button>
      <el-dropdown
        v-if="canDelete || canManagePublished(row)"
        trigger="click"
        class="ml-2"
      >
        <el-button link :size="size" :aria-label="`更多操作：${row.title}`">
          更多
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <template v-if="canPublish && row.statusCode === 'published'">
              <el-dropdown-item @click="runStateAction(row, 'unpublish')">
                撤回
              </el-dropdown-item>
              <el-dropdown-item @click="runStateAction(row, 'archive')">
                归档
              </el-dropdown-item>
            </template>
            <el-dropdown-item
              v-if="canSendRowSms(row)"
              @click="openSendSms(row)"
            >
              发送短信（按条计费）
            </el-dropdown-item>
            <el-dropdown-item
              v-if="canDelete"
              :divided="canManagePublished(row)"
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
.notification-title {
  max-width: 100%;
  height: auto;
  text-align: left;
  overflow-wrap: anywhere;
  white-space: normal;
}

.notification-publish {
  color: var(--srvf-navy);
}

/* 深色底上盾蓝只有 2.03:1，换成浅蓝（与设置中心一致） */
.dark .notification-publish {
  color: var(--srvf-navy-tint);
}

.list-destructive {
  color: var(--el-color-danger);
}
</style>
