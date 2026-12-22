<script setup lang="ts">
import { computed, ref } from "vue";
import {
  formalGrades,
  gradeLabel,
  gradeOptions,
  orderedGrades
} from "./participation-settings";

const value = defineModel<string[]>({ required: true });
const unknown = computed(() =>
  value.value.some(code => !gradeOptions.some(item => item.value === code))
);
const expanded = ref(
  !!value.value.length && gradeLabel(value.value) !== "仅正式队员"
);
function selectPreset(codes: string[]) {
  value.value = [...codes];
  expanded.value = false;
}
</script>

<template>
  <div class="w-full">
    <p v-if="unknown" role="status">
      还有其他等级限制，请先核对原来的资格条件。本次保留原设置。
    </p>
    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <el-button
          :aria-pressed="!value.length"
          :type="!value.length ? 'primary' : 'default'"
          @click="selectPreset([])"
          >不限</el-button
        >
        <el-button
          class="ml-0!"
          :aria-pressed="gradeLabel(value) === '仅正式队员'"
          :type="gradeLabel(value) === '仅正式队员' ? 'primary' : 'default'"
          @click="selectPreset(formalGrades)"
          >仅正式队员</el-button
        >
        <el-button
          link
          type="primary"
          class="ml-0!"
          :aria-expanded="expanded"
          @click="expanded = !expanded"
          >{{ expanded ? "收起" : "自选等级" }}</el-button
        >
      </div>
      <el-checkbox-group
        v-if="expanded"
        :model-value="value"
        aria-label="选择可报名的队员等级"
        @update:model-value="
          codes => (value = orderedGrades(codes.map(String)))
        "
      >
        <el-checkbox
          v-for="item in gradeOptions"
          :key="item.value"
          :value="item.value"
          >{{ item.label }}</el-checkbox
        >
      </el-checkbox-group>
    </template>
    <div class="text-sm text-(--el-text-color-secondary)" aria-live="polite">
      当前选择：{{ gradeLabel(value) }}
    </div>
  </div>
</template>
