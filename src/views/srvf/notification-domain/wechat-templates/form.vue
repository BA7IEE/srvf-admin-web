<script setup lang="ts">
import { ref } from "vue";

/** 微信订阅模板配置表单(按通知类型 upsert)。typeLabel/code 仅展示,不可改。 */
export type WechatTemplateFormModel = {
  notificationTypeCode: string;
  typeLabel: string;
  templateId: string;
  enabled: boolean;
  remarks: string;
};

const props = withDefaults(
  defineProps<{ formInline?: WechatTemplateFormModel }>(),
  {
    formInline: () => ({
      notificationTypeCode: "",
      typeLabel: "",
      templateId: "",
      enabled: false,
      remarks: ""
    })
  }
);
const model = ref(props.formInline);
const formRef = ref();

function getRef() {
  return formRef.value;
}
defineExpose({ getRef });
</script>

<template>
  <el-form ref="formRef" :model="model" label-width="96px">
    <el-form-item label="通知类型">
      <div>
        <span>{{ model.typeLabel }}</span>
        <details class="text-sm text-(--el-text-color-regular)">
          <summary class="cursor-pointer">技术详情（仅排查用）</summary>
          <code class="break-all">{{ model.notificationTypeCode }}</code>
        </details>
      </div>
    </el-form-item>
    <el-form-item label="微信模板编号">
      <el-input
        v-model="model.templateId"
        placeholder="请从微信小程序后台复制模板编号"
        clearable
      />
      <p class="text-sm text-(--el-text-color-regular)">
        留空时，这类通知无法通过微信发送。
      </p>
    </el-form-item>
    <el-form-item label="启用微信">
      <el-switch v-model="model.enabled" />
    </el-form-item>
    <el-form-item label="备注">
      <el-input
        v-model="model.remarks"
        type="textarea"
        :rows="2"
        maxlength="200"
      />
    </el-form-item>
  </el-form>
</template>
