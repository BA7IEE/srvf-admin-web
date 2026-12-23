<script setup lang="ts">
import { computed } from "vue";
import { reviewGrades } from "./qualification-rules";
import type { PublishReview } from "@/api/srvf-activity-publish-review";
import {
  formatReviewTime,
  frozenActivityVisibility,
  frozenValueLabels,
  objectValue,
  type FrozenFact
} from "./snapshot";

defineOptions({ name: "SrvfPublishReviewSummary" });
const props = defineProps<{ review: PublishReview; changes?: FrozenFact[] }>();
const activity = computed(() =>
  objectValue(props.review.snapshot.activity)
    ? props.review.snapshot.activity
    : {}
);
const grades = computed(() => reviewGrades(props.review.snapshot));
const type = computed(() => {
  if (props.review.activityTypeDisplayName)
    return props.review.activityTypeDisplayName;
  const code = activity.value.activityTypeCode;
  return typeof code === "string" && Object.hasOwn(frozenValueLabels, code)
    ? frozenValueLabels[code]
    : "类型名称暂不可用";
});
const previewLimit = 3;
const changePreview = computed(() => {
  const facts = props.changes ?? [];
  const entries: { label: string; text: string }[] = [];
  // Activity facts are old/new pairs; structural groups describe one session each.
  let count = 0;
  for (let i = 0; i < facts.length; i++) {
    const fact = facts[i];
    if (fact.children) {
      if (count++ < previewLimit)
        entries.push({ label: fact.label, text: "见完整变更" });
      continue;
    }
    const after = facts[++i]?.value;
    if (fact.value === undefined || after === undefined) continue;
    if (count++ < previewLimit)
      entries.push({
        label: fact.label.slice(1),
        text: previewChange(fact.value, after)
      });
  }
  return { entries, remaining: count - entries.length };
});

function previewChange(before: string, after: string) {
  const oldText = before.replace(/\s+/g, " ").trim();
  const newText = after.replace(/\s+/g, " ").trim();
  if (before !== after && oldText === newText) {
    return "空白格式有变更，见完整变更";
  }

  const oldChars = Array.from(oldText);
  const newChars = Array.from(newText);
  const limit = 28;
  let start = 0;
  // For long text with a shared prefix, show context at the first changed character.
  if (Math.max(oldChars.length, newChars.length) > limit) {
    let shared = 0;
    while (shared < oldChars.length && oldChars[shared] === newChars[shared])
      shared++;
    start = Math.max(0, shared - 8);
  }
  const snippet = (chars: string[]) =>
    (start ? "…" : "") +
    (chars.slice(start, start + limit).join("") || "（无可见文字）") +
    (chars.length > start + limit ? "…" : "");
  return `${snippet(oldChars)} → ${snippet(newChars)}`;
}
</script>

<template>
  <dl class="summary">
    <div>
      <dt>提交人</dt>
      <dd>{{ review.submittedByDisplayName || "名称暂不可用" }}</dd>
    </div>
    <div>
      <dt>承办组织</dt>
      <dd>{{ review.organizationDisplayName || "名称暂不可用" }}</dd>
    </div>
    <div>
      <dt>提交时间</dt>
      <dd>{{ formatReviewTime(review.submittedAt) || "时间暂不可用" }}</dd>
    </div>
    <div>
      <dt>活动时间</dt>
      <dd>
        {{ formatReviewTime(activity.startAt) || "开始时间暂不可用" }} 至
        {{ formatReviewTime(activity.endAt) || "结束时间暂不可用" }}
      </dd>
    </div>
    <div>
      <dt>活动可见范围</dt>
      <dd data-testid="review-activity-visibility">
        {{
          frozenActivityVisibility(activity.visibilityCode) ||
          "可见范围暂不可用"
        }}
      </dd>
    </div>
    <div v-if="grades">
      <dt>队员等级限制</dt>
      <dd data-testid="review-activity-grades">{{ grades }}</dd>
    </div>
    <div class="summary-change">
      <dt>{{ review.requestType === "initial" ? "申请内容" : "本次变更" }}</dt>
      <dd v-if="review.requestType === 'initial'">初次发布 · {{ type }}</dd>
      <dd v-else-if="!changePreview.entries.length">暂不能完整核对变更内容</dd>
      <dd v-else>
        <ul class="change-preview">
          <li v-for="entry in changePreview.entries" :key="entry.label">
            {{ entry.label }}：{{ entry.text }}
          </li>
        </ul>
        <span v-if="changePreview.remaining > 0">
          另有 {{ changePreview.remaining }} 项，见完整变更
        </span>
      </dd>
    </div>
  </dl>
</template>

<style scoped lang="scss">
.summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 330px), 1fr));
  gap: 4px 16px;
  margin: 8px 0;
  line-height: 1.45;
}

.summary div {
  display: flex;
  gap: 6px;
  align-items: baseline;
}

.summary dt {
  flex: none;
  color: var(--el-text-color-secondary);
}

.summary dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.summary-change {
  grid-column: 1 / -1;
}

.change-preview {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 16px;
  padding: 0;
  margin: 0;
  list-style: none;
}

@media (width >= 1200px) {
  .summary {
    grid-template-columns: 1fr 1fr 1.6fr 2.7fr;
  }
}
</style>
