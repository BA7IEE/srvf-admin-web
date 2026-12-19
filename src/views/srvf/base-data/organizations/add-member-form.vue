<script setup lang="ts">
import { ref } from "vue";
import ReCol from "@/components/ReCol";
import type { FormRules } from "element-plus";
import { MEMBERSHIP_TYPE_LABEL } from "@/api/srvf-membership";
import MemberSearchSelect from "@/views/srvf/components/member-search-select.vue";

/** 组织侧"添加成员"弹窗表单模型（对齐 CreateMembershipDto，见 @/api/srvf-membership）。 */
export type AddMemberFormModel = {
  memberId: string;
  membershipType: string;
  reason: string;
};

const props = withDefaults(
  defineProps<{
    formInline?: AddMemberFormModel;
  }>(),
  {
    formInline: () => ({
      memberId: "",
      membershipType: "PRIMARY",
      reason: ""
    })
  }
);

const ruleFormRef = ref();
const newFormInline = ref(props.formInline);

const membershipTypeOptions = Object.entries(MEMBERSHIP_TYPE_LABEL).map(
  ([value, label]) => ({ value, label })
);

const rules: FormRules = {
  memberId: [{ required: true, message: "请选择队员", trigger: "change" }],
  membershipType: [
    { required: true, message: "请选择归属类型", trigger: "change" }
  ]
};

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
    <re-col>
      <el-form-item label="队员" prop="memberId">
        <MemberSearchSelect v-model="newFormInline.memberId" active-only />
      </el-form-item>
    </re-col>
    <re-col>
      <el-form-item label="归属类型" prop="membershipType">
        <el-select v-model="newFormInline.membershipType" class="w-full!">
          <el-option
            v-for="opt in membershipTypeOptions"
            :key="opt.value"
            :label="opt.label"
            :value="opt.value"
          />
        </el-select>
        <p
          v-if="newFormInline.membershipType === 'PRIMARY'"
          class="mt-1 text-xs"
        >
          已有主属的队员，请到队员档案的「组织归属」办理迁移。
        </p>
      </el-form-item>
    </re-col>
    <re-col>
      <el-form-item label="原因">
        <el-input
          v-model="newFormInline.reason"
          type="textarea"
          :rows="2"
          maxlength="200"
          placeholder="可空；说明编入原因"
        />
      </el-form-item>
    </re-col>
  </el-form>
</template>
