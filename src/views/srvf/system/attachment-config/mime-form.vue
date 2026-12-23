<script setup lang="ts">
import { fileFormats } from "./utils/labels";
import { ref } from "vue";

/** 附件 MIME 配置表单(仅创建;更新只 remark,不在此表单)。 */
export type MimeFormModel = {
  typeConfigId: string;
  mime: string;
  remark: string;
};
type Option = { label: string; value: string };

const props = withDefaults(
  defineProps<{ formInline?: MimeFormModel; typeOptions?: Option[] }>(),
  {
    formInline: () => ({ typeConfigId: "", mime: "", remark: "" }),
    typeOptions: () => []
  }
);
const model = ref(props.formInline);
const formRef = ref();

const rules = {
  typeConfigId: [{ required: true, message: "请选择类型", trigger: "change" }],
  mime: [
    { required: true, message: "请选择允许上传的文件格式", trigger: "blur" }
  ]
};

function getRef() {
  return formRef.value;
}
defineExpose({ getRef });
</script>

<template>
  <el-form ref="formRef" :model="model" :rules="rules" label-width="96px">
    <el-form-item label="类型" prop="typeConfigId">
      <el-select
        v-model="model.typeConfigId"
        filterable
        placeholder="所属附件类型"
        class="w-full!"
      >
        <el-option
          v-for="o in typeOptions"
          :key="o.value"
          :label="o.label"
          :value="o.value"
        />
      </el-select>
    </el-form-item>
    <el-form-item label="文件格式" prop="mime">
      <el-select v-model="model.mime" placeholder="请选择文件格式" filterable>
        <el-option
          v-for="[key, name] in fileFormats"
          :key="key"
          :value="key"
          :label="name"
        />
        <el-option
          v-if="model.mime && !fileFormats.has(model.mime)"
          :value="model.mime"
          label="其他格式"
        />
      </el-select>
      <details>
        <summary class="cursor-pointer">技术详情（仅排查用）</summary>
        <el-input v-model="model.mime" placeholder="自定义文件格式" />
      </details>
    </el-form-item>
    <el-form-item label="备注">
      <el-input v-model="model.remark" maxlength="200" />
    </el-form-item>
  </el-form>
</template>
