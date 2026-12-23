<script setup lang="ts">
import { ref, useId } from "vue";
import { useResizeObserver } from "@pureadmin/utils";
import ArrowDown from "~icons/ep/arrow-down";

defineProps<{
  advancedLabel?: string;
  secondaryActive?: boolean;
  loading?: boolean;
}>();

const emit = defineEmits<{ apply: []; reset: [] }>();
const expanded = ref(false);
const advancedId = useId();
const secondaryId = useId();
const fields = ref<HTMLDivElement>();
const compact = ref(false);

// 以卡片可用宽度为准，侧栏折叠时也能放回次要字段。保留控件实例和已选条件。
useResizeObserver(fields, ([entry]) => {
  const width = entry.contentRect.width;
  if (width) compact.value = width < 976;
});
</script>

<template>
  <el-form
    inline
    class="srvf-filter-bar"
    aria-label="列表筛选"
    label-position="left"
    @submit.prevent="emit('apply')"
  >
    <div ref="fields" class="filter-fields">
      <slot />
      <div
        v-if="$slots.secondary"
        v-show="!compact || expanded"
        :id="secondaryId"
        class="secondary-fields"
      >
        <slot name="secondary" />
      </div>
      <div class="filter-actions">
        <el-button type="primary" native-type="submit" :loading="loading">
          查询
        </el-button>
        <el-button native-type="button" @click="emit('reset')">重置</el-button>
        <el-button
          v-if="$slots.advanced || (compact && $slots.secondary)"
          link
          type="primary"
          native-type="button"
          :aria-expanded="expanded"
          :aria-controls="
            [
              $slots.advanced && advancedId,
              compact && $slots.secondary && secondaryId
            ]
              .filter(Boolean)
              .join(' ')
          "
          @click="expanded = !expanded"
        >
          {{
            expanded
              ? "收起筛选"
              : advancedLabel ||
                (compact && secondaryActive ? "更多筛选（已选）" : "更多筛选")
          }}
          <el-icon class="ml-1" :class="{ 'rotate-180': expanded }">
            <ArrowDown />
          </el-icon>
        </el-button>
      </div>
      <slot name="feedback" />
    </div>
    <div
      v-if="$slots.advanced"
      v-show="expanded"
      :id="advancedId"
      class="filter-fields advanced-filters"
    >
      <slot name="advanced" />
    </div>
  </el-form>
</template>

<style scoped>
.srvf-filter-bar {
  padding: 12px 16px;
  margin-bottom: 12px;
  container-type: inline-size;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base);
}

.filter-fields,
.filter-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
}

.secondary-fields {
  display: contents;
}

.filter-actions {
  gap: 8px;
}

.filter-actions .el-button {
  margin: 0;
}

.filter-fields :deep(.el-form-item) {
  min-width: 0;
  max-width: 100%;
  margin: 0;
}

.filter-fields :deep(.el-form-item__label) {
  padding-right: 8px;
  font-weight: 400;
  white-space: nowrap;
}

.filter-fields :deep(.el-form-item__content) {
  width: clamp(128px, 13cqi, 160px);
  min-width: 0;
}

.filter-fields
  :deep(.el-form-item__content:has(> .el-input, > .el-autocomplete)) {
  width: 184px;
}

.filter-fields :deep(.el-form-item__content:has(> .el-checkbox)) {
  width: auto;
}

.filter-fields :deep(.el-form-item__content:has(> .el-date-editor--date)) {
  width: 150px;
}

.filter-fields :deep(.el-form-item__content:has(> .el-date-editor--daterange)) {
  width: 264px;
}

.filter-fields
  :deep(
    .el-form-item__content
      > :is(.el-input, .el-select, .el-autocomplete, .el-date-editor)
  ) {
  width: 100%;
  min-width: 0;
}

.advanced-filters {
  padding-top: 12px;
  margin-top: 12px;
  border-top: 1px solid var(--el-border-color-lighter);
}

@container (width <= 540px) {
  .filter-fields :deep(.el-form-item) {
    flex: 1 1 100%;
  }

  .filter-fields :deep(.el-form-item__label) {
    min-width: 5em;
  }
}
</style>
