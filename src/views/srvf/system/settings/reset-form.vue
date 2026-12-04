<script setup lang="ts">
import { ref, computed } from "vue";

/** 三种凭证共用弹窗，阿里云仅改变字段标签和掩码。 */
export type ResetFormModel = {
  secretId: string;
  secretKey: string;
  appSecret: string;
};

const props = withDefaults(
  defineProps<{
    formInline?: ResetFormModel;
    mode?: "cloud" | "aliyun" | "wechat";
  }>(),
  {
    formInline: () => ({ secretId: "", secretKey: "", appSecret: "" }),
    mode: "cloud"
  }
);
const model = ref(props.formInline);
const formRef = ref();

const idLabel = computed(() =>
  props.mode === "aliyun" ? "AccessKeyId" : "SecretId"
);
const keyLabel = computed(() =>
  props.mode === "aliyun" ? "AccessKeySecret" : "SecretKey"
);

const rules = computed(() =>
  props.mode === "wechat"
    ? {
        appSecret: [
          { required: true, message: "请填写 AppSecret", trigger: "blur" }
        ]
      }
    : {
        secretId: [
          {
            required: true,
            message: `请填写 ${idLabel.value}`,
            trigger: "blur"
          }
        ],
        secretKey: [
          {
            required: true,
            message: `请填写 ${keyLabel.value}`,
            trigger: "blur"
          }
        ]
      }
);

function getRef() {
  return formRef.value;
}
defineExpose({ getRef });
</script>

<template>
  <el-form
    ref="formRef"
    :model="model"
    :rules="rules"
    :label-width="mode === 'aliyun' ? '135px' : '92px'"
  >
    <template v-if="mode !== 'wechat'">
      <el-form-item :label="idLabel" prop="secretId">
        <el-input
          v-model="model.secretId"
          :type="mode === 'aliyun' ? 'password' : 'text'"
          autocomplete="off"
        />
      </el-form-item>
      <el-form-item :label="keyLabel" prop="secretKey">
        <el-input
          v-model="model.secretKey"
          type="password"
          :show-password="mode !== 'aliyun'"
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
.reset-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
