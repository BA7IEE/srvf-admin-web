<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import {
  getActivityRegistrationForm,
  putActivityRegistrationForm,
  registrationQuestionTypes,
  registrationQuestionVisibilities,
  type ReadFormQuestion,
  type WriteFormQuestion
} from "@/api/srvf-activity-registration-form";
import { bizErrorMessage } from "@/api/srvf-error";

const props = defineProps<{ activityId: string }>();
const emit = defineEmits<{ saved: [] }>();
const questions = ref<ReadFormQuestion[]>([]);
const version = ref<number | null>(null);
const busy = ref(false);
const loaded = ref(false);
const notice = ref("");
const problem = ref("");
const baseline = ref("");
const dirty = computed(
  () => loaded.value && JSON.stringify(questions.value) !== baseline.value
);
defineExpose({ busy, dirty });
let live = true;
onBeforeUnmount(() => {
  live = false;
});

function replace(data: { version: number; fields: ReadFormQuestion[] } | null) {
  version.value = data?.version ?? null;
  questions.value = (data?.fields ?? [])
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);
  baseline.value = JSON.stringify(questions.value);
  loaded.value = true;
}
async function load() {
  if (busy.value) return;
  busy.value = true;
  problem.value = "";
  notice.value = "";
  try {
    const reply = await getActivityRegistrationForm(props.activityId);
    if (reply.code !== 0) throw new Error("未能读取报名表");
    if (live) replace(reply.data);
  } catch (error) {
    if (live) problem.value = bizErrorMessage(error, "无法读取报名表");
  } finally {
    busy.value = false;
  }
}

const isChoice = (type: ReadFormQuestion["typeCode"]) =>
  type === "single_choice" || type === "multi_choice";
const isText = (type: ReadFormQuestion["typeCode"]) =>
  type === "short_text" || type === "long_text";
function addQuestion() {
  const governed = questions.value[0]?.governance;
  questions.value.push({
    fieldCode: `question_${crypto.randomUUID()}`,
    typeCode: "short_text",
    label: "",
    helpText: null,
    required: false,
    visibilityCode: "self_and_registration_staff",
    exportable: false,
    sortOrder: 0,
    minValue: null,
    maxValue: null,
    minLength: null,
    maxLength: null,
    maxSelections: null,
    options: null,
    ...(governed
      ? {
          governance: {
            purposeCode: "activity_specific_note",
            dataClassCode: "ordinary",
            retentionPolicyCode: "activity_lifecycle",
            maskingPolicyCode: "none",
            prefillSourceCode: null
          }
        }
      : {})
  });
}

