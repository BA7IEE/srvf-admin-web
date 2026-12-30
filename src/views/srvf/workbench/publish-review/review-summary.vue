<script setup lang="ts">
import { computed } from "vue";
import { deadlineText } from "../../activities-domain/activities/simple/state";
import { useMediaQuery } from "@vueuse/core";
import { reviewGrades } from "./qualification-rules";
import type { PublishReview } from "@/api/srvf-activity-publish-review";
import {
  formatReviewTime,
  frozenActivityVisibility,
  frozenOrganizationName,
  frozenValueLabels,
  objectValue,
  type FrozenFact
} from "./snapshot";

defineOptions({ name: "SrvfPublishReviewSummary" });
const narrow = useMediaQuery("(max-width: 960px)");
const props = defineProps<{ review: PublishReview; changes?: FrozenFact[] }>();
const activity = computed(() =>
  objectValue(props.review.snapshot.activity)
    ? props.review.snapshot.activity
    : {}
);
const cutoff = computed(() => {
  const value = activity.value.registrationDeadline;
  return deadlineText(
    typeof value === "string" ? value : value === null ? null : undefined
  );
});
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
  <el-descriptions
    border
    class="srvf-facts summary"
    :column="narrow ? 1 : 2"
    :label-width="116"
  >
    <el-descriptions-item label="提交人">{{
      review.submittedByDisplayName || "名称暂不可用"
    }}</el-descriptions-item>
    <el-descriptions-item label="承办组织">{{
      frozenOrganizationName(review) || "名称暂不可用"
    }}</el-descriptions-item>
    <el-descriptions-item label="提交时间">{{
      formatReviewTime(review.submittedAt) || "时间暂不可用"
    }}</el-descriptions-item>
    <el-descriptions-item label="活动时间">
      {{ formatReviewTime(activity.startAt) || "开始时间暂不可用" }} 至
      {{ formatReviewTime(activity.endAt) || "结束时间暂不可用" }}
    </el-descriptions-item>
    <el-descriptions-item
      v-if="review.requestType === 'initial'"
      label="报名截止（北京时间）"
    >
      {{ cutoff }}
    </el-descriptions-item>
    <el-descriptions-item label="活动可见范围">
      <span data-testid="review-activity-visibility">
        {{
          frozenActivityVisibility(activity.visibilityCode) ||
          "可见范围暂不可用"
        }}
      </span>
    </el-descriptions-item>
    <el-descriptions-item v-if="grades" label="队员等级限制">
      <span data-testid="review-activity-grades">{{ grades }}</span>
    </el-descriptions-item>
    <el-descriptions-item
      :label="review.requestType === 'initial' ? '申请内容' : '本次变更'"
      :span="narrow ? 1 : 2"
    >
      <template v-if="review.requestType === 'initial'"
        >初次发布 · {{ type }}</template
      >
      <template v-else-if="!changePreview.entries.length"
        >暂不能完整核对变更内容</template
      >
      <template v-else>
        <ul class="change-preview">
          <li v-for="entry in changePreview.entries" :key="entry.label">
            {{ entry.label }}：{{ entry.text }}
          </li>
        </ul>
        <span v-if="changePreview.remaining > 0">
          另有 {{ changePreview.remaining }} 项，见完整变更
        </span>
      </template>
    </el-descriptions-item>
  </el-descriptions>
</template>

<style scoped>
.summary {
  margin: 12px 0;
}

.change-preview {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 16px;
  padding: 0;
  margin: 0;
  list-style: none;
}
</style>
