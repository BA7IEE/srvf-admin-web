<script setup lang="ts">
import { computed } from "vue";
import {
  audience,
  linked,
  readSchedule,
  type EffectiveComparisonDto
} from "@/api/activity-effective";
import {
  scheduleTime,
  deadlineText,
  previewRegistration,
  recruitmentNotice
} from "../simple/state";

const props = defineProps<{
  preview: EffectiveComparisonDto;
  draftFirstCome?: boolean;
  deadline?: string | null;
}>();
const scope = computed(() => {
  const data = props.preview;
  const [visibility] = audience(data);
  return {
    visibility,
    notice: recruitmentNotice(data, "current"),
    registration:
      previewRegistration(data.registrationModeCode) +
      (data.registrationModeCode === "open_apply" ? "，报名不保证录取" : "")
  };
});
const arrangements = computed(() => {
  const data = props.preview;
  const same = linked(data);
  const details = same
    ? []
    : data.sessions.map(s => ({
        id: s.sessionId,
        name: s.name,
        ...readSchedule(data, s.sessionId)
      }));
  return [
    {
      id: "",
      name: same ? "整场安排 · " + data.sessions[0].name : "活动概览",
      ...data.overview
    },
    ...details
  ];
});
function period(startAt: string, endAt: string) {
  const start = scheduleTime(startAt);
  const end = scheduleTime(endAt);
  return (
    start +
    " – " +
    (start.slice(0, 10) === end.slice(0, 10) ? end.slice(11) : end)
  );
}
</script>

<template>
  <section class="publish-facts">
    <h3>{{ preview.title }}</h3>
    <p class="publish-org">
      {{ preview.organizationName }} · 共 {{ preview.sessions.length }} 场 ·
      北京时间
    </p>
    <section
      v-for="item in arrangements"
      :key="item.id"
      class="publish-arrangement"
    >
      <h4>{{ item.name }}</h4>
      <p class="publish-time">
        <strong>{{ period(item.startAt, item.endAt) }}</strong>
        <span>{{
          item.capacity == null ? "不限人数" : item.capacity + " 人"
        }}</span>
      </p>
      <p>{{ item.location }}</p>
      <p v-if="item.locationSupplement">
        {{ preview.isOnline ? "参与说明" : "具体集合点" }} ·
        {{ item.locationSupplement }}
      </p>
    </section>
    <dl>
      <dt>谁能看到</dt>
      <dd>{{ scope.visibility }}</dd>
      <dt>报名截止</dt>
      <dd>{{ deadlineText(deadline) }}</dd>
      <dt>报名方式</dt>
      <dd>
        {{ scope.registration
        }}<template v-if="preview.registrationModeCode === 'invitation_only'"
          >，本次不会发出邀请</template
        >
      </dd>
      <template
        v-if="draftFirstCome && preview.registrationModeCode === 'open_apply'"
      >
        <dt>当前草稿</dt>
        <dd>先到先得，符合条件的申请可能直接录取或进入候补。</dd>
      </template>
      <template v-if="preview.requiresInsurance">
        <dt>保险要求</dt>
        <dd>参加须有有效保险</dd>
      </template>
      <dt>招募通知</dt>
      <dd>{{ scope.notice }}</dd>
    </dl>
  </section>
</template>

<style scoped lang="scss">
.publish-facts {
  line-height: 1.55;
  color: var(--el-text-color-regular);
  overflow-wrap: anywhere;

  h3,
  strong {
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  h3 {
    font-size: 18px;
  }

  h4,
  .publish-org,
  dt {
    font-size: 13px;
    color: var(--el-text-color-regular);
  }

  .publish-org {
    margin-top: 3px;
  }

  .publish-arrangement,
  dl {
    padding-top: 12px;
    margin-top: 12px;
    border-top: 1px solid var(--el-border-color-lighter);
  }

  .publish-time {
    display: flex;
    flex-wrap: wrap;
    gap: 0 14px;
    align-items: baseline;
    margin-block: 3px;
    font-variant-numeric: tabular-nums;
  }

  strong {
    font-size: 16px;
  }

  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 6px 18px;
    align-items: baseline;
  }

  dd {
    margin: 0;
    color: var(--el-text-color-primary);
  }
}
</style>
