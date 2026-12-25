<script setup lang="ts">
import { ref } from "vue";
import type { ScopeOption } from "./scope";
import type { FormRules } from "element-plus";
import {
  POSITION_CATEGORY_LABEL,
  type PositionCategory,
  type PolicyStatus
} from "@/api/srvf-position";

export type PositionFormModel = {
  code: string;
  applicableOrganizationId: string;
  name: string;
  categoryCode: PositionCategory;
  rank: number;
  isLeadership: boolean;
  allowMultiple: boolean;
  allowConcurrent: boolean;
  sortOrder: number;
  status: PolicyStatus;
  description: string;
};

const props = withDefaults(
  defineProps<{
    formInline?: PositionFormModel;
    isEdit?: boolean;
    scopeEditable?: boolean;
    scopeOptions?: ScopeOption[];
    scopeLabel?: string;
    scopeFailed?: boolean;
  }>(),
  {
    formInline: () => ({
      code: "",
      applicableOrganizationId: "",
      name: "",
      categoryCode: "STAFF" as PositionCategory,
      rank: 0,
      isLeadership: false,
      allowMultiple: true,
      allowConcurrent: false,
      sortOrder: 0,
      status: "ACTIVE" as PolicyStatus,
      description: ""
    }),
    isEdit: false
  }
);

const form = props.formInline;
const formRef = ref();

const rules: FormRules = {
  code: [
    { required: true, message: "请填写职务编号", trigger: "blur" },
    {
      pattern: /^[a-z][a-z0-9-]*$/,
      message: "请用小写字母开头，只能填写小写字母、数字和短横线",
      trigger: "blur"
    }
  ],
  name: [{ required: true, message: "请输入职务名称", trigger: "blur" }],
  categoryCode: [
    { required: true, message: "请选择职务类别", trigger: "change" }
  ]
};

const categoryOptions = Object.keys(POSITION_CATEGORY_LABEL).map(code => ({
  value: code,
  label: POSITION_CATEGORY_LABEL[code]
}));

function getRef() {
  return formRef.value;
}
defineExpose({ getRef });
</script>

<template>
  <el-form ref="formRef" :model="form" :rules="rules" label-width="96px">
    <el-row :gutter="16">
      <el-col :span="12" :xs="24">
        <el-form-item
          label="职务编号（英文，用于系统识别）"
          label-width="auto"
          prop="code"
        >
          <el-input
            v-model="form.code"
            clearable
            placeholder="请用小写字母开头"
            :disabled="props.isEdit"
          />
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="名称" prop="name">
          <el-input v-model="form.name" clearable placeholder="如 队长" />
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="类别" prop="categoryCode">
          <el-select v-model="form.categoryCode" class="w-full">
            <el-option
              v-for="opt in categoryOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="状态" prop="status">
          <el-select v-model="form.status" class="w-full">
            <el-option label="启用" value="ACTIVE" />
            <el-option label="停用" value="INACTIVE" />
          </el-select>
        </el-form-item>
      </el-col>
      <el-col :span="24">
        <el-form-item label="适用组织" prop="applicableOrganizationId">
          <el-select
            v-if="scopeEditable"
            v-model="form.applicableOrganizationId"
            clearable
            filterable
            class="w-full"
            placeholder="按组织类型规则"
          >
            <el-option
              v-for="opt in scopeOptions"
              :key="opt.id"
              :value="opt.id"
              :label="opt.label"
              :disabled="opt.disabled"
            />
          </el-select>
          <span v-else>{{ scopeLabel }}</span>
          <el-text size="small" type="info">
            {{
              scopeEditable
                ? "选定后仅该组织可任命，仍须符合职务规则。秘书处专属职务须指定秘书处。"
                : scopeFailed
                  ? "组织读取失败，请刷新后重试。"
                  : "当前无法变更适用组织。"
            }}
          </el-text>
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="职级排序" prop="rank">
          <el-input-number v-model="form.rank" :min="0" class="w-full!" />
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="排序" prop="sortOrder">
          <el-input-number v-model="form.sortOrder" :min="0" class="w-full!" />
        </el-form-item>
      </el-col>
      <el-col :span="8" :xs="24">
        <el-form-item label="领导职务" prop="isLeadership">
          <el-switch v-model="form.isLeadership" />
        </el-form-item>
      </el-col>
      <el-col :span="8" :xs="24">
        <el-form-item label="多人在任" prop="allowMultiple">
          <el-switch v-model="form.allowMultiple" />
        </el-form-item>
      </el-col>
      <el-col :span="8" :xs="24">
        <el-form-item label="允许兼任" prop="allowConcurrent">
          <el-switch v-model="form.allowConcurrent" />
        </el-form-item>
      </el-col>
      <el-col :span="24">
        <el-form-item label="备注" prop="description">
          <el-input
            v-model="form.description"
            type="textarea"
            :rows="2"
            placeholder="可空；说明该职务用途或任命规则"
          />
        </el-form-item>
      </el-col>
    </el-row>
  </el-form>
</template>
