<script setup lang="ts">
import { computed } from "vue";
import type { FrozenFact } from "./snapshot";
defineOptions({ name: "SrvfFrozenReviewFacts" });
const props = defineProps<{ facts: FrozenFact[] }>();
const visible = computed(() => props.facts.filter(f => !f.technical));
const technical = computed(() =>
  props.facts.filter(f => f.technical || f.rawValue !== undefined)
);
</script>

<template>
  <dl class="frozen-facts">
    <div v-for="(fact, index) in visible" :key="index" class="frozen-fact">
      <dt>{{ fact.label }}</dt>
      <dd>
        <SrvfFrozenReviewFacts v-if="fact.children" :facts="fact.children" />
        <span v-else>{{ fact.value }}</span>
      </dd>
    </div>
  </dl>
  <details v-if="technical.length">
    <summary>技术详情（仅排查用）</summary>
    <dl class="frozen-facts">
      <div v-for="(fact, index) in technical" :key="index" class="frozen-fact">
        <dt>{{ fact.label }}</dt>
        <dd>{{ fact.rawValue ?? fact.value }}</dd>
      </div>
    </dl>
  </details>
</template>

<style scoped lang="scss">
.frozen-facts {
  margin: 0;
}

.frozen-fact {
  padding: 5px 0;
  overflow-wrap: anywhere;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

summary {
  color: var(--el-text-color-secondary);
  cursor: pointer;
}

dt {
  font-weight: 600;
  color: var(--el-text-color-regular);
}

dd {
  margin: 4px 0 0 12px;
  white-space: pre-wrap;
}
</style>
