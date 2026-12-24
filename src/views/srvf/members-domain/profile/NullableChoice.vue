<script setup lang="ts">
const value = defineModel<boolean | null>();
withDefaults(
  defineProps<{ unknown?: string; yes?: string; no?: string; label: string }>(),
  { unknown: "未填写", yes: "是", no: "否" }
);
function choose(option: string | number | boolean) {
  value.value = typeof option === "boolean" ? option : null;
}
</script>

<template>
  <el-radio-group
    :model-value="value ?? 'unknown'"
    :aria-label="label"
    @change="choose"
  >
    <el-radio-button value="unknown">{{ unknown }}</el-radio-button>
    <el-radio-button :value="true">{{ yes }}</el-radio-button>
    <el-radio-button :value="false">{{ no }}</el-radio-button>
  </el-radio-group>
</template>
