<script setup lang="ts">
import { ref, watch } from "vue";
import DictionarySelect from "@/views/srvf/components/dictionary-select.vue";
import ReCol from "@/components/ReCol";
import NullableChoice from "./NullableChoice.vue";
import { profileForm, type ProfileFormModel } from "./utils/fields";

type ProfileOption = { label: string; value: string };
const props = withDefaults(
  defineProps<{
    formInline?: ProfileFormModel;
    saveIssue?: string;
    dictOptions?: Record<string, ProfileOption[]>;
    sensitiveLocked?: boolean;
    documentTypeLocked?: boolean;
    originalConsent?: boolean | null;
  }>(),
  {
    formInline: () => profileForm(),
    saveIssue: "",
    dictOptions: () => ({}),
    sensitiveLocked: true,
    documentTypeLocked: true,
    originalConsent: null
  }
);
const ruleFormRef = ref();
const issue = ref<HTMLElement>();
watch(
  () => props.saveIssue,
  () => issue.value?.scrollIntoView({ block: "nearest" }),
  {
    flush: "post"
  }
);
const newFormInline = ref(props.formInline);
const originalDate = props.formInline.privacyConsentSignedAt;
function setConsent(status: boolean | null) {
  const form = newFormInline.value;
  form.privacyConsentSigned = status;
  // 新授权必须按凭据登记，不能沿用未确认或未授权时遗留的日期。
  form.privacyConsentSignedAt =
    status === props.originalConsent ? originalDate : "";
}

const opts = (type: string): ProfileOption[] => props.dictOptions?.[type] ?? [];
function multipleOptions(type: string, values: string[]) {
  const options = opts(type);
  const missing = values.filter(
    value => !options.some(item => item.value === value)
  );
  return [
    ...options,
    ...missing.map((value, index) => ({
      value,
      label: /[\p{Script=Han}]/u.test(value) ? value : `原选项 ${index + 1}`
    }))
  ];
}
function getRef() {
  return ruleFormRef.value;
}

defineExpose({ getRef });
</script>

