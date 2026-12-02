<script setup lang="ts">
import { ref, computed } from "vue";
import {
  VISIBILITY_OPTIONS,
  CHANNEL_OPTIONS,
  type NotificationVisibility,
  type WechatTemplate,
  type NotificationChannel
} from "@/api/srvf-notification";

/** 通知撰写表单(镜像 CMS content)。可见性=department 时显示「可见部门」;正文为纯文本 textarea。 */
export type NotificationFormModel = {
  title: string;
  body: string;
  notificationTypeCode: string;
  visibilityCode: NotificationVisibility;
  visibleOrganizationIds: string[];
  channels: NotificationChannel[];
  pinned: boolean;
};
type Option = { label: string; value: string };

const props = withDefaults(
  defineProps<{
    formInline?: NotificationFormModel;
    typeOptions?: Option[];
    orgOptions?: Option[];
    typeStatus?: "idle" | "loading" | "ready" | "failed";
    templates?: WechatTemplate[];
    wecomStatus?: string;
    smsStatus?: string;
    published?: boolean;
  }>(),
  {
    formInline: () => ({
      title: "",
      body: "",
      notificationTypeCode: "",
      visibilityCode: "member",
      visibleOrganizationIds: [],
      channels: ["in-app"],
      pinned: false
    }),
    typeOptions: () => [],
    orgOptions: () => []
  }
);
const emit = defineEmits<{ retryTypes: [] }>();
const model = ref(props.formInline);
const formRef = ref();

const isDept = computed(() => model.value.visibilityCode === "department");
const wechatStatus = computed(() => {
  const code = model.value.notificationTypeCode;
  if (!code || !props.templates) return "模板状态未知";
  const template = props.templates.find(
    item => item.notificationTypeCode === code
  );
  if (!template?.enabled || !template.templateId)
    return "该类型没有启用的可用模板，不会发送小程序提醒";
  return "该类型的模板已启用，不代表提醒会送达";
});

const rules = {
  title: [{ required: true, message: "请填写标题", trigger: "blur" }],
  body: [{ required: true, message: "请填写正文", trigger: "blur" }],
  notificationTypeCode: [
    {
      required: true,
      message: "请选择通知类型或输入已知编码",
      trigger: "change"
    },
    { max: 64, message: "通知类型编码不能超过 64 个字符", trigger: "change" }
  ],
  visibilityCode: [
    { required: true, message: "请选择可见性", trigger: "change" }
  ]
};

function getRef() {
  return formRef.value;
}
defineExpose({ getRef });
</script>

<template>
  <p class="mb-3 text-sm">
    <template v-if="published">
      保存修改不发送提醒。更改内容、类型、可见范围或渠道后会退回草稿，仅改置顶不会。
    </template>
    <template v-else
      >保存草稿不会发送提醒。要让目标受众看到通知，请保存后在列表发布。</template
    >
  </p>
  <el-form ref="formRef" :model="model" :rules="rules" label-width="88px">
    <el-form-item label="标题" prop="title">
      <el-input v-model="model.title" maxlength="200" />
    </el-form-item>
    <el-form-item label="通知类型" prop="notificationTypeCode">
      <el-input
        v-if="typeStatus === 'failed'"
        key="type-code"
        v-model="model.notificationTypeCode"
        maxlength="64"
        placeholder="输入已知的启用编码"
      />
      <el-select
        v-else
        key="type-select"
        v-model="model.notificationTypeCode"
        filterable
        :loading="typeStatus === 'loading'"
        allow-create
        default-first-option
        placeholder="选择或输入编码"
        class="w-full!"
      >
        <el-option
          v-for="o in typeOptions"
          :key="o.value"
          :label="o.label"
          :value="o.value"
        />
      </el-select>
      <div
        v-if="typeStatus === 'failed'"
        class="mt-1 w-full text-xs leading-relaxed"
      >
        <span role="status">未能加载通知类型。</span>
        <el-button link type="primary" @click="emit('retryTypes')"
          >重试加载类型</el-button
        >
      </div>
      <p class="mt-1 w-full text-xs leading-relaxed">
        可补录已知的启用编码，保存时由系统校验。
      </p>
    </el-form-item>
    <el-form-item label="目标受众" prop="visibilityCode">
      <el-select v-model="model.visibilityCode" class="w-full!">
        <el-option
          v-for="o in VISIBILITY_OPTIONS"
          :key="o.value"
          :label="o.label"
          :value="o.value"
        />
      </el-select>
    </el-form-item>
    <el-form-item v-if="isDept" label="可见部门">
      <el-select
        v-model="model.visibleOrganizationIds"
        multiple
        filterable
        placeholder="指定可见部门"
        class="w-full!"
      >
        <el-option
          v-for="o in orgOptions"
          :key="o.value"
          :label="o.label"
          :value="o.value"
        />
      </el-select>
    </el-form-item>
    <el-form-item label="正文" prop="body">
      <el-input
        v-model="model.body"
        type="textarea"
        :rows="6"
        maxlength="2000"
        show-word-limit
      />
    </el-form-item>
    <el-form-item label="渠道">
      <el-select
        v-model="model.channels"
        multiple
        class="w-full!"
        placeholder="可选其他提醒渠道"
      >
        <el-option
          v-for="o in CHANNEL_OPTIONS"
          :key="o.value"
          :label="o.value === 'in-app' ? '站内（发布后可见）' : o.label"
          :value="o.value"
        />
      </el-select>
      <ul class="mt-2 space-y-1 text-xs leading-relaxed">
        <li><strong>站内：</strong>发布后对目标受众可见，始终包含。</li>
        <li>
          <strong>微信小程序：</strong>发布时尝试提醒可见且有订阅额度的队员。{{
            wechatStatus
          }}。
        </li>
        <li>
          <strong>企业微信：</strong
          >启用时才在发布时尝试提醒可见且已绑定的队员。{{ wecomStatus }}。
        </li>
        <li>
          <strong>短信：</strong
          >不随发布发送。选中后可在发布后的列表中手动发起，面向可见且有手机号的队员，按条计费并需确认。{{
            smsStatus
          }}。
        </li>
        <li>两种微信提醒独立，发布成功不代表提醒已送达。</li>
      </ul>
    </el-form-item>
    <el-form-item label="置顶">
      <el-switch v-model="model.pinned" />
    </el-form-item>
  </el-form>
</template>

<style>
.srvf-notification-form-body {
  max-height: calc(90dvh - 110px);
  overflow-y: auto;
}
</style>
