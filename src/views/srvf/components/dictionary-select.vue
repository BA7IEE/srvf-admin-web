<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";

const props = defineProps<{
  typeCode: string;
  label: string;
  disabled?: boolean;
  optional?: boolean;
  clearOriginal?: boolean;
}>();
const value = defineModel<string>({ required: true });
const original = value.value;
const dict = useSrvfDictStoreHook();
const loading = ref(false);
const options = computed(() => dict.options(props.typeCode));
const keepOriginal = computed(
  () => original && !options.value.some(item => item.value === original)
);
const originalLabel = computed(() => {
  const name = dict.label(props.typeCode, original);
  return name !== original ? name : "保留原" + props.label;
});

async function load() {
  loading.value = true;
  try {
    await dict.ensureType(props.typeCode);
  } finally {
    loading.value = false;
  }
}
onMounted(load);
</script>

<template>
  <el-select
    v-model="value"
    :aria-label="label"
    :loading="loading"
    :disabled="
      disabled || (!options.length && !(optional && clearOriginal && value))
    "
    :clearable="optional"
    :value-on-clear="''"
    filterable
    class="w-full!"
    :placeholder="'选择' + label + (optional ? '（可不填）' : '')"
  >
    <el-option
      v-if="keepOriginal"
      :label="originalLabel"
      :value="original"
      disabled
    />
    <el-option
      v-for="item in options"
      :key="item.value"
      :label="item.label"
      :value="item.value"
    />
  </el-select>
  <el-empty
    v-if="!disabled && !loading && !options.length"
    role="status"
    class="srvf-empty-compact w-full"
  >
    <template #description
      >暂无可选{{ label }}，{{
        optional ? "可先留空" : "请重新加载或联系管理员检查选项配置"
      }}。</template
    >
    <el-button link type="primary" @click="load">重新加载</el-button>
  </el-empty>
</template>
