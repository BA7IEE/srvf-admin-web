<script setup lang="ts">
import { ref, computed } from "vue";

/** 重置凭证表单。mode=cloud → secretId/secretKey(腾讯云);mode=wechat → appSecret。 */
export type ResetFormModel = {
  secretId: string;
  secretKey: string;
  appSecret: string;
};

const props = withDefaults(
  defineProps<{
    formInline?: ResetFormModel;
    mode?: "cloud" | "sms" | "wechat";
  }>(),
  {
    formInline: () => ({ secretId: "", secretKey: "", appSecret: "" }),
    mode: "cloud"
  }
);
const model = ref(props.formInline);
const formRef = ref();
const smsFields = [
  { key: "secretId", label: "SecretId" },
  { key: "secretKey", label: "SecretKey" }
] as const;
type SmsField = (typeof smsFields)[number]["key"];
const focusedSmsField = ref<SmsField>();

function isUserEdit(event: Event) {
  if (!(event instanceof InputEvent) || !event.isTrusted) return false;
  return (
    ["insertText", "insertFromPaste", "insertCompositionText"].includes(
      event.inputType
    ) || event.inputType.startsWith("delete")
  );
}

function beforeSmsEdit(field: SmsField, event: Event) {
  const input = event.target as HTMLInputElement;
  // 不让手输字符拼接到浏览器静默填入的值上。
  if (!isUserEdit(event) || input.value !== model.value[field]) {
    event.preventDefault();
    input.value = model.value[field];
  }
}

function onSmsEdit(field: SmsField, event: Event) {
  const input = event.target as HTMLInputElement;
  // 自动填充可能跳过 beforeinput，不能通过组件的 v-model 进入请求。
  if (focusedSmsField.value === field && isUserEdit(event)) {
    model.value[field] = input.value;
  } else {
    input.value = model.value[field];
  }
}

const rules = computed(() =>
  props.mode === "wechat"
    ? {
        appSecret: [
          { required: true, message: "请填写 AppSecret", trigger: "blur" }
        ]
      }
    : {
        secretId: [
          { required: true, message: "请填写 SecretId", trigger: "blur" }
        ],
        secretKey: [
          { required: true, message: "请填写 SecretKey", trigger: "blur" }
        ]
      }
);

function getRef() {
  return formRef.value;
}
defineExpose({ getRef });
</script>

<template>
  <el-form ref="formRef" :model="model" :rules="rules" label-width="96px">
    <template v-if="mode === 'sms'">
      <el-form-item
        v-for="field in smsFields"
        :key="field.key"
        :label="field.label"
        :prop="field.key"
      >
        <div
          class="sms-credential-input"
          @beforeinput.capture="beforeSmsEdit(field.key, $event)"
          @input.capture="onSmsEdit(field.key, $event)"
        >
          <el-input
            :model-value="model[field.key]"
            :type="field.key === 'secretKey' ? 'password' : 'text'"
            :show-password="field.key === 'secretKey'"
            :autocomplete="field.key === 'secretKey' ? 'new-password' : 'off'"
            :readonly="focusedSmsField !== field.key"
            @focus="focusedSmsField = field.key"
            @blur="focusedSmsField = undefined"
          />
        </div>
      </el-form-item>
    </template>
    <template v-else-if="mode === 'cloud'">
      <el-form-item label="SecretId" prop="secretId">
        <el-input v-model="model.secretId" autocomplete="off" />
      </el-form-item>
      <el-form-item label="SecretKey" prop="secretKey">
        <el-input
          v-model="model.secretKey"
          type="password"
          show-password
          autocomplete="off"
        />
      </el-form-item>
    </template>
    <el-form-item v-else label="AppSecret" prop="appSecret">
      <el-input
        v-model="model.appSecret"
        type="password"
        show-password
        autocomplete="off"
      />
    </el-form-item>
    <div class="reset-hint">
      凭证仅超级管理员可重置;AES 加密落库,提交后不回显。
    </div>
  </el-form>
</template>

<style scoped lang="scss">
.sms-credential-input {
  width: 100%;
}

.reset-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
