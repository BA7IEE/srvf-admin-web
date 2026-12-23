<script setup lang="ts">
import { ref, computed } from "vue";
import DictionarySelect from "@/views/srvf/components/dictionary-select.vue";
import ReCol from "@/components/ReCol";
import type { FormRules } from "element-plus";

/**
 * 紧急联系人弹窗表单模型（字段对齐后端 Create/Update DTO，见 @/api/srvf-emergency-contact）。
 * 仅含契约里资料字段；系统字段（id / memberId / createdAt 等）由后端维护，前端不提交。
 */
export type EmergencyContactFormModel = {
  isEdit: boolean;
  /** 联系人姓名（必填；≤ 64；高敏感） */
  contactName: string;
  /** 关系字典 code（typeCode=emergency_relation；必填；≤ 64） */
  relationCode: string;
  /** 联系人主电话（必填；≤ 32；高敏感） */
  phonePrimary: string;
  /** 联系人备用电话（选填，最多 32 字） */
  phoneBackup: string;
  /** 联系人地址（选填，最多 256 字） */
  address: string;
  /** 优先级（0 = 最高；允许并列；默认 0） */
  priority: number;
};

const props = withDefaults(
  defineProps<{
    formInline?: EmergencyContactFormModel;
    /**
     * 是否持敏感明文权限（`emergency-contact.read.sensitive`）。后端 v0.42 起紧急联系人
     * 四出口掩码化：无此权限者读到的 contactName / phonePrimary / phoneBackup / address
     * 是掩码值——编辑态禁用这四个输入并提示，避免掩码回写覆盖真值。
     * 默认 true：新建态 / 未传时不误禁（新建须录入真实值；剔除逻辑在 hook 侧兜底）。
     */
    canReadSensitive?: boolean;
  }>(),
  {
    canReadSensitive: true,
    formInline: () => ({
      isEdit: false,
      contactName: "",
      relationCode: "",
      phonePrimary: "",
      phoneBackup: "",
      address: "",
      priority: 0
    })
  }
);

const ruleFormRef = ref();
const newFormInline = ref(props.formInline);

/**
 * 敏感字段锁：仅「编辑态 且 无敏感明文权限」时为 true。
 * 此时姓名 / 主电话 / 备用电话 / 地址的回填值是后端掩码（张*、138****1234、广东省深圳市******），
 * 禁用输入并提示；提交侧再剔除，双保险避免掩码覆盖真值。
 * 新建态恒 false（须录入真实值）；持 read.sensitive 者恒 false（见明文可正常编辑）。
 */
const sensitiveLocked = computed(
  () => newFormInline.value.isEdit && !props.canReadSensitive
);

const rules: FormRules = {
  contactName: [
    { required: true, message: "请输入联系人姓名", trigger: "blur" }
  ],
  relationCode: [{ required: true, message: "请选择关系", trigger: "change" }],
  phonePrimary: [{ required: true, message: "请输入主电话", trigger: "blur" }]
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
      <re-col :value="12">
        <el-form-item label="联系人姓名" prop="contactName">
          <el-input
            v-model="newFormInline.contactName"
            :disabled="sensitiveLocked"
            clearable
            maxlength="64"
            placeholder="联系人姓名（必填；≤ 64）"
          />
          <div v-if="sensitiveLocked" class="sensitive-field-hint">
            部分内容已隐藏。你暂时不能修改这项，保存时会保留原值。
          </div>
        </el-form-item>
      </re-col>

      <re-col :value="12">
        <el-form-item label="关系" prop="relationCode">
          <DictionarySelect
            v-model="newFormInline.relationCode"
            type-code="emergency_relation"
            label="关系"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12">
        <el-form-item label="主电话" prop="phonePrimary">
          <el-input
            v-model="newFormInline.phonePrimary"
            :disabled="sensitiveLocked"
            clearable
            maxlength="32"
            placeholder="联系人主电话（必填；≤ 32）"
          />
          <div v-if="sensitiveLocked" class="sensitive-field-hint">
            部分内容已隐藏。你暂时不能修改这项，保存时会保留原值。
          </div>
        </el-form-item>
      </re-col>

      <re-col :value="12">
        <el-form-item label="备用电话">
          <el-input
            v-model="newFormInline.phoneBackup"
            :disabled="sensitiveLocked"
            clearable
            maxlength="32"
            placeholder="备用电话（选填，最多 32 字）"
          />
          <div v-if="sensitiveLocked" class="sensitive-field-hint">
            部分内容已隐藏。你暂时不能修改这项，保存时会保留原值。
          </div>
        </el-form-item>
      </re-col>

      <re-col>
        <el-form-item label="地址">
          <el-input
            v-model="newFormInline.address"
            :disabled="sensitiveLocked"
            clearable
            maxlength="256"
            placeholder="联系人地址（选填，最多 256 字）"
          />
          <div v-if="sensitiveLocked" class="sensitive-field-hint">
            部分内容已隐藏。你暂时不能修改这项，保存时会保留原值。
          </div>
        </el-form-item>
      </re-col>

      <re-col :value="12">
        <el-form-item label="优先级">
          <el-input-number
            v-model="newFormInline.priority"
            :min="0"
            controls-position="right"
          />
          <span
            style="
              margin-left: 8px;
              font-size: 12px;
              color: var(--el-text-color-secondary);
            "
          >
            0 = 最高（越小越靠前）
          </span>
        </el-form-item>
      </re-col>
    </el-row>
  </el-form>
</template>

<style scoped>
.sensitive-field-hint {
  width: 100%;
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-color-info);
}
</style>
