<script setup lang="ts">
defineProps<{
  loading: boolean;
  failed: boolean;
  emptyText: string;
  errorText: string;
}>();

defineEmits<{ retry: [] }>();
</script>

<template>
  <p v-if="!loading && failed" class="activity-read-state" role="alert">
    {{ errorText }}
    <el-button link type="primary" @click="$emit('retry')">重试</el-button>
  </p>
  <p v-else-if="!loading" class="activity-read-state">{{ emptyText }}</p>
</template>

<style scoped>
.activity-read-state {
  padding: 12px;
  margin: 0;
  color: var(--el-text-color-secondary);
}
</style>
