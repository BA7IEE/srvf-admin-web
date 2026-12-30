<script setup lang="ts">
import type { DraftFields } from "../simple/state";
import type { LocationSelection } from "./participation-settings";
import ActivityParticipation from "./ActivityParticipation.vue";
import ActivityInstanceSettings from "./ActivityInstanceSettings.vue";
import ActivityLocationField from "./ActivityLocationField.vue";
import ActivityMarkdownEditor from "./ActivityMarkdownEditor.vue";

defineProps<{
  activityId: string;
  organization?: string;
  originalMode?: DraftFields["registrationModeCode"] | null;
  firstCome?: boolean;
  registrationIssue?: string;
  simple?: boolean;
  disabled?: boolean;
  lockPlace?: boolean;
  fixedMode?: boolean;
  managed?: boolean;
  initialCapacity?: number | null;
}>();
const emit = defineEmits<{ locationChanged: [] }>();
const fields = defineModel<DraftFields>({ required: true });

function changeMode(online: boolean) {
  fields.value.isOnline = online;
  fields.value.pointMoved = true;
  fields.value.location = "";
  fields.value.coordinate = undefined;
  fields.value.locationSupplement = "";
  fields.value.defaultLocationRequired = false;
  fields.value.defaultCheckInRadiusMeters = null;
  emit("locationChanged");
}
function selectLocation(value: LocationSelection) {
  emit("locationChanged");
  fields.value.location = value.address;
  fields.value.coordinate = {
    longitude: value.longitude,
    latitude: value.latitude,
    coordinateSystemCode: value.coordinateSystem
  };
  fields.value.pointMoved = true;
}
</script>

<template>
  <el-form-item label="活动标题" prop="title"
    ><el-input v-model="fields.title" maxlength="100" show-word-limit
  /></el-form-item>
  <div class="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
    <el-form-item label="开始时间（北京时间）" prop="startAt"
      ><el-date-picker
        v-model="fields.startAt"
        type="datetime"
        value-format="YYYY-MM-DDTHH:mm:ss.SSS"
        format="YYYY-MM-DD HH:mm"
        class="w-full!"
    /></el-form-item>
    <el-form-item label="结束时间（北京时间）" prop="endAt"
      ><el-date-picker
        v-model="fields.endAt"
        type="datetime"
        value-format="YYYY-MM-DDTHH:mm:ss.SSS"
        format="YYYY-MM-DD HH:mm"
        class="w-full!"
    /></el-form-item>
    <el-form-item
      label="报名截止（北京时间，可清空为不限）"
      prop="registrationDeadline"
      class="sm:col-span-2 lg:col-span-1"
      ><el-date-picker
        v-model="fields.registrationDeadline"
        type="datetime"
        value-format="YYYY-MM-DDTHH:mm:ss.SSS"
        format="YYYY-MM-DD HH:mm"
        clearable
        class="w-full!"
    /></el-form-item>
  </div>
  <div class="grid gap-x-4 lg:grid-cols-3">
    <el-form-item label="名额" prop="capacity">
      <el-checkbox
        :model-value="fields.capacity === null"
        @change="
          value => (fields.capacity = value ? null : (initialCapacity ?? 1))
        "
        >不限人数</el-checkbox
      >
      <el-input-number
        v-if="fields.capacity !== null"
        v-model="fields.capacity"
        class="ml-3"
        :min="1"
        :max="2147483647"
        :precision="0"
        aria-label="名额"
      />
    </el-form-item>
    <el-form-item label="主地点" prop="location" class="lg:col-span-2">
      <ActivityLocationField
        :online="fields.isOnline"
        :fixed-mode="fixedMode"
        :disabled="lockPlace || disabled"
        :address="fields.location"
        :supplement="fields.locationSupplement"
        :longitude="fields.coordinate?.longitude"
        :latitude="fields.coordinate?.latitude"
        :coordinate-system="fields.coordinate?.coordinateSystemCode"
        @mode="changeMode"
        @address="fields.location = $event"
        @select="selectLocation"
        @supplement="fields.locationSupplement = $event"
      />
    </el-form-item>
  </div>
  <ActivityParticipation
    v-model:registration-mode="fields.registrationModeCode"
    v-model:visibility="fields.visibilityCode"
    :organization="organization"
    :original-mode="originalMode"
    :registration-issue="registrationIssue"
    :first-come="firstCome"
  />
  <ActivityInstanceSettings
    v-model:gender="fields.genderRequirementCode"
    v-model:grades="fields.gradeCodes"
    v-model:insurance="fields.requiresInsurance"
    v-model:location-required="fields.defaultLocationRequired"
    v-model:radius="fields.defaultCheckInRadiusMeters"
    :online="fields.isOnline"
    class="lg:grid-cols-2"
  />
  <div class="grid gap-x-4 sm:grid-cols-2">
    <el-form-item label="活动说明"
      ><el-input
        v-model="fields.description"
        type="textarea"
        :rows="3"
        :maxlength="simple ? 2000 : 500"
        show-word-limit
    /></el-form-item>
    <el-form-item label="报名说明"
      ><el-input
        v-model="fields.registrationNotes"
        type="textarea"
        :rows="3"
        :maxlength="simple ? 2000 : 500"
        show-word-limit
    /></el-form-item>
  </div>
  <el-form-item label="详情正文">
    <ActivityMarkdownEditor
      :activity-id="activityId"
      :model-value="fields.content ?? ''"
      :managed="managed"
      :disabled="disabled"
      @update:model-value="fields.content = $event"
    />
  </el-form-item>
</template>
