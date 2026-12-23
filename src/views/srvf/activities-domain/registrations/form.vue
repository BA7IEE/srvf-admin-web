<script setup lang="ts">
import { ref, computed } from "vue";
import ReCol from "@/components/ReCol";
import type { FormRules } from "element-plus";
import MemberSearchSelect from "@/views/srvf/components/member-search-select.vue";

/**
 * 代报名弹窗表单模型（对齐后端 `CreateRegistrationDto`，见 @/api/srvf-registration）。
 * 本轮仅 `memberId`（必填）；`extras`（扩展 Json）本轮不做,不放进表单也不提交。
 */
export type RegistrationFormModel = {
  /** 目标队员 Member.id（必填；8–64） */
  memberId: string;
  /** 活动岗位 id（活动配了岗位就必填，否则后端返 21035；无岗位活动留空） */
  activityPositionId: string;
};

/** 岗位下拉选项（value = activityPositionId；空数组 = 该活动没配岗位） */
export type PositionOption = { label: string; value: string };

const props = withDefaults(
  defineProps<{
    formInline?: RegistrationFormModel;
    /** 该活动的岗位下拉；**非空即代表这个活动按岗位报名，岗位必选** */
    positionOptions?: PositionOption[];
  }>(),
  {
    formInline: () => ({ memberId: "", activityPositionId: "" }),
    positionOptions: () => []
  }
);

/** 有岗位就必选——后端对有岗位活动缺 activityPositionId 直接返 21035 */
const positionRequired = computed(() => props.positionOptions.length > 0);

const ruleFormRef = ref();
const newFormInline = ref(props.formInline);

const rules = computed<FormRules>(() => ({
  memberId: [
    { required: true, message: "请选择代报名队员", trigger: "change" }
  ],
  activityPositionId: [
    {
      required: positionRequired.value,
      message: "本活动按岗位报名，请选择岗位",
      trigger: "change"
    }
  ]
}));

function getRef() {
  return ruleFormRef.value;
}

defineExpose({ getRef });
</script>

<template>
  <el-form
    ref="ruleFormRef"
    :model="newFormInline"
    :rules="rules"
    label-width="96px"
  >
    <el-alert
      class="mb-3"
      title="仅使用原报名方式的活动支持代报名。其他活动请队员先在手机端报名，再到后台办理录取。"
      type="info"
      show-icon
      :closable="false"
    />
    <el-row :gutter="30">
      <re-col>
        <el-form-item label="代报名队员" prop="memberId">
          <MemberSearchSelect v-model="newFormInline.memberId" active-only />
        </el-form-item>
      </re-col>

      <!-- 岗位:只有配了岗位的活动才出这一项,且此时必选 -->
      <re-col v-if="positionRequired">
        <el-form-item label="报名岗位" prop="activityPositionId">
          <el-select
            v-model="newFormInline.activityPositionId"
            class="w-full!"
            clearable
            filterable
            placeholder="本活动按岗位报名，请选择岗位"
          >
            <el-option
              v-for="opt in positionOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
      </re-col>
    </el-row>
  </el-form>
</template>
