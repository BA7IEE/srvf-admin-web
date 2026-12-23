<script setup lang="ts">
export type ApplicationAction = {
  label: string;
  type?: "primary" | "danger" | "warning";
  run: () => void;
  disabled?: boolean;
};
defineProps<{ actions: ApplicationAction[]; inline?: boolean }>();
</script>

<template>
  <div
    v-if="inline && actions.length"
    class="flex flex-wrap items-center justify-end gap-2"
  >
    <el-button
      v-for="action in actions"
      :key="action.label"
      :type="action.type"
      :plain="action.type === 'danger'"
      :disabled="action.disabled"
      @click="action.run()"
      >{{ action.label }}</el-button
    >
  </div>
  <el-dropdown v-else-if="!inline && actions.length" trigger="click">
    <el-button link class="ml-2!">更多</el-button>
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item
          v-for="action in actions"
          :key="action.label"
          :disabled="action.disabled"
          @click="action.run()"
        >
          <span
            :class="{ 'text-(--el-color-danger)': action.type === 'danger' }"
            >{{ action.label }}</span
          >
        </el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
</template>