<template>
  <el-form ref="ruleFormRef" :model="newFormInline" label-width="96px">
    <el-row :gutter="30">
      <re-col>
        <div v-if="saveIssue" ref="issue">
          <el-alert
            type="warning"
            show-icon
            :closable="false"
            :title="saveIssue"
            description="未提交的内容仅保留在此窗口，关闭后需重新填写。"
          />
        </div>
        <div v-else class="profile-instructions">
          只填写已核实的资料，未知项可留空。<span v-if="sensitiveLocked"
            >敏感资料已隐藏，保存时会保留原值。</span
          >
        </div>
      </re-col>
      <re-col>
        <el-divider content-position="left">基本信息</el-divider>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="义工号">
          <el-input
            v-model="newFormInline.volunteerNo"
            clearable
            maxlength="32"
            placeholder="填写已知的义工号"
          />
        </el-form-item>
      </re-col>
      <re-col :value="12" :xs="24">
        <el-form-item label="性别" prop="genderCode">
          <DictionarySelect
            v-model="newFormInline.genderCode"
            clear-original
            type-code="gender"
            optional
            label="性别"
          />
        </el-form-item>
      </re-col>
      <re-col :value="12" :xs="24">
        <el-form-item label="出生日期" prop="birthDate">
          <el-date-picker
            v-model="newFormInline.birthDate"
            :disabled="sensitiveLocked"
            class="w-full!"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="选择出生日期"
          />
        </el-form-item>
      </re-col>
      <re-col :value="12" :xs="24">
        <el-form-item label="联系电话" prop="mobile">
          <el-input
            v-model="newFormInline.mobile"
            :disabled="sensitiveLocked"
            clearable
            maxlength="32"
            placeholder="不影响登录手机号"
          />
        </el-form-item>
      </re-col>
      <re-col :value="12" :xs="24">
        <el-form-item label="证件类型" prop="documentTypeCode">
          <DictionarySelect
            v-model="newFormInline.documentTypeCode"
            clear-original
            type-code="document_type"
            optional
            :disabled="documentTypeLocked"
            label="证件类型"
          />
        </el-form-item>
      </re-col>
      <re-col :value="12" :xs="24">
        <el-form-item label="证件号" prop="documentNumber">
          <el-input
            v-model="newFormInline.documentNumber"
            :disabled="sensitiveLocked"
            clearable
            maxlength="64"
            placeholder="请输入证件号码，最多 64 个字符"
          />
        </el-form-item>
      </re-col>
      <re-col :value="12" :xs="24">
        <el-form-item label="邮箱" prop="email">
          <el-input
            v-model="newFormInline.email"
            :disabled="sensitiveLocked"
            clearable
            maxlength="256"
            placeholder="请输入邮箱地址，最多 256 个字符"
          />
        </el-form-item>
      </re-col>
      <re-col>
        <el-divider content-position="left">隐私授权</el-divider>
      </re-col>
      <re-col :value="12" :xs="24">
        <el-form-item label="隐私授权" prop="privacyConsentSigned">
          <NullableChoice
            label="隐私授权"
            :model-value="newFormInline.privacyConsentSigned"
            unknown="未确认"
            yes="已授权"
            no="未授权"
            @update:model-value="setConsent"
          />
          <div class="sensitive-field-hint">请依据实际授权凭据登记。</div>
        </el-form-item>
      </re-col>
      <re-col :value="12" :xs="24">
        <el-form-item label="授权日期">
          <el-date-picker
            v-if="newFormInline.privacyConsentSigned === true"
            v-model="newFormInline.privacyConsentSignedAt"
            class="w-full!"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="日期未知可留空"
          />
          <template v-else-if="newFormInline.privacyConsentSignedAt">
            原日期 {{ newFormInline.privacyConsentSignedAt }}（待核实）
            <el-button
              type="primary"
              link
              @click="newFormInline.privacyConsentSignedAt = ''"
              >清除原日期</el-button
            >
          </template>
          <span v-else class="consent-date-hint">已授权时可登记日期</span>
        </el-form-item>
      </re-col>
      <!-- ===== 个人 ===== -->
      <re-col>
        <el-divider content-position="left">个人</el-divider>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="民族">
          <DictionarySelect
            v-model="newFormInline.ethnicityCode"
            clear-original
            type-code="ethnicity"
            label="民族"
            optional
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="政治面貌">
          <DictionarySelect
            v-model="newFormInline.politicalStatusCode"
            clear-original
            type-code="political_status"
            label="政治面貌"
            optional
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="退伍军人">
          <NullableChoice
            v-model="newFormInline.isVeteran"
            label="退伍军人"
            yes="是"
            no="否"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="婚姻状况">
          <DictionarySelect
            v-model="newFormInline.maritalStatusCode"
            clear-original
            type-code="marital_status"
            label="婚姻状况"
            optional
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="学历">
          <DictionarySelect
            v-model="newFormInline.educationCode"
            clear-original
            type-code="education"
            label="学历"
            optional
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="专业">
          <el-input
            v-model="newFormInline.major"
            clearable
            maxlength="128"
            placeholder="所学专业（选填，最多 128 字）"
          />
        </el-form-item>
      </re-col>

      <!-- ===== 工作 / 居住 ===== -->
      <re-col>
        <el-divider content-position="left">工作 / 居住</el-divider>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="工作性质">
          <DictionarySelect
            v-model="newFormInline.workNatureCode"
            clear-original
            type-code="work_nature"
            label="工作性质"
            optional
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="居住区">
          <el-input
            v-model="newFormInline.residenceArea"
            clearable
            maxlength="64"
            placeholder="居住的区县（选填，最多 64 字）"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="工作区">
          <el-input
            v-model="newFormInline.workArea"
            clearable
            maxlength="64"
            placeholder="工作的区县（选填，最多 64 字）"
          />
        </el-form-item>
      </re-col>

      <!-- ===== 联系 ===== -->
      <re-col>
        <el-divider content-position="left">联系</el-divider>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="座机">
          <el-input
            v-model="newFormInline.landline"
            :disabled="sensitiveLocked"
            clearable
            maxlength="32"
            placeholder="座机（选填，最多 32 字）"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="QQ">
          <el-input
            v-model="newFormInline.qq"
            :disabled="sensitiveLocked"
            clearable
            maxlength="32"
            placeholder="QQ（选填，最多 32 字）"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="微信">
          <el-input
            v-model="newFormInline.wechat"
            :disabled="sensitiveLocked"
            clearable
            maxlength="64"
            placeholder="微信（选填，最多 64 字）"
          />
        </el-form-item>
      </re-col>

      <!-- ===== 身体情况（注意保护隐私） ===== -->
      <re-col>
        <el-divider content-position="left"
          >身体情况（注意保护隐私）</el-divider
        >
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="身高（厘米）">
          <el-input-number
            v-model="newFormInline.heightCm"
            :disabled="sensitiveLocked"
            class="w-full!"
            controls-position="right"
            placeholder="请输入身高（选填）"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="体重（公斤）">
          <el-input-number
            v-model="newFormInline.weightKg"
            :disabled="sensitiveLocked"
            class="w-full!"
            controls-position="right"
            placeholder="请输入体重（选填）"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="血型">
          <DictionarySelect
            v-model="newFormInline.bloodTypeCode"
            clear-original
            :disabled="sensitiveLocked"
            type-code="blood_type"
            label="血型"
            optional
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="视力">
          <el-input
            v-model="newFormInline.eyesight"
            :disabled="sensitiveLocked"
            clearable
            maxlength="32"
            placeholder="视力（选填，最多 32 字）"
          />
        </el-form-item>
      </re-col>

      <re-col v-if="!sensitiveLocked">
        <el-form-item label="过往病史">
          <div class="w-full">
            <div
              v-for="(record, index) in newFormInline.medicalNotes"
              :key="index"
              class="profile-medical"
            >
              <el-select
                v-model="record.categoryCode"
                aria-label="病史分类"
                placeholder="选择或填写分类"
                filterable
                allow-create
                default-first-option
              >
                <el-option
                  v-for="item in multipleOptions(
                    'medical_condition_category',
                    record.categoryCode ? [record.categoryCode] : []
                  )"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                />
              </el-select>
              <el-input
                v-model="record.note"
                aria-label="病史备注"
                placeholder="备注（选填）"
                maxlength="500"
                clearable
              />
              <el-button
                link
                type="danger"
                @click="newFormInline.medicalNotes.splice(index, 1)"
                >移除</el-button
              >
            </div>
            <el-button
              v-if="newFormInline.medicalNotes.length < 20"
              link
              type="primary"
              @click="newFormInline.medicalNotes.push({ categoryCode: '' })"
              >添加病史</el-button
            >
          </div>
        </el-form-item>
      </re-col>
      <!-- ===== 车辆 ===== -->
      <re-col>
        <el-divider content-position="left">车辆</el-divider>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="拥有车辆">
          <NullableChoice
            v-model="newFormInline.hasVehicle"
            label="拥有车辆"
            yes="有"
            no="无"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="车辆类型">
          <el-input
            v-model="newFormInline.vehicleType"
            clearable
            maxlength="64"
            placeholder="车辆类型（选填）"
          />
        </el-form-item>
      </re-col>

      <!-- ===== 运动 / 急救 ===== -->
      <re-col>
        <el-divider content-position="left">运动 / 急救</el-divider>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="运动频率">
          <DictionarySelect
            v-if="opts('exercise_frequency').length"
            v-model="newFormInline.exerciseFrequencyCode"
            clear-original
            type-code="exercise_frequency"
            label="运动频率"
            optional
          />
          <el-input
            v-else
            v-model="newFormInline.exerciseFrequencyCode"
            clearable
            maxlength="64"
            placeholder="填写运动频率（选填）"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="主运动项目">
          <DictionarySelect
            v-if="opts('exercise_sport').length"
            v-model="newFormInline.exerciseSportCode"
            clear-original
            type-code="exercise_sport"
            label="主运动项目"
            optional
          />
          <el-input
            v-else
            v-model="newFormInline.exerciseSportCode"
            clearable
            maxlength="64"
            placeholder="填写主运动项目（选填）"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="运动方式">
          <el-select
            v-model="newFormInline.exerciseMethods"
            class="w-full!"
            multiple
            filterable
            :allow-create="!opts('exercise_method').length"
            :reserve-keyword="false"
            placeholder="选择或填写运动方式（可多选）"
          >
            <el-option
              v-for="o in multipleOptions(
                'exercise_method',
                newFormInline.exerciseMethods
              )"
              :key="o.value"
              :label="o.label"
              :value="o.value"
            />
          </el-select>
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="急救知识等级">
          <DictionarySelect
            v-if="opts('first_aid_knowledge').length"
            v-model="newFormInline.firstAidKnowledgeCode"
            clear-original
            type-code="first_aid_knowledge"
            label="急救知识等级"
            optional
          />
          <el-input
            v-else
            v-model="newFormInline.firstAidKnowledgeCode"
            clearable
            maxlength="64"
            placeholder="填写急救知识等级（选填）"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="急救技能">
          <el-select
            v-model="newFormInline.firstAidSkills"
            class="w-full!"
            multiple
            filterable
            :allow-create="!opts('first_aid_skill').length"
            :reserve-keyword="false"
            placeholder="选择或填写急救技能（可多选）"
          >
            <el-option
              v-for="o in multipleOptions(
                'first_aid_skill',
                newFormInline.firstAidSkills
              )"
              :key="o.value"
              :label="o.label"
              :value="o.value"
            />
          </el-select>
        </el-form-item>
      </re-col>

      <re-col>
        <el-form-item label="其他特长">
          <el-input
            v-model="newFormInline.otherSkills"
            type="textarea"
            :rows="2"
            maxlength="2000"
            show-word-limit
            placeholder="其他特长（选填，最多 2000 字）"
          />
        </el-form-item>
      </re-col>

      <!-- ===== 声明与其他信息 ===== -->
      <re-col>
        <el-divider content-position="left">声明与其他信息</el-divider>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="无犯罪声明">
          <NullableChoice
            v-model="newFormInline.noCriminalRecordSigned"
            label="无犯罪声明"
            yes="已签"
            no="未签"
          />
        </el-form-item>
      </re-col>
    </el-row>
  </el-form>
</template>

<style scoped>
.profile-instructions,
.consent-date-hint {
  font-size: var(--el-font-size-small);
  color: var(--el-text-color-secondary);
}

.profile-medical {
  display: grid;
  grid-template-columns: minmax(120px, 1fr) 2fr auto;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}

@media (width <= 560px) {
  .profile-medical {
    grid-template-columns: 1fr;
  }
}

.sensitive-field-hint {
  width: 100%;
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-color-info);
}
</style>
