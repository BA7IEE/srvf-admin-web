<script setup lang="ts">
import { ref, computed } from "vue";
import { onClickOutside } from "@vueuse/core";
import { useRouter } from "vue-router";
import { useApprovalTodos } from "@/views/srvf/workbench/utils/todos";
import { APPROVALS_PATH } from "@/views/srvf/workbench/utils/queues";

import BellIcon from "~icons/lucide/bell";
import ArrowRightIcon from "~icons/ri/arrow-right-s-line";

const router = useRouter();
const root = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const expanded = ref(false);
onClickOutside(root, () => (expanded.value = false));
const {
  summary,
  summaryError,
  summaryLoading,
  queues,
  counts,
  readingQueues,
  refresh
} = useApprovalTodos();
const todos = computed(() => {
  const rows: { task: string; label: string; count: number }[] = [];
  for (const queue of queues.value) {
    const count = counts.value[queue.task];
    if (count) rows.push({ ...queue, count });
  }
  const count = summary.value?.activities?.pendingCompletion;
  if (typeof count === "number" && Number.isSafeInteger(count) && count > 0)
    rows.push({ task: "completion", label: "待完结活动", count });
  return rows;
});
const totalPending = computed(() =>
  todos.value.reduce((sum, row) => sum + row.count, 0)
);
const incomplete = computed(
  () =>
    summaryError.value ||
    (!readingQueues.value &&
      queues.value.some(q => counts.value[q.task] === undefined))
);

function toggle() {
  expanded.value = !expanded.value;
  if (expanded.value) void refresh();
}

function onFocusOut(event: FocusEvent) {
  if (!root.value?.contains(event.relatedTarget as Node | null)) {
    expanded.value = false;
  }
}

function dismiss() {
  if (!expanded.value) return;
  trigger.value?.focus();
  expanded.value = false;
}

function goWorkbench(task?: string) {
  expanded.value = false;
  if (task === "completion") {
    void router.push({
      path: "/srvf/activities-domain/activities",
      query: { statusCode: "published", phase: "ended" }
    });
    return;
  }
  void router.push({
    path: APPROVALS_PATH,
    query: task ? { task } : {},
    force: true
  });
}
</script>

<template>
  <div ref="root" class="notice" @focusout="onFocusOut" @keydown.esc="dismiss">
    <button
      ref="trigger"
      type="button"
      class="dropdown-badge navbar-bg-hover select-none mr-1.75"
      title="我的待办"
      aria-label="我的待办"
      :aria-expanded="expanded"
      @click="toggle"
    >
      <el-badge :value="totalPending" :max="99" :hidden="totalPending === 0">
        <span class="header-notice-icon">
          <IconifyIconOffline :icon="BellIcon" />
        </span>
      </el-badge>
    </button>
    <div v-if="expanded" class="todo-panel">
      <div class="todo-panel__title">我的待办</div>
      <div
        v-if="incomplete || !todos.length"
        class="todo-panel__status"
        role="status"
      >
        {{
          incomplete
            ? "部分待办读取失败，重新打开可刷新"
            : readingQueues || summaryLoading
              ? "正在读取待办…"
              : "暂无待办"
        }}
      </div>
      <button
        v-for="row in todos"
        :key="row.task"
        type="button"
        class="todo-panel__row"
        @click="goWorkbench(row.task)"
      >
        <span
          >{{ row.label
          }}<small v-if="row.task === 'completion'">（全队）</small></span
        >
        <span class="todo-panel__count">{{ row.count }}</span>
      </button>
      <button
        type="button"
        class="todo-panel__row todo-panel__footer"
        @click="goWorkbench()"
      >
        选择审批队列
        <IconifyIconOffline :icon="ArrowRightIcon" />
      </button>
    </div>
  </div>
</template>

<style lang="scss" scoped>
/* ”铃铛“摇晃衰减动画 */
@keyframes pure-bell-ring {
  0%,
  100% {
    transform-origin: top;
  }

  15% {
    transform: rotateZ(10deg);
  }

  30% {
    transform: rotateZ(-10deg);
  }

  45% {
    transform: rotateZ(5deg);
  }

  60% {
    transform: rotateZ(-5deg);
  }

  75% {
    transform: rotateZ(2deg);
  }
}

.notice {
  position: relative;
}

.dropdown-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 48px;
  cursor: pointer;

  &:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -2px;
  }

  .header-notice-icon {
    font-size: 16px;
  }

  &:hover {
    .header-notice-icon svg {
      animation: pure-bell-ring 1s both;
    }
  }
}

.todo-panel {
  position: absolute;
  top: 100%;
  right: 0;
  z-index: 10;
  width: min(260px, calc(100vw - 24px));
  padding: 8px 0 4px;
  line-height: 1.5;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  box-shadow: var(--el-box-shadow-light);

  .todo-panel__title {
    padding: 4px 16px 8px;
    font-size: 13px;
    font-weight: 600;
    border-bottom: 1px solid var(--el-border-color-lighter);
  }

  .todo-panel__status {
    padding: 9px 16px;
    font-size: 13px;
    color: var(--el-text-color-secondary);
  }

  .todo-panel__row {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 9px 16px;
    font-size: 13px;
    text-align: left;
    cursor: pointer;

    &:hover,
    &:focus-visible {
      background: var(--el-fill-color-light);
    }

    &:focus-visible {
      outline: 2px solid var(--el-color-primary);
      outline-offset: -2px;
    }
  }

  .todo-panel__count {
    flex: none;
    min-width: 22px;
    padding: 0 6px;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 20px;
    color: var(--el-color-danger);
    text-align: center;
    background: var(--el-color-danger-light-9);
    border-radius: 10px;
  }

  .todo-panel__footer {
    justify-content: flex-end;
    color: var(--el-color-primary);
    border-top: 1px solid var(--el-border-color-lighter);
  }
}

@media (width <= 760px) {
  .todo-panel {
    position: fixed;
    top: auto;
    right: 12px;
  }
}
</style>
