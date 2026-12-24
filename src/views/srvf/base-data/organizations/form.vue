<script setup lang="ts">
import { computed, ref } from "vue";
import ReCol from "@/components/ReCol";
import type { FormRules } from "element-plus";

/**
 * 组织节点弹窗表单模型（对齐后端 Create/UpdateOrganizationDto）。
 * 注意：**不含 parentId** —— 父级由上下文决定（工具栏=根 / 行内"新增子节点"=该行 id），
 * 后端禁改父级，前端不暴露、不修改。
 */
export type OrgFormModel = {
  name: string;
  /** 组织缩写（可选） */
  code: string;
  nodeTypeCode: string;
  sortOrder: number;
};

export type NodeTypeState =
  | "loading"
  | "ready"
  | "empty"
  | "forbidden"
  | "failed";

const props = withDefaults(
  defineProps<{
    formInline?: OrgFormModel;
    nodeTypeOptions: Array<{ label: string; value: string }>;
    nodeTypeState: NodeTypeState;
    originalNodeType?: string;
    originalNodeLabel?: string;
    retryNodeTypes: () => void;
  }>(),
  {
    formInline: () => ({
      name: "",
      code: "",
      nodeTypeCode: "",
      sortOrder: 0
    })
  }
);

const ruleFormRef = ref();
const newFormInline = ref(props.formInline);
const hasOption = (value?: string) =>
  props.nodeTypeOptions.some(option => option.value === value);
const showOriginal = computed(
  () => !!props.originalNodeType && !hasOption(props.originalNodeType)
);
const nodeTypeHint = computed(
  () =>
    ({
      loading: "正在加载节点类别…",
      ready: "",
      empty: "没有可用的节点类别，请联系管理员配置",
      forbidden: "无权读取节点类别，请联系管理员",
      failed: "节点类别加载失败，请重试"
    })[props.nodeTypeState]
);

function canSubmitNodeType() {
  const value = newFormInline.value.nodeTypeCode;
  return !!value && (value === props.originalNodeType || hasOption(value));
}

const rules: FormRules = {
  name: [{ required: true, message: "请输入节点名", trigger: "blur" }],
  code: [
    {
      pattern: /^[A-Z0-9-]+$/,
      message: "大写字母 / 数字 / 连字符",
      trigger: "blur"
    }
  ],
  nodeTypeCode: [
    { required: true, message: "请选择节点类别", trigger: "change" }
  ]
};

function getRef() {
  return ruleFormRef.value;
}

defineExpose({ getRef, canSubmitNodeType });
</script>

<template>
  <el-form
    ref="ruleFormRef"
    :model="newFormInline"
    :rules="rules"
    label-width="96px"
  >
    <el-row :gutter="30">
      <re-col>
        <el-form-item label="节点名" prop="name">
          <el-input
            v-model="newFormInline.name"
            clearable
            placeholder="请输入节点名"
          />
        </el-form-item>
      </re-col>
      <re-col>
        <el-form-item label="组织缩写" prop="code">
          <el-input
            v-model="newFormInline.code"
            clearable
            placeholder="可选；大写字母 / 数字 / 连字符，全局唯一"
          />
        </el-form-item>
      </re-col>
      <re-col>
        <el-form-item label="节点类别" prop="nodeTypeCode">
          <el-select
            v-model="newFormInline.nodeTypeCode"
            class="w-full!"
            :disabled="nodeTypeState !== 'ready'"
            :loading="nodeTypeState === 'loading'"
            clearable
            filterable
            placeholder="选择节点类别（队 / 部 / 组…）"
          >
            <el-option
              v-if="showOriginal"
              :label="
                originalNodeLabel && originalNodeLabel !== originalNodeType
                  ? originalNodeLabel
                  : '保留原类别'
              "
              :value="originalNodeType"
              disabled
            />
            <el-option
              v-for="opt in nodeTypeOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
          <div v-if="nodeTypeHint" class="flex flex-wrap items-center gap-x-2">
            <span role="status">{{ nodeTypeHint }}</span>
            <el-button
              v-if="nodeTypeState === 'failed'"
              link
              type="primary"
              @click="retryNodeTypes()"
            >
              重试
            </el-button>
          </div>
        </el-form-item>
      </re-col>
      <re-col>
        <el-form-item label="排序">
          <el-input-number
            v-model="newFormInline.sortOrder"
            :min="0"
            class="w-full!"
            controls-position="right"
            placeholder="排序权重（默认 0）"
          />
        </el-form-item>
      </re-col>
    </el-row>
  </el-form>
</template>