function resetConstraints(question: ReadFormQuestion) {
  if (!isText(question.typeCode)) {
    question.minLength = null;
    question.maxLength = null;
  }
  if (question.typeCode !== "number") {
    question.minValue = null;
    question.maxValue = null;
  }
  if (question.typeCode !== "multi_choice") question.maxSelections = null;
  if (!isChoice(question.typeCode)) question.options = null;
}
function addChoice(question: ReadFormQuestion) {
  (question.options ??= []).push({
    value: `option_${crypto.randomUUID()}`,
    label: ""
  });
}
function numberOrNull(value: string | null) {
  if (value === "" || value === null) return null;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error("请填写有效的数字范围。");
  return number;
}
function fieldsForSave(): WriteFormQuestion[] {
  return questions.value.map((question, index) => {
    if (!question.label.trim())
      throw new Error(`请填写第 ${index + 1} 题的题目。`);
    if (
      isChoice(question.typeCode) &&
      (!question.options?.length ||
        question.options.some(option => !option.label.trim()))
    )
      throw new Error(`请完善第 ${index + 1} 题的选项。`);
    if (question.governance && question.governance.prefillSourceCode !== null)
      throw new Error("这份报名表使用了当前编辑页无法保存的预填设置。");
    return {
      ...question,
      label: question.label.trim(),
      sortOrder: index,
      minValue: numberOrNull(question.minValue),
      maxValue: numberOrNull(question.maxValue),
      minLength: question.minLength ?? null,
      maxLength: question.maxLength ?? null,
      maxSelections: question.maxSelections ?? null
    };
  });
}
async function save() {
  if (busy.value || !loaded.value) return;
  busy.value = true;
  problem.value = "";
  notice.value = "";
  try {
    const fields = fieldsForSave();
    const current = await getActivityRegistrationForm(props.activityId);
    if (!live) return;
    if (current.code !== 0 || (current.data?.version ?? null) !== version.value)
      throw new Error("报名表在别处有更新。请重新读取后再修改。");
    const reply = await putActivityRegistrationForm(props.activityId, fields);
    if (reply.code !== 0) throw new Error("未能保存报名表");
    if (live) {
      replace(reply.data);
      notice.value = "报名表已保存。";
      emit("saved");
    }
  } catch (error) {
    if (live) problem.value = bizErrorMessage(error, "无法保存报名表");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section>
    <p
      v-if="dirty"
      class="mb-2 text-sm text-(--el-color-warning)"
      role="status"
    >
      题目还没有保存。请先保存，或点「重新读取」放弃本次修改，再编辑活动、添加场次或核对发布。
    </p>
    <el-button v-if="!loaded" type="primary" plain :loading="busy" @click="load"
      >编辑报名表题目</el-button
    >
    <template v-else>
      <el-empty
        v-if="!questions.length"
        class="srvf-empty-compact"
        description="还没有自定义题目。"
      />
      <fieldset
        v-for="(question, index) in questions"
        :key="question.fieldCode"
        :disabled="busy"
        class="mb-3 rounded border border-solid p-3"
      >
        <legend>第 {{ index + 1 }} 题</legend>
        <el-form label-position="top">
          <div class="grid gap-x-3 sm:grid-cols-2">
            <el-form-item label="题目">
              <el-input v-model="question.label" maxlength="200" />
            </el-form-item>
            <el-form-item label="题型">
              <el-select
                v-model="question.typeCode"
                class="w-full!"
                @change="resetConstraints(question)"
              >
                <el-option
                  v-for="[value, label] in registrationQuestionTypes"
                  :key="value"
                  :value="value"
                  :label="label"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="给队员的提示">
              <el-input v-model="question.helpText" maxlength="500" />
            </el-form-item>
            <el-form-item label="谁可以看回答">
              <el-select v-model="question.visibilityCode" class="w-full!">
                <el-option
                  v-for="[value, label] in registrationQuestionVisibilities"
                  :key="value"
                  :value="value"
                  :label="label"
                />
              </el-select>
            </el-form-item>
          </div>
          <el-form-item v-if="isText(question.typeCode)" label="文字长度">
            <el-input-number
              v-model="question.minLength"
              :min="0"
              :precision="0"
              placeholder="最短"
              aria-label="最短文字长度"
            />
            <el-input-number
              v-model="question.maxLength"
              :min="0"
              :precision="0"
              placeholder="最长"
              aria-label="最长文字长度"
            />
          </el-form-item>
          <el-form-item v-if="question.typeCode === 'number'" label="数字范围">
            <el-input
              v-model="question.minValue"
              inputmode="decimal"
              placeholder="最小值，可空"
              aria-label="最小数值"
            />
            <el-input
              v-model="question.maxValue"
              inputmode="decimal"
              placeholder="最大值，可空"
              aria-label="最大数值"
            />
          </el-form-item>
          <template v-if="isChoice(question.typeCode)">
            <el-form-item
              v-for="(option, optionIndex) in question.options"
              :key="option.value"
              :label="`选项 ${optionIndex + 1}`"
            >
              <el-input v-model="option.label" maxlength="200" />
              <el-button link @click="question.options?.splice(optionIndex, 1)"
                >移除选项</el-button
              >
            </el-form-item>
            <el-button plain @click="addChoice(question)">添加选项</el-button>
            <el-form-item
              v-if="question.typeCode === 'multi_choice'"
              label="最多选几项"
            >
              <el-input-number
                v-model="question.maxSelections"
                :min="1"
                :precision="0"
              />
            </el-form-item>
          </template>
          <div class="flex flex-wrap items-center gap-3">
            <el-checkbox v-model="question.required">必填</el-checkbox>
            <el-checkbox v-model="question.exportable">允许导出</el-checkbox>
            <el-button link type="danger" @click="questions.splice(index, 1)"
              >移除此题</el-button
            >
          </div>
        </el-form>
      </fieldset>
      <div class="flex flex-wrap gap-2">
        <el-button :disabled="busy" @click="addQuestion">添加题目</el-button>
        <el-button type="primary" :loading="busy" @click="save"
          >保存报名表</el-button
        >
        <el-button :disabled="busy" @click="load">重新读取</el-button>
      </div>
    </template>
    <p v-if="notice" role="status" class="mt-2 text-sm">{{ notice }}</p>
    <p v-if="problem" role="alert" class="mt-2 text-sm">{{ problem }}</p>
  </section>
</template>
