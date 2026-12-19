<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, ref } from "vue";
import {
  getCertificateStandardOptions,
  type CertificateStandardOption
} from "@/api/srvf-certificate";

const props = defineProps<{
  initial: CertificateStandardOption[];
  byCode?: boolean;
  recognizedOnly?: boolean;
}>();
const value = defineModel<string>();
const emit = defineEmits<{
  change: [value: string, standard?: CertificateStandardOption];
}>();

const chosen = shallowRef<CertificateStandardOption>();
const matches = shallowRef<CertificateStandardOption[]>();
const busy = ref(false);
const failed = ref(false);
let queryId = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const keyOf = (s: CertificateStandardOption) => (props.byCode ? s.code : s.id);
const options = computed(() => {
  if (matches.value) return matches.value;
  const item = chosen.value;
  return item &&
    keyOf(item) === value.value &&
    !props.initial.some(s => s.id === item.id)
    ? [item, ...props.initial]
    : props.initial;
});

// 关闭时只废弃在途查询。若此时把一条搜索结果换回首屏，
// 下拉层会在鼠标按下与抬起之间变高，截走下方的“确定”点击。
function cancelQuery() {
  queryId++;
  clearTimeout(timer);
}

function search(keyword: string) {
  cancelQuery();
  busy.value = false;
  failed.value = false;
  matches.value = undefined;
  const q = [...keyword.trim()].slice(0, 64).join("");
  if (!q) return;
  const current = queryId;
  matches.value = [];
  busy.value = true;
  timer = setTimeout(async () => {
    try {
      const { code, data } = await getCertificateStandardOptions({
        q,
        limit: 200,
        recognizedOnly: props.recognizedOnly || undefined
      });
      if (current !== queryId) return;
      if (code !== 0) throw new Error("证书标准读取失败");
      matches.value = data.items;
    } catch {
      if (current === queryId) failed.value = true;
    } finally {
      if (current === queryId) busy.value = false;
    }
  }, 200);
}

function change(next: string) {
  const selected = options.value.find(s => keyOf(s) === next);
  if (next && !selected) return;
  chosen.value = selected;
  value.value = next || "";
  emit("change", value.value, selected);
  cancelQuery();
}
onBeforeUnmount(cancelQuery);
</script>

<template>
  <el-select
    :model-value="value"
    clearable
    filterable
    remote
    :debounce="0"
    :remote-method="search"
    :loading="busy"
    :no-data-text="failed ? '读取失败，请重新输入名称或编码' : '暂无匹配标准'"
    :no-match-text="failed ? '读取失败，请重新输入名称或编码' : '暂无匹配标准'"
    @update:model-value="change"
    @visible-change="
      open => {
        if (!open) cancelQuery();
      }
    "
  >
    <el-option
      v-for="opt in options"
      :key="opt.id"
      :label="byCode ? `${opt.name}（${opt.code}）` : opt.name"
      :value="keyOf(opt)"
    />
    <template v-if="options.length >= 200" #footer>
      仅列出前 200 项，可输入更完整的名称或标准编码查找。
    </template>
  </el-select>
</template>
