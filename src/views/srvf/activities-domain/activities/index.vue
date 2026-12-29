<script setup lang="ts">
import { onMounted } from "vue";
import { isPendingCompletion, settlementRoute } from "./utils/closeout";
import { canReadSettlement } from "./utils/progress";
import { RouterLink, useRoute } from "vue-router";
import { useActivities } from "./utils/hook";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";

import type { ActivityItem } from "@/api/srvf-activity";
import EditPen from "~icons/ep/edit-pen";
import { SrvfFilterBar, SrvfListPage } from "@/srvf-kit";
import SimpleEntry from "./simple/entry.vue";

defineOptions({
  name: "SrvfActivities"
});

const route = useRoute();
const quickCreate =
  route.query.create === "1" &&
  !window.history.state?.srvfActivityCreateConsumed;
const phaseLabels: Record<string, string> = {
  upcoming: "未开始",
  ongoing: "进行中",
  ended: "已结束"
};

const {
  canEdit,
  canDelete,
  canPublish,
  canCancel,
  canComplete,
  progress,
  stateBlocked,
  stateTip,
  loading,
  columns,
  dataList,
  pagination,
  statusMeta,
  initiatedByMe,
  nameDraft,
  statusCode,
  statusOptions,
  restricted,
  pendingCompletion,
  loadFailed,
  retryFailedLoad,
  submitName,
  clearFilters,
  onSearch,
  onFilterChange,
  editActivity,
  openCockpit,
  handleDelete,
  handlePublish,
  handleComplete,
  handleCancel,
  handleSizeChange,
  handleCurrentChange
} = useActivities();

function completionBlocked(row: ActivityItem) {
  return (
    !progress.value[row.id] ||
    progress.value[row.id].blocked ||
    stateBlocked(row.id, "activity.complete.record")
  );
}

function showPublish(row: ActivityItem) {
  return canPublish && row.statusCode === "draft";
}

function showComplete(row: ActivityItem) {
  return canComplete && isPendingCompletion(row);
}

function showCancel(row: ActivityItem) {
  return canCancel && row.statusCode !== "cancelled";
}

function handleActivityAction(command: unknown, row: ActivityItem) {
  switch (command) {
    case "publish":
      if (showPublish(row) && !stateBlocked(row.id, "activity.publish.record"))
        handlePublish(row);
      break;
    case "cancel":
      if (showCancel(row) && !stateBlocked(row.id, "activity.cancel.record"))
        handleCancel(row);
      break;
    case "delete":
      if (canDelete) handleDelete(row);
      break;
  }
}

onMounted(() => {
  if (quickCreate) {
    window.history.replaceState(
      { ...window.history.state, srvfActivityCreateConsumed: true },
      ""
    );
  }
  onSearch();
});
</script>

