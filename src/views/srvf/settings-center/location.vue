<script setup lang="ts">
import { useRoute } from "vue-router";

defineProps<{ compact?: boolean }>();

const route = useRoute();
</script>

<template>
  <nav
    aria-label="队务设置位置"
    class="settings-location"
    :class="{ 'settings-location--compact': compact }"
  >
    <RouterLink to="/srvf/settings-center">队务设置</RouterLink>
    <span aria-hidden="true">/</span>
    <span aria-current="page">{{ route.meta.title }}</span>
  </nav>
</template>

<style scoped lang="scss">
.settings-location {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  font-size: var(--el-font-size-small);
  color: var(--el-text-color-regular);
}

.settings-location--compact {
  min-height: 32px;
  margin: 8px 16px 0;
}

.settings-location a {
  color: var(--el-color-primary);
  text-decoration: underline;
  text-underline-offset: 0.2em;
}
</style>
