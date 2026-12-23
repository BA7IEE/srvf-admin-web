<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import { message } from "@/utils/message";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  activityPlaceClient,
  type AdminSavedActivityPlaceDto
} from "@/api/srvf-activity-places";
import { locationError } from "../utils/activity-defaults";
import MapLocationPicker from "./MapLocationPicker.vue";
import type { LocationSelection } from "./participation-settings";
import type { MapCoordinateSystem } from "./amap-picker";

const props = defineProps<{
  online: boolean;
  address: string;
  supplement: string;
  longitude?: number | null;
  latitude?: number | null;
  coordinateSystem?: MapCoordinateSystem;
  disabled?: boolean;
  fixedMode?: boolean;
}>();
const emit = defineEmits<{
  mode: [value: boolean];
  address: [value: string];
  supplement: [value: string];
  select: [value: LocationSelection];
}>();
const list = ref<AdminSavedActivityPlaceDto[]>([]);
const open = ref(false),
  busy = ref(false);
const error = ref("");
const selected = computed(() => {
  if (props.online || props.longitude == null || props.latitude == null)
    return null;
  const point = { longitude: props.longitude, latitude: props.latitude };
  return locationError(false, props.address, point) ? null : point;
});

watch(
  () => props.online,
  () => {
    open.value = false;
    error.value = "";
  }
);
async function refresh() {
  list.value = (
    await activityPlaceClient.AdminActivityPlacePresetsControllerList()
  ).data;
}
async function action(
  kind: "save" | "remove" | "list",
  item?: AdminSavedActivityPlaceDto
) {
  if (busy.value || props.disabled || props.online) return;
  if (kind === "list" && open.value) {
    open.value = false;
    return;
  }
  busy.value = true;
  error.value = "";
  try {
    if (
      kind === "save" &&
      props.coordinateSystem &&
      props.coordinateSystem !== "wgs84"
    )
      return;
    if (kind === "save" && selected.value) {
      await activityPlaceClient.AdminActivityPlacePresetsControllerSave({
        addressText: props.address.trim(),
        ...selected.value,
        instruction: props.supplement.trim() || undefined
      });
      message("已存为常用地点", { type: "success" });
    } else if (kind === "remove" && item) {
      const ok = await ElMessageBox.confirm(
        "从我的常用地点移除？已创建的活动不受影响。",
        "移除常用地点",
        { confirmButtonText: "移除", cancelButtonText: "取消" }
      ).then(
        () => true,
        () => false
      );
      if (!ok) return;
      await activityPlaceClient.AdminActivityPlacePresetsControllerRemove(
        item.id
      );
      message("已从常用地点移除", { type: "success" });
    }
    if (kind === "list" || open.value) {
      await refresh();
      open.value = true;
    }
  } catch (e) {
    error.value = bizErrorMessage(e, "常用地点操作失败，请重试");
  } finally {
    busy.value = false;
  }
}
function select(value: LocationSelection, note = "") {
  if (props.disabled || props.online) return;
  emit("select", value);
  emit("supplement", note);
  open.value = false;
}
</script>

<template>
  <div class="location-field w-full">
    <el-radio-group
      v-if="!fixedMode"
      :model-value="online"
      :disabled="disabled"
      aria-label="活动形式"
      @change="value => emit('mode', value === true)"
    >
      <el-radio :value="false">线下活动</el-radio>
      <el-radio :value="true">线上活动</el-radio>
    </el-radio-group>
    <el-input
      v-if="online"
      :model-value="address"
      :disabled="disabled"
      maxlength="200"
      aria-label="线上参与方式"
      placeholder="线上参与方式，例如在企业微信群内开会"
      @update:model-value="emit('address', $event)"
    />
    <template v-else>
      <template v-if="!disabled">
        <MapLocationPicker
          :address="address"
          :longitude="longitude"
          :latitude="latitude"
          :coordinate-system="coordinateSystem ?? 'wgs84'"
          @select="select($event)"
        />
        <div class="flex flex-wrap gap-2">
          <el-button
            :disabled="busy"
            :aria-expanded="open"
            @click="action('list')"
            >{{ open ? "收起常用地点" : "常用地点" }}</el-button
          >
          <el-button
            v-if="
              selected && (!coordinateSystem || coordinateSystem === 'wgs84')
            "
            :disabled="busy"
            @click="action('save')"
            >存为常用地点</el-button
          >
        </div>
        <p v-if="error" role="alert" class="text-red-600">{{ error }}</p>
        <div v-if="open" class="place-options">
          <el-empty
            v-if="!list.length"
            class="srvf-empty-compact"
            description="还没有常用地点。地图选点后可保存。"
          />
          <div
            v-for="item in list"
            :key="item.id"
            class="flex items-center gap-2"
          >
            <button
              type="button"
              class="place-item"
              :disabled="busy || !!locationError(false, item.addressText, item)"
              @click="
                select(
                  {
                    address: item.addressText,
                    longitude: item.longitude,
                    latitude: item.latitude,
                    coordinateSystem: 'wgs84'
                  },
                  item.instruction ?? ''
                )
              "
            >
              {{ item.addressText
              }}<small v-if="item.instruction" class="block">{{
                item.instruction
              }}</small>
            </button>
            <el-button
              link
              type="danger"
              :disabled="busy"
              @click="action('remove', item)"
              >移除</el-button
            >
          </div>
        </div>
      </template>
      <div v-if="selected" class="location-summary">
        <p>地图标准地址　{{ address }}</p>
        <p>经纬度　{{ selected.longitude }}, {{ selected.latitude }}</p>
      </div>
      <p v-else-if="address">
        原地点　{{ address }}<span v-if="!disabled">。请选点补全位置。</span>
      </p>
      <label
        >具体集合点（选填）
        <el-input
          :model-value="supplement"
          :disabled="disabled"
          aria-label="具体集合点"
          maxlength="2000"
          placeholder="例如：北门停车场、3 楼 302 室"
          @update:model-value="emit('supplement', $event)"
        />
      </label>
    </template>
  </div>
</template>
<style scoped>
.location-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  min-width: 0;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.location-summary,
.place-options {
  padding: 8px 12px;
  background: var(--el-fill-color-light);
  border-radius: var(--el-border-radius-base);
}

.place-options {
  max-height: 240px;
  overflow: auto;
}

.place-item {
  flex: 1;
  min-width: 0;
  padding: 8px 0;
  color: var(--el-color-primary);
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
}
</style>
