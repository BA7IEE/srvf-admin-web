<script setup lang="ts">
import { ref } from "vue";
import ReCol from "@/components/ReCol";
import type { FormRules } from "element-plus";
import DictionarySelect from "@/views/srvf/components/dictionary-select.vue";

/** 列表筛选使用的等级字典选项。 */
export type MemberGradeOption = { label: string; value: string };

/** 弹窗表单模型（字段对齐后端 Create/Update DTO，见 @/api/srvf-member） */
export type MemberFormModel = {
  /** true=编辑：memberNo 后端禁改，置灰只读 */
  isEdit: boolean;
  memberNo: string;
  realName: string;
  nickname: string;
  memberSinceDate: string;
  memberOriginCode: string;
  /** 等级字典 code（type=member_grade；可空） */
  gradeCode: string;
};

const props = withDefaults(
  defineProps<{
    formInline?: MemberFormModel;
  }>(),
  {
    formInline: () => ({
      isEdit: false,
      memberNo: "",
      realName: "",
      nickname: "",
      memberSinceDate: "",
      memberOriginCode: "",
      gradeCode: ""
    })
  }
);

const ruleFormRef = ref();
const newFormInline = ref(props.formInline);
const gradeOptional = !props.formInline.isEdit || !props.formInline.gradeCode;

const rules: FormRules = {
  memberNo: [
    { required: true, message: "请输入队员编号", trigger: "blur" },
    ...(newFormInline.value.isEdit
      ? []
      : [
          {
            pattern: /^[A-Za-z0-9-]{1,32}$/,
            message: "队员编号只允许字母、数字和连字符",
            trigger: "blur"
          }
        ])
  ],
  realName: [
    { required: true, whitespace: true, message: "请输入姓名", trigger: "blur" }
  ],
  memberSinceDate: [
    { required: true, message: "请选择编号发放日期", trigger: "change" }
  ],
  memberOriginCode: [
    {
      required: true,
      whitespace: true,
      message: "请选择加入来源",
      trigger: ["change", "blur"]
    }
  ]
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
    label-width="96px"
  >
    <el-row :gutter="30">
      <re-col>
        <el-form-item label="队员编号" prop="memberNo">
          <el-input
            v-model="newFormInline.memberNo"
            :disabled="newFormInline.isEdit"
            clearable
            maxlength="32"
            :placeholder="
              newFormInline.isEdit
                ? '队员编号不可修改'
                : '1–32 位字母、数字或连字符'
            "
          />
        </el-form-item>
      </re-col>
      <re-col>
        <el-form-item label="姓名" prop="realName">
          <el-input v-model="newFormInline.realName" maxlength="64" />
        </el-form-item>
      </re-col>
      <re-col>
        <el-form-item label="队内称呼" prop="nickname">
          <el-input
            v-model="newFormInline.nickname"
            clearable
            maxlength="64"
            placeholder="可选"
          />
        </el-form-item>
      </re-col>
      <re-col v-if="!newFormInline.isEdit">
        <el-form-item label="发号日期" prop="memberSinceDate">
          <el-date-picker
            v-model="newFormInline.memberSinceDate"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="选择编号发放日期"
          />
        </el-form-item>
        <el-form-item label="加入来源" prop="memberOriginCode">
          <DictionarySelect
            v-model="newFormInline.memberOriginCode"
            label="加入来源"
            type-code="join_source"
          />
        </el-form-item>
      </re-col>
      <re-col>
        <el-form-item label="队员等级">
          <DictionarySelect
            v-model="newFormInline.gradeCode"
            label="队员等级"
            type-code="member_grade"
            :optional="gradeOptional"
          />
        </el-form-item>
      </re-col>
    </el-row>
  </el-form>
</template>
