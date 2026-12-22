<script setup lang="ts">
import GradeLimit from "./GradeLimit.vue";
import {
  activityVisibilityOptions,
  registrationModeOptions,
  type ActivityVisibility,
  type RegistrationMode
} from "./participation-settings";

defineProps<{ inheritable?: boolean; online?: boolean }>();
const gender = defineModel<string | null>("gender");
const grades = defineModel<string[]>("grades");
const insurance = defineModel<boolean>("insurance");
const registrationMode = defineModel<RegistrationMode>("registrationMode");
const visibility = defineModel<ActivityVisibility>("visibility");
const locationRequired = defineModel<boolean>("locationRequired");
const radius = defineModel<number | null>("radius");
// API prisma/seed.ts 的受保护 gender_requirement，与队员端一致。发起人无需系统字典管理权限。
const genderOptions = [
  { value: "any", label: "不限" },
  { value: "male", label: "仅男" },
  { value: "female", label: "仅女" }
];
</script>

<template>
  <div class="grid gap-x-4 sm:grid-cols-2">
    <el-form-item label="性别限制">
      <el-select
        v-model="gender"
        placeholder="不限"
        clearable
        :value-on-clear="null"
        class="w-full!"
      >
        <el-option
          v-if="
            gender && !genderOptions.some(option => option.value === gender)
          "
          :value="gender"
          :label="gender"
          disabled
        />
        <el-option
          v-for="option in genderOptions"
          :key="option.value"
          :value="option.value"
          :label="option.label"
        />
      </el-select>
    </el-form-item>
    <el-form-item label="队员等级限制">
      <GradeLimit v-if="grades !== undefined" v-model="grades" />
      <span v-else class="text-sm"
        >此处保留已有的资格条件，修改其他设置不会覆盖它。</span
      >
    </el-form-item>
    <el-form-item label="要求保险">
      <el-select
        v-if="inheritable"
        v-model="insurance"
        placeholder="沿用模板"
        clearable
        class="w-full!"
      >
        <el-option :value="true" label="要求保险" />
        <el-option :value="false" label="不要求保险" />
      </el-select>
      <el-switch v-else v-model="insurance" aria-label="要求保险" />
    </el-form-item>
    <el-form-item label="报名方式">
      <el-select
        v-model="registrationMode"
        class="w-full!"
        placeholder="沿用模板"
      >
        <el-option
          v-for="option in registrationModeOptions"
          :key="option.value"
          :value="option.value"
          :label="option.label"
        />
      </el-select>
    </el-form-item>
    <el-form-item label="活动可见范围">
      <el-select v-model="visibility" class="w-full!" placeholder="沿用模板">
        <el-option
          v-for="option in activityVisibilityOptions"
          :key="option.value"
          :value="option.value"
          :label="option.label"
        />
      </el-select>
    </el-form-item>
    <el-form-item v-if="!online" label="要求定位签到">
      <el-select
        v-if="inheritable"
        v-model="locationRequired"
        placeholder="沿用模板"
        clearable
        class="w-full!"
      >
        <el-option :value="true" label="开启" />
        <el-option :value="false" label="关闭" />
      </el-select>
      <el-switch v-else v-model="locationRequired" aria-label="要求定位签到" />
    </el-form-item>
    <el-form-item v-if="!online && locationRequired" label="允许距离（米）">
      <el-input-number
        v-model="radius"
        :min="50"
        :max="10000"
        :precision="0"
        placeholder="沿用已有配置"
      />
    </el-form-item>
  </div>
</template>
