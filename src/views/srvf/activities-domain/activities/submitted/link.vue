<script setup lang="ts">
import { activityListPath } from "../utils/list-context";

// 只到本人查单页，不从活动角色、历史申请号或当前负责人推断哪份可以撤回。
const destination = {
  path: activityListPath,
  query: { view: "submitted" },
  state: { focusActivityView: true }
};
</script>

<template>
  <RouterLink class="submitted-link" :to="destination"
    >查看我已送审的申请</RouterLink
  >
</template>

<style scoped>
.submitted-link {
  display: inline-block;
  color: var(--srvf-link-color);
}

.submitted-link:focus-visible {
  outline: 2px solid currentcolor;
  outline-offset: 2px;
}
</style>
