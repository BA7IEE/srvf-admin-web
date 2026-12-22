<script setup lang="ts">
import { ref } from "vue";
import {
  activityVisibilityLabel,
  type ActivityVisibility
} from "./components/participation-settings";

export type PublishConfirmModel = {
  /** 活动标题（只读展示） */
  title: string;
  visibilityCode: ActivityVisibility | null;
  /** 本活动是否要求保险（后端 `requiresInsurance`，只读展示） */
  requiresInsurance: boolean;
};

const props = withDefaults(
  defineProps<{
    formInline?: PublishConfirmModel;
  }>(),
  {
    formInline: () => ({
      title: "",
      visibilityCode: null,
      requiresInsurance: false
    })
  }
);

const newFormInline = ref(props.formInline);
</script>

<template>
  <div class="flex flex-col gap-4">
    <p class="text-sm/6">
      确定要提交活动「<span class="font-medium">{{ newFormInline.title }}</span
      >」的发布操作吗？如需审核，审核通过后才会按活动设置显示和接受报名。
    </p>

    <p>
      活动可见范围　{{
        activityVisibilityLabel(newFormInline.visibilityCode) ?? "无法识别"
      }}
    </p>
    <el-alert
      :type="newFormInline.requiresInsurance ? 'warning' : 'info'"
      :closable="false"
      show-icon
    >
      <template #title>
        {{
          newFormInline.requiresInsurance
            ? "本活动要求保险"
            : "本活动不要求保险"
        }}
      </template>
      <template #default>
        <span class="text-xs/5">
          {{
            newFormInline.requiresInsurance
              ? "报名时会校验队员持有覆盖活动日期的有效保险，没有保险的队员将无法通过审批。"
              : "报名时不校验保险。如果这次活动其实需要保险，请先返回编辑活动、打开「要求保险」再发布。"
          }}
        </span>
      </template>
    </el-alert>
  </div>
</template>
