<script setup lang="ts">
import ReCol from "@/components/ReCol";
import { ref, computed } from "vue";
import { VISIBILITY_OPTIONS, type ContentVisibility } from "@/api/srvf-content";
import MarkdownEditor from "./markdown-editor.vue";

/** 内容编辑表单。可见性=department 时显示「可见部门」多选;tags 为可创建多选(回车添加)。 */
export type ContentFormModel = {
  title: string;
  summary: string;
  body: string;
  contentTypeCode: string;
  visibilityCode: ContentVisibility;
  visibleOrganizationIds: string[];
  tags: string[];
  pinned: boolean;
};
type Option = { label: string; value: string };

const props = withDefaults(
  defineProps<{
    formInline?: ContentFormModel;
    typeOptions?: Option[];
    typeOptionsComplete?: boolean;
    originalType?: string;
    orgOptions?: Option[];
    orgOptionsDenied?: boolean;
    contentId?: string;
    ensureUploadContentId?: () => Promise<string>;
    resolveImages?: (body: string) => Promise<Record<string, string>>;
  }>(),
  {
    formInline: () => ({
      title: "",
      summary: "",
      body: "",
      contentTypeCode: "",
      visibilityCode: "member",
      visibleOrganizationIds: [],
      tags: [],
      pinned: false
    }),
    typeOptions: () => [],
    typeOptionsComplete: false,
    originalType: "",
    orgOptions: () => [],
    orgOptionsDenied: false,
    contentId: ""
  }
);
const model = ref(props.formInline);
const formRef = ref();
const editorRef = ref<InstanceType<typeof MarkdownEditor>>();

const isDept = computed(() => model.value.visibilityCode === "department");
const showOriginalType = computed(
  () =>
    props.typeOptionsComplete &&
    props.originalType &&
    !props.typeOptions.some(option => option.value === props.originalType)
);

const rules = {
  title: [{ required: true, message: "请填写标题", trigger: "blur" }],
  body: [{ required: true, message: "请填写正文", trigger: "blur" }],
  contentTypeCode: [
    { required: true, message: "请选择内容类型", trigger: "change" }
  ],
  visibilityCode: [
    { required: true, message: "请选择可见性", trigger: "change" }
  ]
};

function getRef() {
  return formRef.value;
}
function flushBody() {
  editorRef.value?.flushBody();
}

defineExpose({ getRef, flushBody });
</script>

<template>
  <el-form ref="formRef" :model="model" :rules="rules" label-position="top">
    <el-row :gutter="16">
      <re-col>
        <el-form-item label="标题" prop="title">
          <el-input v-model="model.title" maxlength="200" show-word-limit />
        </el-form-item>
      </re-col>
      <re-col :value="10" :xs="24" :sm="12">
        <el-form-item label="内容类型" prop="contentTypeCode">
          <el-select
            v-model="model.contentTypeCode"
            filterable
            :allow-create="!typeOptionsComplete"
            default-first-option
            :disabled="typeOptionsComplete && !typeOptions.length"
            :placeholder="
              typeOptions.length || typeOptionsComplete
                ? '选择内容类型'
                : '输入已有的内容类型编码'
            "
            class="w-full!"
          >
            <el-option
              v-if="showOriginalType"
              :value="originalType"
              label="沿用原类型"
            />
            <el-option
              v-for="o in typeOptions"
              :key="o.value"
              :label="o.label"
              :value="o.value"
            />
          </el-select>
          <p
            v-if="!typeOptionsComplete"
            class="mt-1 text-xs text-(--el-text-color-secondary)"
          >
            未能读取完整的内容类型。如已获得类型编码，可直接输入。
          </p>
          <p
            v-else-if="!typeOptions.length"
            class="mt-1 text-xs text-(--el-color-warning-dark-2)"
          >
            暂无可用类型，请联系管理员启用后再选择。
          </p>
        </el-form-item>
      </re-col>
      <re-col :value="10" :xs="24" :sm="12">
        <el-form-item label="可见性" prop="visibilityCode">
          <el-select v-model="model.visibilityCode" class="w-full!">
            <el-option
              v-for="o in VISIBILITY_OPTIONS"
              :key="o.value"
              :label="o.label"
              :value="o.value"
            />
          </el-select>
        </el-form-item>
      </re-col>
      <re-col :value="4" :xs="24" :sm="24">
        <el-form-item label="置顶">
          <el-switch v-model="model.pinned" />
        </el-form-item>
      </re-col>
      <re-col v-if="isDept">
        <el-form-item label="可见部门">
          <el-select
            v-model="model.visibleOrganizationIds"
            :disabled="orgOptionsDenied"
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
          <p
            v-if="orgOptionsDenied"
            class="mt-1 text-xs text-(--el-color-danger)"
            role="alert"
          >
            当前账号缺少组织目录读取权限，请联系管理员。
          </p>
        </el-form-item>
      </re-col>
      <re-col :value="14" :xs="24">
        <el-form-item label="摘要">
          <el-input
            v-model="model.summary"
            type="textarea"
            :rows="2"
            maxlength="500"
            show-word-limit
          />
        </el-form-item>
      </re-col>
      <re-col :value="10" :xs="24">
        <el-form-item label="标签">
          <el-select
            v-model="model.tags"
            multiple
            filterable
            allow-create
            default-first-option
            placeholder="输入标签后回车添加"
            class="w-full!"
          />
        </el-form-item>
      </re-col>
      <re-col>
        <el-form-item label="正文" prop="body">
          <MarkdownEditor
            ref="editorRef"
            v-model="model.body"
            :upload-content-id="contentId"
            :ensure-upload-content-id="ensureUploadContentId"
            :resolve-images="resolveImages"
          />
        </el-form-item>
      </re-col>
    </el-row>
  </el-form>
</template>
