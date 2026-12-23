<script setup lang="ts">
import { computed } from "vue";
import { useMediaQuery } from "@vueuse/core";
import type { FrozenFact } from "./snapshot";
defineOptions({ name: "SrvfFrozenReviewFacts" });
const props = defineProps<{ facts: FrozenFact[] }>();
const narrow = useMediaQuery("(max-width: 960px)");
// 按原顺序把连续的普通字段放入同一张描述表。子组另起一节，避免在窄屏里层层嵌套表格。
const groups = computed(() => {
  const rows: Array<{ title?: string; facts: FrozenFact[] }> = [];
  for (const fact of props.facts) {
    if (fact.technical) continue;
    const previous = rows.at(-1);
    if (fact.children) rows.push({ title: fact.label, facts: fact.children });
    else if (previous && previous.title === undefined)
      previous.facts.push(fact);
    else rows.push({ facts: [fact] });
  }
  return rows;
});
const technical = computed(() =>
  props.facts.filter(f => f.technical || f.rawValue !== undefined)
);
</script>

<template>
  <div class="frozen-facts">
    <template v-for="(group, index) in groups" :key="index">
      <section v-if="group.title !== undefined">
        <h4 class="srvf-subtitle mb-2!">{{ group.title }}</h4>
        <SrvfFrozenReviewFacts :facts="group.facts" />
      </section>
      <el-descriptions
        v-else
        border
        class="srvf-facts"
        :column="narrow ? 1 : 2"
        :label-width="116"
      >
        <el-descriptions-item
          v-for="(fact, key) in group.facts"
          :key="key"
          :label="fact.label"
          :span="!narrow && (fact.value?.length ?? 0) > 44 ? 2 : 1"
        >
          <span class="whitespace-pre-wrap">{{ fact.value }}</span>
        </el-descriptions-item>
      </el-descriptions>
    </template>
    <details v-if="technical.length">
      <summary>技术详情（仅排查用）</summary>
      <el-descriptions
        border
        class="srvf-facts mt-2"
        :column="1"
        :label-width="116"
      >
        <el-descriptions-item
          v-for="(fact, index) in technical"
          :key="index"
          :label="fact.label"
        >
          <span class="whitespace-pre-wrap">{{
            fact.rawValue ?? fact.value
          }}</span>
        </el-descriptions-item>
      </el-descriptions>
    </details>
  </div>
</template>

<style scoped>
.frozen-facts {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}

summary {
  color: var(--el-text-color-secondary);
  cursor: pointer;
}
</style>
