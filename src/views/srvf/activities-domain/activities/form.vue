<script setup lang="ts">
import { ref, computed } from "vue";
import ActivityMarkdownEditor from "./components/ActivityMarkdownEditor.vue";
import ActivityLocationField from "./components/ActivityLocationField.vue";
import { locationError } from "./utils/activity-defaults";
import {
  activityVisibilityOptions,
  type LocationSelection
} from "./components/participation-settings";
import type {
  ActivityRegistrationMode,
  ActivityVisibility
} from "@/api/srvf-activity";
import ReCol from "@/components/ReCol";
import type { FormRules } from "element-plus";

/** 下拉选项（字典 / 组织共用；为空数组 = 数据源不可用，选择器禁用） */
export type ActivityOption = { label: string; value: string };

export type ActivityFormModel = {
  isEdit: boolean;
  activityId?: string;
  allocationModeCode: "first_come" | "qualification_rank" | "lottery";
  registrationModeCode: ActivityRegistrationMode;
  visibilityCode: ActivityVisibility;
  defaultLocationRequired: boolean;
  defaultCheckInRadiusMeters?: number | null;
  locationLongitude?: number;
  locationLatitude?: number;
  locationMoved?: boolean;
  isOnline: boolean;
  locationSupplement: string;
  content: string;
  /** 编辑态的活动状态 code：completed / cancelled 时后端只收五个展示字段 */
  statusCode: string;
  title: string;
  /** 活动类型字典 code（typeCode=activity_type） */
  activityTypeCode: string;
  /** 承办组织节点 id（不允许根节点） */
  organizationId: string;
  /** 选择器中的北京时间（提交时转成 ISO 8601 时间点）。 */
  startAt: string;
  /** 结束时间（ISO 8601；须晚于 startAt） */
  endAt: string;
  location: string;
  description: string;
  /** 名额上限（undefined = 不限名额；≥ 1） */
  capacity: number | undefined;
  /** 性别限制字典 code（typeCode=gender_requirement；可空） */
  genderRequirementCode: string;
  /** 报名截止时间（ISO 8601；可空） */
  registrationDeadline: string;
  registrationNotes: string;
  requiresInsurance: boolean;
};

const props = withDefaults(
  defineProps<{
    formInline?: ActivityFormModel;
    /** 活动类型字典下拉（type=activity_type；空 = 退化文本输入） */
    activityTypeOptions?: ActivityOption[];
    /** 性别限制字典下拉（type=gender_requirement；空 = 禁用选择） */
    genderRequirementOptions?: ActivityOption[];
    /** 仅列出有发起资格的组织 */
    organizationOptions?: ActivityOption[];
  }>(),
  {
    formInline: () => ({
      isEdit: false,
      allocationModeCode: "first_come",
      registrationModeCode: "open_apply",
      visibilityCode: "internal",
      defaultLocationRequired: false,
      content: "",
      statusCode: "",
      title: "",
      activityTypeCode: "",
      organizationId: "",
      startAt: "",
      endAt: "",
      location: "",
      isOnline: false,
      locationSupplement: "",
      description: "",
      capacity: undefined,
      genderRequirementCode: "",
      registrationDeadline: "",
      registrationNotes: "",
      requiresInsurance: false
    }),
    activityTypeOptions: () => [],
    genderRequirementOptions: () => [],
    organizationOptions: () => []
  }
);

const ruleFormRef = ref();
const newFormInline = ref(props.formInline);
const originalLocationRequired = props.formInline.defaultLocationRequired;
const nonPublicMode =
  props.formInline.registrationModeCode === "open_apply"
    ? "admin_only"
    : props.formInline.registrationModeCode;
const publicRegistration = computed({
  get: () => newFormInline.value.registrationModeCode === "open_apply",
  set: value => {
    newFormInline.value.registrationModeCode = value
      ? "open_apply"
      : nonPublicMode;
  }
});

function changeMode(value: boolean) {
  const form = newFormInline.value;
  form.isOnline = value;
  form.location = "";
  form.locationLatitude = undefined;
  form.locationLongitude = undefined;
  form.locationSupplement = "";
  form.locationMoved = true;
  form.defaultLocationRequired = false;
  form.defaultCheckInRadiusMeters = null;
  ruleFormRef.value?.clearValidate("location");
}
function selectLocation(value: LocationSelection) {
  ruleFormRef.value?.clearValidate("location");
  newFormInline.value.location = value.address;
  newFormInline.value.locationLongitude = value.longitude;
  newFormInline.value.locationLatitude = value.latitude;
  newFormInline.value.locationMoved = true;
}

