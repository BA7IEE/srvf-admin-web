<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { protectReviewKeys } from "./managed-confirmation";
import type {
  ManagedChangeState,
  ManagedReviewProof
} from "@/api/srvf-activity-publish-review";
import {
  activityVisibilityLabel,
  gradeLabel
} from "../components/participation-settings";
import {
  displayTime,
  deadlineText,
  previewRegistration,
  submissionNotice,
  markdownBody
} from "./state";
const props = defineProps<{
  draft: ManagedChangeState;
  proof: ManagedReviewProof;
}>();
const bodyRef = ref<HTMLElement>();
let detach: (() => void) | undefined;
onMounted(() => {
  if (bodyRef.value) detach = protectReviewKeys(bodyRef.value);
});
onBeforeUnmount(() => detach?.());
const a = props.draft.activity;
const ruleNames = {
  grade: "等级",
  gender: "性别",
  organization: "部门",
  certificate: "证书",
  training: "培训",
  age: "年龄",
  insurance: "保险"
};
const body = markdownBody(a.content).replace(
  /!\[([^\]]*)\]\(attachment:[\w-]+\)/g,
  "〔图片 $1〕"
);
const images = [
  a.coverImageUrl,
  ...(a.galleryImageUrls ?? []),
  ...Object.values(a.contentImageUrls ?? {})
].filter(
  (v): v is string => typeof v === "string" && /^(https?:\/\/|\/[^/])/.test(v)
);
const limit = (value?: number | null) =>
  value == null ? "不限名额" : value + " 人";
</script>
<template>
  <section
    ref="bodyRef"
    tabindex="0"
    aria-label="本次送审内容"
    class="review-body"
  >
    <h3>{{ a.title }}</h3>
    <p>
      {{ displayTime(a.startAt) }} 至 {{ displayTime(a.endAt) }} ·
      {{ limit(a.capacity) }}
    </p>
    <p>
      {{ a.isOnline ? "线上" : "线下" }} · {{ a.location }}
      {{ a.locationSupplement }}
    </p>
    <p>
      {{ activityVisibilityLabel(a.visibilityCode) ?? "可见范围未设置" }} ·
      {{ previewRegistration(a.registrationModeCode ?? "") }} · 报名截止{{
        deadlineText(a.registrationDeadline)
      }}
    </p>
    <p>{{ submissionNotice(a) }}</p>
    <p v-if="a.registrationNotes">报名须知　{{ a.registrationNotes }}</p>
    <p v-if="a.description">{{ a.description }}</p>
    <p v-if="body" class="whitespace-pre-wrap">{{ body }}</p>
    <div v-if="images.length" class="flex flex-wrap gap-2">
      <img
        v-for="(url, index) in images"
        :key="index"
        :src="url"
        :alt="a.coverImageUrl && !index ? '封面' : '活动图片'"
        referrerpolicy="no-referrer"
        class="w-full object-contain"
      />
    </div>
    <h3>场次与岗位（{{ proof.sessions.length }}）</h3>
    <div v-for="s in proof.sessions" :key="s.sessionId" class="mb-3">
      <strong>{{ s.name }} · {{ limit(s.capacity) }}</strong>
      <p>{{ displayTime(s.startAt) }} 至 {{ displayTime(s.endAt) }}</p>
      <p>
        {{ s.locationText }} {{ s.locationSupplement }} {{ s.meetingPoint }}
      </p>
      <p
        v-for="post in proof.positions.filter(p => p.sessionId === s.sessionId)"
        :key="post.positionId"
      >
        岗位 · {{ post.name }}（{{ limit(post.capacity) }}）{{
          post.description
        }}
        <span v-if="post.startAt || post.endAt"
          >{{ displayTime(post.startAt ?? s.startAt) }} 至
          {{ displayTime(post.endAt ?? s.endAt) }}</span
        >
      </p>
    </div>
    <h3>报名要求</h3>
    <p>
      {{ gradeLabel(draft.gradeCodes) }} ·
      {{ a.requiresInsurance ? "需要保险" : "不要求保险" }}
    </p>
    <div
      v-for="({ scope, rules }, i) in proof.qualificationRules.ruleSets"
      :key="i"
    >
      <p v-for="(r, j) in rules" :key="j">
        {{
          proof.positions.find(p => p.positionId === scope.positionId)?.name ??
          proof.sessions.find(s => s.sessionId === scope.sessionId)?.name ??
          "整场"
        }}
        · {{ ruleNames[r.ruleTypeCode] }} ·
        {{ r.enforcementCode === "block" ? "必须满足" : "提醒" }}
        {{ r.message }} {{ r.codes?.join("、") }}
        <span v-if="r.minYears != null">至少 {{ r.minYears }} 岁</span>
        <span v-if="r.maxYears != null">至多 {{ r.maxYears }} 岁</span>
      </p>
    </div>
    <p v-if="proof.templateResolution.templateVersionId">
      使用活动模板，按本稿实际设置送审。
    </p>
    <h3>
      {{
        proof.registrationForm
          ? "报名表 · 第 " + proof.registrationForm.version + " 版"
          : "未设置报名表"
      }}
    </h3>
    <p v-for="f in proof.registrationForm?.fields" :key="f.fieldCode">
      {{ f.label }} · {{ f.required ? "必填" : "选填" }} {{ f.helpText }}
      {{ f.options?.map(o => o.label).join("、") }}
    </p>
  </section>
</template>
<style scoped>
.review-body {
  max-height: min(55vh, calc(100dvh - 180px));
  padding-right: 6px;
  overflow: auto;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

:global(.managed-review-dialog .el-message-box__btns .el-button) {
  min-height: 44px;
}

h3 {
  margin: 12px 0 4px;
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

h3:first-child {
  margin-top: 0;
}
</style>
