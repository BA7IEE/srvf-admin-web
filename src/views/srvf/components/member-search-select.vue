<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { getMembers } from "@/api/srvf-member";
import { getMemberOptions } from "@/api/srvf-position-assignment";
import { formatVisibleMember } from "@/srvf-kit/utils/member-label";

type Option = { id: string; label: string };
const props = withDefaults(
  defineProps<{
    /** 保留列表带入的已选队员，例如从已有分管记录新建。 */
    initialOptions?: Option[];
    activeOnly?: boolean;
  }>(),
  { initialOptions: () => [], activeOnly: false }
);
const model = defineModel<string>({ required: true });
const results = ref<Option[]>([]);
const selected = ref<Option>();
const loading = ref(false);
const failed = ref(false);
let generation = 0;

watch(
  model,
  value => {
    selected.value =
      results.value.find(option => option.id === value) ??
      props.initialOptions.find(option => option.id === value);
  },
  { immediate: true, flush: "sync" }
);

const options = computed(() => {
  const option = selected.value;
  return option && !results.value.some(item => item.id === option.id)
    ? [option, ...results.value]
    : results.value;
});

async function search(rawQuery: string) {
  const request = ++generation;
  const q = rawQuery.trim() || undefined;
  loading.value = true;
  failed.value = false;
  try {
    const response = props.activeOnly
      ? await getMembers({ q, status: "ACTIVE", pageSize: 100 })
      : await getMemberOptions({ q, limit: 100 });
    if (request !== generation) return;
    if (response.code !== 0) throw new Error("加载可选队员失败");
    results.value = response.data.items.map(member => ({
      id: member.id,
      label: formatVisibleMember(member)
    }));
  } catch {
    if (request === generation) {
      results.value = [];
      failed.value = true;
    }
  } finally {
    if (request === generation) loading.value = false;
  }
}

function open(opened: boolean) {
  if (opened) search("");
}
</script>

<template>
  <el-select
    v-model="model"
    class="w-full!"
    filterable
    remote
    :remote-method="search"
    :loading="loading"
    placeholder="搜索队员姓名或编号"
    :no-data-text="failed ? '读取失败，请重新搜索' : '没有匹配的队员'"
    @visible-change="open"
  >
    <el-option
      v-for="option in options"
      :key="option.id"
      :label="option.label"
      :value="option.id"
    />
  </el-select>
</template>