const unknownGenderCode = computed(() => {
  const code = newFormInline.value.genderRequirementCode;
  return code &&
    !props.genderRequirementOptions.some(option => option.value === code)
    ? code
    : "";
});

/**
 * 终态锁：活动已完结 / 已取消时，后端只接受五个展示字段
 * （description / coverImageUrl / galleryImageUrls / content / registrationNotes）。
 * 本表单里属于这五个的只有「简介」和「报名须知」，其余一律禁用——
 * 不锁的话用户改完点保存会被后端整单拒掉，还不知道是哪一项惹的。
 */
const terminalLocked = computed(
  () =>
    newFormInline.value.isEdit &&
    (newFormInline.value.statusCode === "completed" ||
      newFormInline.value.statusCode === "cancelled" ||
      newFormInline.value.statusCode === "terminated")
);

const deadlineWarning = computed(() => {
  const m = newFormInline.value;
  if (!m.registrationDeadline || !m.startAt) return "";
  return m.registrationDeadline > m.startAt
    ? "报名截止时间不能晚于活动开始"
    : "";
});

const rules: FormRules = {
  title: [
    {
      required: true,
      whitespace: true,
      message: "请输入活动标题",
      trigger: "blur"
    }
  ],
  registrationDeadline: [
    {
      validator: (_rule, _value, callback) =>
        callback(
          deadlineWarning.value ? new Error(deadlineWarning.value) : undefined
        ),
      trigger: "change"
    }
  ],
  activityTypeCode: [
    { required: true, message: "请选择 / 输入活动类型", trigger: "change" }
  ],
  organizationId: [
    { required: true, message: "请选择承办组织", trigger: "change" }
  ],
  startAt: [{ required: true, message: "请选择开始时间", trigger: "change" }],
  endAt: [
    { required: true, message: "请选择结束时间", trigger: "change" },
    {
      validator: (_rule, value: string, callback) => {
        if (
          value &&
          newFormInline.value.startAt &&
          value <= newFormInline.value.startAt
        ) {
          callback(new Error("结束时间须晚于开始时间"));
          return;
        }
        callback();
      },
      trigger: "change"
    }
  ],
  location: [
    {
      required: true,
      validator: (_rule, _value, done) => {
        const model = newFormInline.value;
        if (
          terminalLocked.value ||
          (model.isEdit &&
            !model.locationMoved &&
            (!model.defaultLocationRequired || originalLocationRequired))
        )
          return done();
        const issue = locationError(
          model.isOnline,
          model.location,
          model.locationLongitude != null && model.locationLatitude != null
            ? {
                longitude: model.locationLongitude,
                latitude: model.locationLatitude
              }
            : null
        );
        done(issue ? new Error(issue) : undefined);
      },
      trigger: "change"
    }
  ]
};

function getRef() {
  return ruleFormRef.value;
}

function keepEditFocusVisible({ target }: FocusEvent) {
  if (!(target instanceof HTMLElement)) return;
  const body = target.closest<HTMLElement>(
    ".srvf-form-dialog > .el-dialog__body"
  );
  if (!body) return;
  // When a field is partially visible, native focus scrolling can leave it
  // clipped behind the footer. Scroll only the editor body, not the page.
  requestAnimationFrame(() => {
    if (document.activeElement !== target) return;
    const control = target.closest(".el-switch") ?? target;
    const field = control.getBoundingClientRect();
    const viewport = body.getBoundingClientRect();
    const padding = 4;
    if (field.bottom > viewport.bottom - padding) {
      body.scrollTop += field.bottom - viewport.bottom + padding;
    } else if (field.top < viewport.top + padding) {
      body.scrollTop -= viewport.top + padding - field.top;
    }
  });
}

defineExpose({ getRef });
</script>

