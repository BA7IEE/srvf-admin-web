<script setup lang="ts">
import { computed } from "vue";
import { changeVisibility, participationProblem } from "../simple/state";
import type {
  ActivityVisibility,
  RegistrationMode
} from "./participation-settings";

const props = defineProps<{
  organization?: string;
  inheritable?: boolean;
  firstCome?: boolean;
  registrationIssue?: string;
  originalMode?: RegistrationMode | null;
}>();
const visibility = defineModel<ActivityVisibility>("visibility");
const registration = defineModel<RegistrationMode>("registrationMode");
const audience = computed({
  get: () => visibility.value,
  set: (value: ActivityVisibility) => {
    const next = changeVisibility(
      {
        visibilityCode: visibility.value,
        registrationModeCode: registration.value
      },
      value
    );
    registration.value = next.registrationModeCode;
    visibility.value = value;
  }
});
const problem = computed(() =>
  participationProblem({
    visibilityCode: visibility.value,
    registrationModeCode: registration.value
  })
);
const scope = computed(() => {
  if (visibility.value === "department")
    return (
      "仅本部门可见" +
      (props.organization ? " · " + props.organization : "，以承办组织为准") +
      "。部门外有有效邀请的队员也可查看。"
    );
  if (visibility.value === "invitation")
    return "仅受邀人可见。要开放申请，请先调整可见范围。";
  return "全队可见，报名资格另行核对。";
});
</script>

<template>
  <section aria-label="发布范围与报名" class="participation">
    <div class="choice-line">
      <strong>谁能看</strong>
      <el-radio-group v-model="audience" aria-label="谁能看">
        <el-radio value="internal">全队</el-radio>
        <el-radio value="department">本部门</el-radio>
        <el-radio value="invitation">仅受邀人</el-radio>
      </el-radio-group>
      <p>{{ scope }}</p>
    </div>
    <div class="choice-line">
      <strong>谁能申请</strong>
      <el-radio-group v-model="registration" aria-label="谁能申请">
        <el-radio value="open_apply" :disabled="visibility === 'invitation'"
          >开放申请</el-radio
        >
        <el-radio value="invitation_only">仅限邀请</el-radio>
        <el-radio v-if="originalMode === 'admin_only'" value="admin_only"
          >由管理员安排</el-radio
        >
        <el-radio v-if="originalMode === 'paused'" value="paused"
          >暂停报名</el-radio
        >
      </el-radio-group>
      <p v-if="problem || registrationIssue" role="alert">
        {{ problem || registrationIssue }}
      </p>
      <p v-else-if="registration === 'open_apply'">
        可见范围内符合条件的队员可申请。{{
          firstCome
            ? "先到先得，有名额可能直接录取，满额可能候补。"
            : "申请不保证录取。"
        }}
      </p>
      <p v-else-if="registration === 'invitation_only'">
        这里不发送邀请。受邀队员仍需符合报名条件。
      </p>
      <p v-else-if="!registration">
        {{
          inheritable
            ? "未选择时沿用模板，建稿后请核对实际报名方式。"
            : "原稿未列明报名方式，未选择时保留原设置。"
        }}
      </p>
      <p v-else>保留原稿的报名方式。</p>
    </div>
    <div class="notice-line">
      <strong>招募通知</strong>
      <p>
        保存和送审不会招募。{{
          registrationIssue
            ? "请先核对报名方式。"
            : registration === "open_apply"
              ? "发布时可能通知可见范围内的队员。收到通知不代表被邀请或录取。"
              : "发布时是否招募以最终设置为准。"
        }}
      </p>
    </div>
  </section>
</template>

<style scoped lang="scss">
.participation {
  padding-block: 4px 14px;
  margin-bottom: 16px;
  container-type: inline-size;
  border-block: 1px solid var(--el-border-color-lighter);

  strong {
    display: block;
    font-size: 14px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  p {
    grid-column: 2;
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--el-text-color-regular);
    overflow-wrap: anywhere;
  }

  [role="alert"] {
    color: var(--el-color-danger);
  }

  :deep(.el-radio) {
    min-height: 44px;
    margin-right: 0;
  }

  :deep(.el-radio-group) {
    column-gap: clamp(14px, 5cqi, 32px);
  }

  :deep(.el-radio:has(:focus-visible)) {
    outline: 2px solid var(--el-color-primary);
    outline-offset: 2px;
    border-radius: 4px;
  }
}

.choice-line,
.notice-line {
  display: grid;
  grid-template-columns: 82px minmax(0, 1fr);
  align-items: center;
  margin-top: 6px;
}

.notice-line {
  align-items: start;
  margin-top: 14px;
  line-height: 21px;
}

@container (max-width: 400px) {
  .choice-line,
  .notice-line {
    display: block;
    margin-top: 14px;
  }

  .notice-line p {
    margin-top: 4px;
  }
}
</style>
