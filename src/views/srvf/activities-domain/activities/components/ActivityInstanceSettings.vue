<script setup lang="ts">
import { onMounted } from "vue";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import {
  activityVisibilityOptions,
  registrationModeOptions,
  type ActivityVisibility,
  type RegistrationMode
} from "./participation-settings";

defineProps<{ inheritable?: boolean }>();
const gender = defineModel<string | null>("gender");
const insurance = defineModel<boolean>("insurance");
const registrationMode = defineModel<RegistrationMode>("registrationMode");
const visibility = defineModel<ActivityVisibility>("visibility");
const locationRequired = defineModel<boolean>("locationRequired");
const radius = defineModel<number | null>("radius");
const dict = useSrvfDictStoreHook();
onMounted(() => dict.ensureType("gender_requirement"));
</script>

<template>
  <div class="grid gap-x-4 sm:grid-cols-2">
    <el-form-item label="性别限制">
      <el-select
        v-model="gender"
        placeholder="不限"
        clearable
        :disabled="!dict.options('gender_requirement').length"
        :value-on-clear="null"
        class="w-full!"
      >
        <el-option
          v-if="
            gender &&
            !dict
              .options('gender_requirement')
              .some(option => option.value === gender)
          "
          :value="gender"
          :label="dict.label('gender_requirement', gender)"
          disabled
        />
        <el-option
          v-for="option in dict.options('gender_requirement')"
          :key="option.value"
          :value="option.value"
          :label="option.label"
        />
      </el-select>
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
    <el-form-item label="活动对谁可见">
      <el-select v-model="visibility" class="w-full!" placeholder="沿用模板">
        <el-option
          v-for="option in activityVisibilityOptions"
          :key="option.value"
          :value="option.value"
          :label="option.label"
        />
      </el-select>
    </el-form-item>
    <el-form-item label="要求定位签到">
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
    <el-form-item v-if="locationRequired" label="允许距离（米）">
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
