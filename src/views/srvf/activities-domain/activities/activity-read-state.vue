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
  <el-empty
    v-else-if="!loading"
    class="srvf-empty-compact"
    :description="emptyText"
  />
</template>

<style scoped>
.activity-read-state {
  padding: 12px;
  margin: 0;
  color: var(--el-text-color-secondary);
}
</style>
