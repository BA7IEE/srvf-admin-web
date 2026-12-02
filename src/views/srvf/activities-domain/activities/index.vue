<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useRoute } from "vue-router";
import { useActivities } from "./utils/hook";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";

import Delete from "~icons/ep/delete";
import EditPen from "~icons/ep/edit-pen";
import { SrvfListPage } from "@/srvf-kit";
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
  canUpdate,
  canDelete,
  canPublish,
  canCancel,
  canComplete,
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
  openDialog,
  openCockpit,
  handleDelete,
  handlePublish,
  handleComplete,
  handleCancel,
  handleSizeChange,
  handleCurrentChange
} = useActivities();

const visibleActivities = computed(() =>
  pendingCompletion
    ? dataList.value.filter(
        row => row.statusCode === "published" && row.phase === "ended"
      )
    : dataList.value
);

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
    :can-read="true"
    :title="pendingCompletion ? '待完结活动' : '活动列表'"
    intro="先筹备本人的单场次活动；下方列表用于查看当前有权访问的活动。草稿可从本设备入口或已收藏的详情链接重新打开。"
    :columns="columns"
    :loading="loading"
    :data-list="visibleActivities"
    :pagination="pagination"
    empty-action="查看活动"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #banner>
      <el-alert
        v-if="pendingCompletion"
        class="mb-2"
        title="只显示当前页中已发布且已结束的活动。分页和总数按全部符合条件的已发布活动计算，本页无匹配时也可继续翻页。"
        type="info"
        :closable="false"
      />
      <SimpleEntry :quick-create="quickCreate" />
      <form
        class="mb-3 flex flex-wrap items-end gap-2"
        @submit.prevent="submitName"
      >
        <label class="flex flex-col gap-1">
          活动名称
          <el-input v-model="nameDraft" maxlength="200" />
        </label>
        <label class="flex flex-col gap-1">
          业务状态
          <el-select
            v-model="statusCode"
            aria-label="业务状态"
            placeholder="全部可见状态"
            class="w-36!"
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
        </label>
        <el-checkbox v-model="initiatedByMe" @change="onFilterChange">
          我发起的
        </el-checkbox>
        <div>
          <el-button native-type="submit" type="primary">查询</el-button>
          <el-button @click="clearFilters">清除筛选</el-button>
        </div>
      </form>
      <p v-if="restricted" class="mb-2">
        当前角色只能查看已发布和已完结活动，不能按业务状态筛选。
      </p>
      <RouterLink
        v-if="pendingCompletion"
        :to="{ path: route.path, query: { statusCode: 'published' } }"
        class="text-primary"
      >
        查看全部已发布活动
      </RouterLink>
    </template>
    <template #empty>
      <div v-if="loadFailed" role="alert">
        加载活动列表失败
        <el-button link type="primary" @click="retryFailedLoad">重试</el-button>
      </div>
      <span v-else-if="!loading">
        {{ pendingCompletion ? "本页未显示待完结活动" : "没有符合条件的活动" }}
      </span>
    </template>
    <template #statusCode="{ row }">
      <el-tag :type="statusMeta(row.statusCode).type">
        {{ statusMeta(row.statusCode).text }}
      </el-tag>
      <div v-if="row.statusCode === 'published'" class="mt-1">
        {{ phaseLabels[row.phase] }}
      </div>
    </template>
    <template #isPublicRegistration="{ row }">
      <el-tag :type="row.isPublicRegistration ? 'success' : 'info'">
        {{ row.isPublicRegistration ? "公开" : "非公开" }}
      </el-tag>
    </template>
    <template #detailEntry="{ row, size }">
      <el-button
        link
        type="primary"
        class="activity-name"
        :size="size"
        @click="openCockpit(row)"
      >
        {{ row.title }}
      </el-button>
      <br />
      <el-button
        link
        type="primary"
        :size="size"
        :aria-label="`查看详情：${row.title}`"
        @click="openCockpit(row)"
      >
        查看详情
      </el-button>
    </template>
    <template #operation="{ row, size }">
      <el-button
        v-if="canUpdate"
        class="reset-margin"
        link
        :size="size"
        :icon="useRenderIcon(EditPen)"
        @click="openDialog('编辑', row)"
      >
        编辑
      </el-button>
      <!--
        按钮态由后端逐条裁决：被状态机拒掉时置灰并说明「不是权限问题」。
        查不到就维持原有的码门 + 状态判断，不因增强接口失败而灰掉按钮。
      -->
      <el-tooltip
        v-if="canPublish && row.statusCode === 'draft'"
        :content="stateTip(row.id, 'activity.publish.record')"
        :disabled="!stateBlocked(row.id, 'activity.publish.record')"
      >
        <span class="inline-block">
          <el-button
            class="reset-margin"
            link
            type="success"
            :size="size"
            :disabled="stateBlocked(row.id, 'activity.publish.record')"
            @click="handlePublish(row)"
          >
            发布
          </el-button>
        </span>
      </el-tooltip>
      <!--
        完结:唯一完结通路(考勤提交不再推进状态)。
        显示条件必须同时满足后端 complete 的两个前置(published + phase 已结束),
        否则点了必返 20030。
      -->
      <el-button
        v-if="
          canComplete && row.statusCode === 'published' && row.phase === 'ended'
        "
        class="reset-margin"
        link
        type="primary"
        :size="size"
        @click="handleComplete(row)"
      >
        完结
      </el-button>
      <el-tooltip
        v-if="canCancel && row.statusCode !== 'cancelled'"
        :content="stateTip(row.id, 'activity.cancel.record')"
        :disabled="!stateBlocked(row.id, 'activity.cancel.record')"
      >
        <span class="inline-block">
          <el-button
            class="reset-margin"
            link
            type="warning"
            :size="size"
            :disabled="stateBlocked(row.id, 'activity.cancel.record')"
            @click="handleCancel(row)"
          >
            取消这场活动
          </el-button>
        </span>
      </el-tooltip>
      <el-button
        v-if="canDelete"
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
.activity-name {
  max-width: 100%;
  height: auto;
  overflow-wrap: anywhere;
  white-space: normal;
}
</style>
