<script setup lang="ts">
import { showEntry } from "@/views/srvf/menu-access";
import { computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import { hasPerms } from "@/utils/auth";
import { APPROVALS_PATH } from "@/views/srvf/workbench/utils/queues";
import { useApprovalTodos } from "@/views/srvf/workbench/utils/todos";

defineOptions({
  name: "Welcome"
});

const router = useRouter();
// 在首页预取，审批工作台复用本轮请求并优先选中有待办的队列。
const { queues } = useApprovalTodos();
const startsInWorkbench = queues.value.length > 0;

const tasks = computed(() =>
  [
    {
      label: "查找和管理活动",
      path: "/srvf/activities-domain/activities",
      permission: "activity.read.record"
    },
    {
      label: "查看队员档案",
      path: "/srvf/members-domain/members",
      permission: "member.read.record"
    },
    {
      label: "查看组织和成员",
      path: "/srvf/base-data/organizations",
      permission: "org.read.node"
    },
    {
      label: "管理通知",
      path: "/srvf/notification-domain/notifications",
      permission: "notification.read.record"
    },
    {
      label: "管理文章和公告",
      path: "/srvf/content-domain/contents",
      permission: "content.read.record"
    }
  ].filter(task => showEntry(task.path) && hasPerms(task.permission))
);

onMounted(() => {
  if (startsInWorkbench) void router.replace(APPROVALS_PATH);
});
</script>

<template>
  <section v-if="!startsInWorkbench" class="start-page">
    <header class="start-page__header">
      <h1>开始工作</h1>
      <RouterLink
        class="start-page__help"
        :to="{ name: 'SrvfHelp', query: { from: 'home' } }"
      >
        使用手册
      </RouterLink>
    </header>
    <nav v-if="tasks.length" aria-label="常用事项">
      <ul class="start-page__tasks">
        <li v-for="task in tasks" :key="task.path">
          <RouterLink :to="task.path">{{ task.label }}</RouterLink>
        </li>
      </ul>
    </nav>
    <p v-else>当前账号暂无可用的常用事项。</p>
  </section>
</template>

<style scoped>
.start-page {
  max-width: 720px;
  padding: 20px;
  margin: 24px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.start-page__header {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 12px;
}

.start-page__header h1 {
  font-size: 18px;
  font-weight: 600;
}

.start-page__help {
  color: var(--el-color-primary);
}

.start-page__tasks li {
  border-top: 1px solid var(--el-border-color-lighter);
}

.start-page__tasks a {
  display: block;
  padding: 12px 4px;
  color: var(--el-text-color-primary);
}

.start-page a:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.start-page__tasks a:hover {
  color: var(--el-color-primary);
  background: var(--el-fill-color-light);
}
</style>