<template>
  <SrvfListPage
    flow-on-narrow
    :compact-empty="!pendingCompletion"
    content-align="left"
    :can-read="true"
    :title="pendingCompletion ? '待完结活动' : '活动列表'"
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    empty-action="查看活动"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #filters>
      <SrvfFilterBar
        :secondary-active="initiatedByMe"
        @apply="submitName"
        @reset="clearFilters"
      >
        <el-form-item label="活动名称">
          <el-input
            v-model="nameDraft"
            aria-label="活动名称"
            placeholder="输入活动名称"
            maxlength="200"
          />
        </el-form-item>
        <el-form-item label="业务状态">
          <el-select
            v-model="statusCode"
            aria-label="业务状态"
            placeholder="全部可见状态"
            :disabled="restricted || pendingCompletion"
            @change="onFilterChange"
          >
            <el-option label="全部可见状态" value="" />
            <el-option
              v-for="option in statusOptions"
              :key="option.code"
              :label="option.text"
              :value="option.code"
            />
          </el-select>
        </el-form-item>
        <template #secondary>
          <el-form-item label="发起范围">
            <el-checkbox v-model="initiatedByMe" @change="onFilterChange">
              我发起的
            </el-checkbox>
          </el-form-item>
          <small v-if="restricted" class="text-(--el-text-color-secondary)"
            >当前角色可查看已发布和已完结活动。</small
          >
        </template>
      </SrvfFilterBar>
    </template>
    <template #banner>
      <el-alert
        v-if="pendingCompletion"
        class="mb-2"
        title="工作台统计全队待完结活动，这里只列出你有权查看的活动。涉及考勤的活动需先完成结算入账。"
        type="info"
        :closable="false"
      />
      <SimpleEntry
        v-if="!pendingCompletion"
        :quick-create="quickCreate"
        @review-changed="onSearch"
      />
    </template>
    <template #buttons>
      <el-button
        :tag="RouterLink"
        :to="{
          path: route.path,
          query: pendingCompletion
            ? { statusCode: 'published' }
            : { statusCode: 'published', phase: 'ended' }
        }"
      >
        {{ pendingCompletion ? "查看全部已发布活动" : "待完结活动" }}
      </el-button>
    </template>
    <template #empty>
      <div v-if="loadFailed" role="alert">
        加载活动列表失败
        <el-button link type="primary" @click="retryFailedLoad">重试</el-button>
      </div>
      <span v-else-if="!loading">
        {{
          pendingCompletion ? "没有符合条件的待完结活动" : "没有符合条件的活动"
        }}
      </span>
    </template>
    <template #statusCode="{ row }">
      <el-tag :type="statusMeta(row.statusCode).type">
        {{ statusMeta(row.statusCode).text }}
      </el-tag>
      <div v-if="row.statusCode === 'published'" class="mt-1">
        {{ phaseLabels[row.phase] }}
      </div>
      <div
        v-if="row.statusCode === 'draft' || isPendingCompletion(row)"
        class="mt-1 text-sm"
      >
        {{ progress[row.id]?.label ?? "读取中…" }}
      </div>
      <RouterLink
        v-if="isPendingCompletion(row) && canReadSettlement()"
        class="srvf-list-link"
        :to="settlementRoute(row.id)"
        >去结算审核</RouterLink
      >
    </template>
    <template #isPublicRegistration="{ row }">
      <el-tag :type="row.isPublicRegistration ? 'success' : 'info'">
        {{ row.isPublicRegistration ? "公开" : "非公开" }}
      </el-tag>
    </template>
    <template #detailEntry="{ row, size }">
      <div class="flex items-center gap-2">
        <img
          v-if="row.coverImageUrl"
          :src="row.coverImageUrl"
          alt=""
          class="h-9 w-12 shrink-0 rounded object-cover"
          loading="lazy"
        />
        <el-button
          link
          type="primary"
          class="activity-name srvf-list-link"
          :size="size"
          @click="openCockpit(row)"
        >
          {{ row.title }}
        </el-button>
      </div>
    </template>
    <template #operation="{ row, size }">
      <el-button
        v-if="canEdit(row)"
        class="reset-margin"
        link
        :size="size"
        :icon="useRenderIcon(EditPen)"
        @click="editActivity(row)"
      >
        编辑
      </el-button>
      <el-button
        v-if="showComplete(row)"
        class="mx-2!"
        type="success"
        plain
        size="small"
        :disabled="completionBlocked(row)"
        :title="
          stateTip(row.id, 'activity.complete.record') ||
          (progress[row.id]?.blocked ? '请先完成结算入账' : '')
        "
        @click="!completionBlocked(row) && handleComplete(row)"
        >完结</el-button
      >
      <el-dropdown
        v-if="showPublish(row) || showCancel(row) || canDelete"
        trigger="click"
        @command="command => handleActivityAction(command, row)"
      >
        <el-button link :size="size" :aria-label="`更多操作 ${row.title}`">
          更多
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item
              v-if="showPublish(row)"
              command="publish"
              :disabled="stateBlocked(row.id, 'activity.publish.record')"
            >
              <span class="activity-menu-item">
                发布
                <small v-if="stateBlocked(row.id, 'activity.publish.record')">
                  {{ stateTip(row.id, "activity.publish.record") }}
                </small>
              </span>
            </el-dropdown-item>
            <el-dropdown-item
              v-if="showCancel(row)"
              :divided="showPublish(row)"
              command="cancel"
              :disabled="stateBlocked(row.id, 'activity.cancel.record')"
            >
              <span
                class="activity-menu-item"
                :class="{
                  'activity-menu-danger': !stateBlocked(
                    row.id,
                    'activity.cancel.record'
                  )
                }"
              >
                取消这场活动
                <small v-if="stateBlocked(row.id, 'activity.cancel.record')">
                  {{ stateTip(row.id, "activity.cancel.record") }}
                </small>
              </span>
            </el-dropdown-item>
            <el-dropdown-item
              v-if="canDelete"
              :divided="!showCancel(row) && showPublish(row)"
              command="delete"
            >
              <span class="activity-menu-danger">删除</span>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </template>
  </SrvfListPage>
</template>

<style scoped>
.activity-name {
  max-width: 100%;
  height: auto;
  overflow-wrap: anywhere;
  white-space: normal;
}

.activity-menu-item {
  display: grid;
  max-width: min(220px, 72vw);
  white-space: normal;
}

.activity-menu-item small {
  color: var(--el-text-color-secondary);
}

.activity-menu-danger {
  color: var(--el-color-danger);
}
</style>
