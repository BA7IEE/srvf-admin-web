<script setup lang="ts">
import { ref } from "vue";
import ReCol from "@/components/ReCol";
import type { FormInstance, FormRules } from "element-plus";

/** 字典类型弹窗表单模型（对齐后端 Create/UpdateDictTypeDto） */
export type DictTypeFormModel = {
  /** true=编辑：code 后端禁改，置灰只读 */
  isEdit: boolean;
  code: string;
  label: string;
  sortOrder: number;
};

const props = withDefaults(defineProps<{ formInline?: DictTypeFormModel }>(), {
  formInline: () => ({
    isEdit: false,
    code: "",
    label: "",
    sortOrder: 0
  })
});

const ruleFormRef = ref<FormInstance>();
const newFormInline = ref(props.formInline);

const rules: FormRules = {
  sortOrder: [
    {
      required: true,
      type: "integer",
      message: "请填写整数排序",
      trigger: "blur"
    }
  ],
  code: [
    { required: true, message: "请输入分类编号", trigger: "blur" },
    {
      pattern: /^[a-z][a-z0-9_]*$/,
      message: "小写字母 / 数字 / 下划线，且字母开头",
      trigger: "blur"
    }
  ],
  label: [{ required: true, message: "请输入页面显示名称", trigger: "blur" }]
};

function getRef() {
  return ruleFormRef.value;
}

defineExpose({ getRef });
</script>

<template>
  <el-form
    ref="ruleFormRef"
    :model="newFormInline"
    :rules="rules"
    label-position="top"
  >
    <el-row :gutter="30">
      <re-col>
        <el-form-item label="分类编号" prop="code">
          <el-input
            v-model="newFormInline.code"
            :disabled="newFormInline.isEdit"
            clearable
            placeholder="请填未使用的英文编号，创建后不能修改"
          />
        </el-form-item>
      </re-col>
      <re-col>
        <el-form-item label="页面显示名称" prop="label">
          <el-input
            v-model="newFormInline.label"
            :maxlength="255"
            show-word-limit
            clearable
            placeholder="如「活动类型」（页面展示的名称）"
          />
        </el-form-item>
      </re-col>
      <re-col>
        <el-form-item label="排序" prop="sortOrder">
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
