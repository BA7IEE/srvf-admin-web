<script setup lang="ts">
import { fileFormats, attachmentOwners } from "./utils/labels";
import { ref } from "vue";

/** 附件类型配置表单。code 仅创建时可填(更新禁改)。 */
export type TypeFormModel = {
  isEdit: boolean;
  code: string;
  displayName: string;
  description: string;
  ownerTable: string;
  defaultMaxSizeBytes: number | undefined;
  defaultMimeWhitelist: string[];
};

const props = withDefaults(defineProps<{ formInline?: TypeFormModel }>(), {
  formInline: () => ({
    isEdit: false,
    code: "",
    displayName: "",
    description: "",
    ownerTable: "",
    defaultMaxSizeBytes: undefined,
    defaultMimeWhitelist: []
  })
});
const model = ref(props.formInline);
const formRef = ref();

const rules = {
  code: [{ required: true, message: "请填写附件类型编号", trigger: "blur" }],
  displayName: [{ required: true, message: "请填写显示名", trigger: "blur" }],
  ownerTable: [{ required: true, message: "请选择附件归属", trigger: "blur" }]
};

function getRef() {
  return formRef.value;
}
defineExpose({ getRef });
</script>

<template>
  <el-form ref="formRef" :model="model" :rules="rules" label-width="120px">
    <el-form-item v-if="!model.isEdit" label="类型编号" prop="code">
      <el-input
        v-model="model.code"
        placeholder="请输入 3 至 32 位小写字母或数字，可用短横线连接"
      />
    </el-form-item>
    <el-form-item label="显示名" prop="displayName">
      <el-input v-model="model.displayName" maxlength="100" />
    </el-form-item>
    <el-form-item label="附件归属" prop="ownerTable">
      <el-select v-model="model.ownerTable" placeholder="请选择附件所属的业务">
        <el-option
          v-for="[key, name] in attachmentOwners"
          :key="key"
          :value="key"
          :label="name"
        />
        <el-option
          v-if="model.ownerTable && !attachmentOwners.has(model.ownerTable)"
          :value="model.ownerTable"
          label="其他归属"
        />
      </el-select>
    </el-form-item>
    <el-form-item label="默认大小上限">
      <el-input-number
        v-model="model.defaultMaxSizeBytes"
        :min="0"
        placeholder="字节"
      />
    </el-form-item>
    <el-form-item label="允许上传的格式">
      <el-select
        v-model="model.defaultMimeWhitelist"
        multiple
        filterable
        default-first-option
        placeholder="可选择多种格式"
        class="w-full!"
      >
        <el-option
          v-for="[key, name] in fileFormats"
          :key="key"
          :value="key"
          :label="name"
        />
        <el-option
          v-for="(item, index) in model.defaultMimeWhitelist.filter(
            m => !fileFormats.has(m)
          )"
          :key="item"
          :value="item"
          :label="'其他格式 ' + (index + 1)"
        />
      </el-select>
    </el-form-item>
    <details class="mb-3">
      <summary class="cursor-pointer">技术详情（仅排查用）</summary>
      <el-form-item label="自定义归属"
        ><el-input v-model="model.ownerTable" placeholder="所属业务编号"
      /></el-form-item>
      <el-form-item label="自定义格式"
        ><el-select
          v-model="model.defaultMimeWhitelist"
          multiple
          filterable
          allow-create
          default-first-option
          placeholder="输入文件格式后按回车键确认"
      /></el-form-item>
    </details>
    <el-form-item label="描述">
      <el-input v-model="model.description" type="textarea" :rows="2" />
    </el-form-item>
  </el-form>
</template>
