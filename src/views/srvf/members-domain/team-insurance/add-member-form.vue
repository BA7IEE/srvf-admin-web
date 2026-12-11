<script setup lang="ts">
import { ref } from "vue";
import MemberSearchSelect from "@/views/srvf/components/member-search-select.vue";

/** 覆盖名单单加队员：从在队成员中选择。 */
export type AddMemberFormModel = { memberId: string };

const props = withDefaults(
  defineProps<{
    formInline?: AddMemberFormModel;
  }>(),
  {
    formInline: () => ({ memberId: "" })
  }
);
const model = ref(props.formInline);
const formRef = ref();

const rules = {
  memberId: [{ required: true, message: "请选择队员", trigger: "change" }]
};

function getRef() {
  return formRef.value;
}
defineExpose({ getRef });
</script>

<template>
  <el-form ref="formRef" :model="model" :rules="rules" label-width="96px">
    <el-form-item label="队员" prop="memberId">
      <MemberSearchSelect v-model="model.memberId" active-only />
    </el-form-item>
  </el-form>
</template>