<template>
  <el-form
    ref="ruleFormRef"
    :model="newFormInline"
    :rules="rules"
    label-width="96px"
    @focusin="keepEditFocusVisible"
  >
    <!-- 终态提示:说清还能改什么,免得用户挨个试哪个字段被拒 -->
    <el-alert
      v-if="terminalLocked"
      class="mb-4"
      type="info"
      :closable="false"
      show-icon
      title="活动已完结或已取消，基本不能再改"
    >
      <span class="text-xs/5">
        时间、地点、名额、报名设置等都已锁定。按契约还应放开「活动简介」与「报名须知」两项，
        但当前后端对终态活动一律拒绝修改——保存很可能仍会被拒；如确需更正请联系管理员。
      </span>
    </el-alert>

    <el-row :gutter="30">
      <re-col>
        <el-divider content-position="left" class="form-section">
          基本信息
        </el-divider>
      </re-col>
      <re-col>
        <el-form-item label="活动标题" prop="title">
          <el-input
            v-model="newFormInline.title"
            :disabled="terminalLocked"
            clearable
            maxlength="100"
            placeholder="活动标题（最多 100 字）"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="活动类型" prop="activityTypeCode">
          <el-select
            v-if="activityTypeOptions.length"
            v-model="newFormInline.activityTypeCode"
            :disabled="terminalLocked"
            class="w-full!"
            clearable
            filterable
            placeholder="选择活动类型（activity_type 字典）"
          >
            <el-option
              v-for="opt in activityTypeOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
          <el-input
            v-else
            v-model="newFormInline.activityTypeCode"
            disabled
            placeholder="活动类型选项不可用（需字典读取权限），请联系管理员"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="承办组织" prop="organizationId">
          <el-select
            v-if="organizationOptions.length"
            v-model="newFormInline.organizationId"
            :disabled="terminalLocked"
            class="w-full!"
            clearable
            filterable
            placeholder="选择承办组织"
          >
            <el-option
              v-for="opt in organizationOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
          <el-input
            v-else
            v-model="newFormInline.organizationId"
            disabled
            placeholder="当前没有可发起活动的组织"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="开始时间（北京时间）" prop="startAt">
          <el-date-picker
            v-model="newFormInline.startAt"
            :disabled="terminalLocked"
            class="w-full!"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="选择开始时间"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="结束时间" prop="endAt">
          <el-date-picker
            v-model="newFormInline.endAt"
            :disabled="terminalLocked"
            class="w-full!"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="选择结束时间（须晚于开始时间）"
          />
        </el-form-item>
      </re-col>

      <re-col>
        <el-form-item label="活动地点" prop="location">
          <ActivityLocationField
            :online="newFormInline.isOnline"
            :disabled="terminalLocked"
            :address="newFormInline.location"
            :supplement="newFormInline.locationSupplement"
            :longitude="newFormInline.locationLongitude"
            :latitude="newFormInline.locationLatitude"
            @mode="changeMode"
            @select="selectLocation"
            @address="
              newFormInline.location = $event;
              newFormInline.locationMoved = true;
            "
            @supplement="
              newFormInline.locationSupplement = $event;
              newFormInline.locationMoved = true;
            "
          />
        </el-form-item>
      </re-col>

      <re-col>
        <el-divider content-position="left" class="form-section">
          报名设置
        </el-divider>
      </re-col>
      <re-col :value="12" :xs="24">
        <el-form-item label="名额上限">
          <el-input-number
            v-model="newFormInline.capacity"
            :disabled="terminalLocked"
            class="w-full!"
            :min="1"
            controls-position="right"
            placeholder="留空 = 不限名额"
          />
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="性别限制">
          <el-select
            v-if="genderRequirementOptions.length"
            v-model="newFormInline.genderRequirementCode"
            :disabled="terminalLocked"
            class="w-full!"
            clearable
            filterable
            :placeholder="
              newFormInline.isEdit
                ? '选择性别限制（可选）'
                : '选择性别限制（可空；gender_requirement 字典）'
            "
          >
            <el-option
              v-for="opt in genderRequirementOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
          <el-input
            v-else-if="!newFormInline.isEdit"
            v-model="newFormInline.genderRequirementCode"
            disabled
            placeholder="性别限制选项不可用（需字典读取权限）"
          />
          <div
            v-if="newFormInline.isEdit && !genderRequirementOptions.length"
            class="form-field-hint"
          >
            性别限制字典不可用。
            <span v-if="newFormInline.genderRequirementCode">
              当前代码「{{ newFormInline.genderRequirementCode }}」已保留。
            </span>
            需要修改时，请联系管理员核对字典。
          </div>
          <div
            v-else-if="newFormInline.isEdit && unknownGenderCode"
            class="form-field-hint"
          >
            当前代码「{{
              unknownGenderCode
            }}」不在可用选项中；未修改则保留原值。
          </div>
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="报名截止" prop="registrationDeadline">
          <el-date-picker
            v-model="newFormInline.registrationDeadline"
            :disabled="terminalLocked"
            class="w-full!"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="选择报名截止时间（可空）"
          />
          <div v-if="deadlineWarning" class="form-field-warn">
            {{ deadlineWarning }}
          </div>
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="公开报名">
          <el-switch
            v-model="publicRegistration"
            :disabled="terminalLocked"
            :aria-label="newFormInline.isEdit ? '公开报名' : undefined"
            :inline-prompt="!newFormInline.isEdit"
            :active-text="newFormInline.isEdit ? '' : '公开'"
            :inactive-text="newFormInline.isEdit ? '' : '非公开'"
          />
          <span v-if="newFormInline.isEdit" class="ml-2">
            {{ publicRegistration ? "允许公开报名" : "不开放公开报名" }}
          </span>
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="要求保险">
          <el-switch
            v-model="newFormInline.requiresInsurance"
            :disabled="terminalLocked"
            :aria-label="newFormInline.isEdit ? '要求保险' : undefined"
            :inline-prompt="!newFormInline.isEdit"
            :active-text="newFormInline.isEdit ? '' : '要求'"
            :inactive-text="newFormInline.isEdit ? '' : '不要求'"
          />
          <span v-if="newFormInline.isEdit" class="ml-2">
            {{ newFormInline.requiresInsurance ? "要求保险" : "不要求保险" }}
          </span>
        </el-form-item>
      </re-col>

      <re-col :value="12" :xs="24">
        <el-form-item label="活动对谁可见">
          <el-select
            v-model="newFormInline.visibilityCode"
            :disabled="terminalLocked"
            class="w-full!"
          >
            <el-option
              v-for="option in activityVisibilityOptions"
              :key="option.value"
              :value="option.value"
              :label="option.label"
            />
          </el-select>
        </el-form-item>
      </re-col>
      <re-col v-if="!newFormInline.isOnline" :value="12" :xs="24">
        <el-form-item label="要求定位签到">
          <el-switch
            v-model="newFormInline.defaultLocationRequired"
            :disabled="terminalLocked"
            aria-label="要求定位签到"
          />
        </el-form-item>
      </re-col>
      <re-col v-if="newFormInline.defaultLocationRequired" :value="12" :xs="24">
        <el-form-item label="允许距离（米）">
          <el-input-number
            v-model="newFormInline.defaultCheckInRadiusMeters"
            :disabled="terminalLocked"
            :min="50"
            :max="10000"
            :precision="0"
          />
        </el-form-item>
      </re-col>

      <re-col>
        <el-divider content-position="left" class="form-section">
          说明文字
        </el-divider>
      </re-col>
      <re-col>
        <el-form-item label="短说明">
          <el-input
            v-model="newFormInline.description"
            type="textarea"
            :rows="2"
            maxlength="500"
            show-word-limit
            placeholder="活动短说明（可空；≤ 500）"
          />
        </el-form-item>
      </re-col>

      <re-col>
        <el-form-item label="报名说明">
          <el-input
            v-model="newFormInline.registrationNotes"
            type="textarea"
            :rows="2"
            maxlength="500"
            show-word-limit
            placeholder="报名补充说明（可空；≤ 500）"
          />
        </el-form-item>
      </re-col>
      <re-col
        v-if="!newFormInline.isEdit || newFormInline.statusCode === 'draft'"
      >
        <el-form-item label="详情正文">
          <ActivityMarkdownEditor
            v-model="newFormInline.content"
            :activity-id="newFormInline.activityId"
          />
        </el-form-item>
      </re-col>
    </el-row>
  </el-form>
</template>

<style scoped>
.form-section {
  margin: 4px 0 12px;
  font-size: 13px;
  font-weight: 600;
}

.form-field-warn,
.form-field-hint {
  width: 100%;
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.4;
}

.form-field-hint {
  overflow-wrap: anywhere;
}

.form-field-warn {
  color: var(--el-color-warning);
}
</style>

<style>
.srvf-activity-edit-dialog > .el-dialog__footer {
  padding-top: 12px;
}

@media (width <= 600px) {
  .srvf-activity-edit-dialog .el-form > .el-row > .el-col {
    flex-basis: 100%;
    max-width: 100%;
  }
}
</style>
