<script setup lang="ts">
import { ref } from "vue";
import type { FormRules } from "element-plus";

export type RoleFormModel = {
  code: string;
  displayName: string;
  description: string;
};

const props = withDefaults(
  defineProps<{
    formInline?: RoleFormModel;
    isEdit?: boolean;
  }>(),
  {
    formInline: () => ({ code: "", displayName: "", description: "" }),
    isEdit: false
  }
);

const form = props.formInline;
const formRef = ref();

const rules: FormRules = {
  code: [
    { required: true, message: "请填写角色标识", trigger: "blur" },
    {
      pattern: /^[a-z][a-z0-9-]{2,31}$/,
      message: "请用小写字母开头，填写 3 到 32 个小写字母、数字或短横线",
      trigger: "blur"
    }
  ],
  displayName: [
    { required: true, message: "请输入角色显示名", trigger: "blur" },
    { max: 50, message: "最长 50 字", trigger: "blur" }
  ]
};

function getRef() {
  return formRef.value;
}
defineExpose({ getRef });
</script>

<template>
  <el-form ref="formRef" :model="form" :rules="rules" label-width="96px">
    <details v-if="props.isEdit">
      <summary>技术详情（仅排查用）</summary>
      <p>角色标识（英文，创建后不可改） {{ form.code }}</p>
    </details>
    <el-form-item
      v-else
      label="角色标识（英文，创建后不可改）"
      label-width="auto"
      prop="code"
    >
      <el-input
        v-model="form.code"
        clearable
        placeholder="用小写字母开头，可加数字和短横线"
        :disabled="props.isEdit"
      />
    </el-form-item>
    <el-form-item label="显示名" prop="displayName">
      <el-input
        v-model="form.displayName"
        clearable
        placeholder="如 部门部长"
      />
    </el-form-item>
    <el-form-item label="描述" prop="description">
      <el-input
        v-model="form.description"
        type="textarea"
        :rows="3"
        placeholder="请简要说明角色用途（选填）"
      />
    </el-form-item>
  </el-form>
</template>
