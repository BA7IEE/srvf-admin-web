<script setup lang="ts">
import { ref } from "vue";
import ReCol from "@/components/ReCol";
import type { FormRules } from "element-plus";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";

/** 等级下拉选项（来自 type=member_grade 字典；为空数组 = 退化为文本输入） */
export type MemberGradeOption = { label: string; value: string };

/** 弹窗表单模型（字段对齐后端 Create/Update DTO，见 @/api/srvf-member） */
export type MemberFormModel = {
  /** true=编辑：memberNo 后端禁改，置灰只读 */
  isEdit: boolean;
  memberNo: string;
  displayName: string;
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
    gradeOptions?: MemberGradeOption[];
  }>(),
  {
    formInline: () => ({
      isEdit: false,
      memberNo: "",
      displayName: "",
      realName: "",
      nickname: "",
      memberSinceDate: "",
      memberOriginCode: "",
      gradeCode: ""
    }),
    gradeOptions: () => []
  }
);

const ruleFormRef = ref();
const newFormInline = ref(props.formInline);
const dict = useSrvfDictStoreHook();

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
      message: "请选择或填写加入来源",
      trigger: ["change", "blur"]
    }
  ],
  displayName: [{ required: true, message: "请输入队内称呼", trigger: "blur" }]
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
        <el-form-item
          v-if="newFormInline.isEdit"
          label="称呼"
          prop="displayName"
        >
          <el-input
            v-model="newFormInline.displayName"
            clearable
            maxlength="100"
            placeholder="填写队内常用称呼"
          />
        </el-form-item>
        <el-form-item v-else label="姓名" prop="realName">
          <el-input v-model="newFormInline.realName" maxlength="64" />
        </el-form-item>
      </re-col>
      <re-col v-if="!newFormInline.isEdit">
        <el-form-item label="队内称呼" prop="nickname">
          <el-input
            v-model="newFormInline.nickname"
            clearable
            maxlength="64"
            placeholder="可选"
          />
        </el-form-item>
        <el-form-item label="发号日期" prop="memberSinceDate">
          <el-date-picker
            v-model="newFormInline.memberSinceDate"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="选择编号发放日期"
          />
        </el-form-item>
        <el-form-item label="加入来源" prop="memberOriginCode">
          <el-select
            v-if="dict.options('join_source').length"
            v-model="newFormInline.memberOriginCode"
            placeholder="选择加入来源"
          >
            <el-option
              v-for="option in dict.options('join_source')"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>
          <div v-else class="w-full">
            <el-input
              v-model="newFormInline.memberOriginCode"
              maxlength="64"
              placeholder="输入已有的加入来源编码"
            />
            <p class="mt-1 text-xs">
              暂无可选来源。不知道编码时，请联系管理员。
            </p>
          </div>
        </el-form-item>
      </re-col>
      <re-col>
        <el-form-item label="队员等级">
          <el-select
            v-if="gradeOptions.length"
            v-model="newFormInline.gradeCode"
            class="w-full!"
            clearable
            filterable
            placeholder="选择队员等级（可不填）"
          >
            <el-option
              v-for="opt in gradeOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
          <div v-else class="w-full">
            <el-input
              v-model="newFormInline.gradeCode"
              clearable
              maxlength="64"
              placeholder="可不填，也可输入已有的等级编码"
            />
            <p class="mt-1 text-xs">暂无可选等级，可先留空。</p>
          </div>
        </el-form-item>
      </re-col>
    </el-row>
  </el-form>
</template>
