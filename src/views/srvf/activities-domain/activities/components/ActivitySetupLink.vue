<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{ activityId: string; emergency?: boolean }>();
// 不把其他环境的草稿带到正式站。独立部署可在构建时指定对应的队员端入口。
const href = computed(() => {
  const origin =
    import.meta.env.VITE_SRVF_H5_ORIGIN ||
    (location.origin === "https://admin.srvf.team"
      ? "https://app.srvf.team"
      : "");
  if (!origin || !/^https?:\/\//.test(origin)) return "";
  return (
    origin.replace(/\/$/, "") +
    "/manage/activities/" +
    encodeURIComponent(props.activityId) +
    (props.emergency ? "" : "/setup?tab=rules")
  );
});
</script>

<template>
  <p class="text-sm text-(--el-text-color-secondary)">
    {{
      emergency
        ? "应急活动需要在队员端补全应急资料。"
        : "需要按场次或岗位设置资质条件时，可在队员端的「活动设置 → 资格条件」中修改。"
    }}
    <a
      v-if="href"
      :href="href"
      class="text-primary"
      target="_blank"
      rel="noopener noreferrer"
    >
      {{ emergency ? "打开应急活动" : "查看详细资格条件" }}
    </a>
  </p>
</template>
