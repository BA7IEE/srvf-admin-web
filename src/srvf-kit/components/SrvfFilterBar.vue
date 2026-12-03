<script setup lang="ts">
withDefaults(defineProps<{ advancedLabel?: string; loading?: boolean }>(), {
  advancedLabel: "更多筛选"
});

const emit = defineEmits<{ apply: []; reset: [] }>();
</script>

<template>
  <el-form
    class="srvf-filter-bar"
    aria-label="列表筛选"
    label-position="top"
    @submit.prevent="emit('apply')"
  >
    <div class="filter-fields">
      <slot />
    </div>
    <el-collapse v-if="$slots.advanced" class="advanced-filters">
      <el-collapse-item name="advanced" :title="advancedLabel">
        <div class="filter-fields"><slot name="advanced" /></div>
      </el-collapse-item>
    </el-collapse>
    <slot name="feedback" />
    <div class="filter-actions">
      <el-button
        class="filter-apply"
        type="primary"
        native-type="submit"
        :loading="loading"
      >
        查询
      </el-button>
      <el-button native-type="button" @click="emit('reset')">重置</el-button>
    </div>
  </el-form>
</template>

<style scoped>
.srvf-filter-bar {
  padding: 12px 16px;
  margin-bottom: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.filter-fields {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px 16px;
  align-items: start;
}

.filter-fields :deep(.el-form-item) {
  min-width: 0;
  margin-bottom: 0;
}

.filter-fields :deep(.el-form-item__label) {
  margin-bottom: 2px;
}

.filter-fields :deep(.el-select),
.filter-fields :deep(.el-autocomplete),
.filter-fields :deep(.el-date-editor) {
  width: 100%;
  min-width: 0;
}

.filter-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  margin-top: 10px;
}

.filter-apply {
  --el-button-bg-color: var(--srvf-navy);
  --el-button-border-color: var(--srvf-navy);
  --el-button-hover-bg-color: var(--srvf-navy-mid);
  --el-button-hover-border-color: var(--srvf-navy-mid);
  --el-button-active-bg-color: var(--srvf-navy-deep);
  --el-button-active-border-color: var(--srvf-navy-deep);
}

.advanced-filters {
  margin-top: 8px;
}

.advanced-filters :deep(.el-collapse-item__header) {
  height: 36px;
}

.advanced-filters :deep(.el-collapse-item__content) {
  padding-bottom: 10px;
}

@media (width <= 800px) {
  .filter-fields {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px 12px;
  }
}
</style>
