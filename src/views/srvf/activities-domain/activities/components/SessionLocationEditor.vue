<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import {
  getManagedChangeState,
  getManagedSessionLocations,
  sessionLocationPageSize,
  submitPublishedChange,
  updateDraftSessionLocation,
  type ManagedSessionLocation,
  type SessionLocationPatch
} from "@/api/srvf-activity-publish-review";
import { bizErrorMessage } from "@/api/srvf-error";
import SubmittedLink from "../submitted/link.vue";
import { getAdminMe } from "@/api/user";
import ActivityLocationField from "./ActivityLocationField.vue";
import type { LocationSelection as MapLocation } from "./participation-settings";
import { locationError } from "../utils/activity-defaults";

const props = defineProps<{
  activityId: string;
  status: "draft" | "published";
  allowSingleSession?: boolean;
}>();
const emit = defineEmits<{
  (event: "draftState", value: "pending" | "editable" | "unknown"): void;
}>();
const eligible = ref(false);
const open = ref(false);
const busy = ref(false);
const rows = ref<ManagedSessionLocation[]>([]);
const page = ref(1);
const total = ref(0);
const selected = ref<ManagedSessionLocation>();
const address = ref("");
const online = ref(false);
const supplement = ref("");
const point = ref<MapLocation>();
const notice = ref("");
const submitted = ref(false);

class SessionLocationError extends Error {}

function locationNotice(error: unknown, fallback: string) {
  return error instanceof SessionLocationError
    ? error.message
    : bizErrorMessage(error, fallback);
}
let active = true;
onBeforeUnmount(() => {
  active = false;
});

const patch = computed<SessionLocationPatch>(() => {
  const original = selected.value;
  if (!original) return {};
  const locationText = address.value.trim();
  const moved =
    point.value &&
    (point.value.longitude !== original.longitude ||
      point.value.latitude !== original.latitude ||
      locationText !== original.locationText);
  return {
    ...(online.value && locationText !== original.locationText
      ? { locationText }
      : {}),
    ...(moved && !online.value
      ? {
          locationText,
          longitude: point.value.longitude,
          latitude: point.value.latitude
        }
      : {}),
    ...(supplement.value.trim() !== (original.locationSupplement ?? "")
      ? { locationSupplement: supplement.value.trim() }
      : {})
  };
});
const canSave = computed(() => {
  const row = selected.value;
  if (
    !row ||
    (!online.value &&
      address.value.trim() !==
        (point.value?.address ?? row.locationText).trim())
  )
    return false;
  const current =
    row.longitude != null && row.latitude != null
      ? { longitude: row.longitude, latitude: row.latitude }
      : null;
  return (
    !locationError(online.value, address.value, point.value ?? current) &&
    Object.keys(patch.value).length > 0
  );
});

async function minimumEditableSessions() {
  const state = await getManagedChangeState(props.activityId);
  const detail = state.data;
  if (
    state.code !== 0 ||
    detail?.activity?.id !== props.activityId ||
    detail.activity.statusCode !== props.status
  )
    return null;
  if (detail.publishReview.status === "pending") {
    if (active && props.status === "draft") emit("draftState", "pending");
    return null;
  }
  online.value = detail.activity.isOnline ?? false;
  if (props.status === "published")
    return detail.myResponsibility?.responsibilityType === "owner" ? 2 : null;
  const me = await getAdminMe();
  if (
    me.code !== 0 ||
    !me.data.memberId ||
    detail.initiator?.id !== me.data.memberId
  )
    return null;

  if (active) emit("draftState", "editable");
  const allocation = detail.activity.allocationModeCode;
  return props.allowSingleSession &&
    (allocation === "lottery" || allocation === "qualification_rank")
    ? 1
    : 2;
}

onMounted(async () => {
  try {
    const minimum = await minimumEditableSessions();
    if (minimum === null || !active) return;
    const { code, data } = await getManagedSessionLocations(
      props.activityId,
      1
    );
    if (active) eligible.value = code === 0 && data.total >= minimum;
  } catch {
    // Admin read access alone does not grant access to the organizer routes.
  }
});

async function readPage(target: number) {
  const minimum = await minimumEditableSessions();
  if (minimum === null) {
    eligible.value = open.value = false;
    throw new SessionLocationError("活动状态或编辑权限有变化，请刷新核对。");
  }
  const response = await getManagedSessionLocations(props.activityId, target);
  if (response.code !== 0)
    throw new SessionLocationError("未能读取场次，请重试。");
  if (response.data.total < minimum) {
    eligible.value = open.value = false;
    throw new SessionLocationError("场次已有变化，请刷新后在草稿中核对地点。");
  }
  return response.data;
}

function choose(id?: string) {
  selected.value = rows.value.find(row => row.sessionId === id);
  address.value = selected.value?.locationText ?? "";
  supplement.value = selected.value?.locationSupplement ?? "";
  point.value = undefined;
  notice.value = "";
}

async function load(target: number) {
  if (busy.value) return;
  busy.value = true;
  notice.value = "";
  try {
    const result = await readPage(target);
    if (!active) return;
    rows.value = result.items;
    total.value = result.total;
    page.value = target;
    choose();
    open.value = true;
  } catch (error) {
    if (active) notice.value = locationNotice(error, "无法读取场次");
  } finally {
    busy.value = false;
  }
}

function selectPoint(location: MapLocation) {
  if (busy.value) return;
  point.value = location;
  address.value = location.address;
}

async function save() {
  const original = selected.value;
  if (!original || busy.value || !canSave.value) return;
  const change = patch.value;
  busy.value = true;
  notice.value = "";
  try {
    const { items } = await readPage(page.value);
    if (!active) return;
    const latest = items.find(row => row.sessionId === original.sessionId);
    if (
      !latest ||
      latest.statusCode !== "scheduled" ||
      latest.locationText !== original.locationText ||
      latest.locationSupplement !== original.locationSupplement ||
      latest.longitude !== original.longitude ||
      latest.latitude !== original.latitude
    )
      throw new SessionLocationError(
        "本场地点或状态有变化，请关闭后重新打开核对。"
      );

    if (props.status === "draft") {
      const result = await updateDraftSessionLocation(
        props.activityId,
        original.sessionId,
        change
      );
      if (!active) return;
      if (result.code !== 0 || result.data?.sessionId !== original.sessionId)
        throw new SessionLocationError("未能确认场次的保存结果，请刷新核对。");
      rows.value = items.map(row =>
        row.sessionId === original.sessionId ? result.data : row
      );
      choose(original.sessionId);
      notice.value = "本场次地点已保存。";
    } else {
      const result = await submitPublishedChange(
        props.activityId,
        {},
        [{ sessionId: original.sessionId, ...change }],
        []
      );
      if (!active) return;
      if (
        result.code !== 0 ||
        result.data?.activityId !== props.activityId ||
        result.data.requestType !== "change" ||
        result.data.status !== "pending"
      )
        throw new SessionLocationError(
          "未能确认本次活动已提交审核，请刷新核对。"
        );
      eligible.value = open.value = false;
      choose();
      submitted.value = true;
      notice.value = "本场次地点变更已提交审核，通过后生效。";
    }
  } catch (error) {
    if (active)
      notice.value = locationNotice(error, "请刷新核对场次及审核状态");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section v-if="eligible || notice" class="mb-2">
    <el-button v-if="eligible && !open" plain :loading="busy" @click="load(1)">
      设置场次地点
    </el-button>
    <el-card v-if="open" shadow="never">
      <template #header>场次地点</template>
      <el-form-item label="场次">
        <el-select
          :model-value="selected?.sessionId"
          :disabled="busy"
          aria-label="选择场次"
          placeholder="请选择要修改的场次"
          @change="choose"
        >
          <el-option
            v-for="row in rows"
            :key="row.sessionId"
            :label="row.name + '（' + row.code + '）'"
            :value="row.sessionId"
            :disabled="row.statusCode !== 'scheduled'"
          />
        </el-select>
      </el-form-item>
      <el-pagination
        v-if="total > sessionLocationPageSize"
        layout="prev, pager, next"
        :current-page="page"
        :page-size="sessionLocationPageSize"
        :total="total"
        :disabled="busy"
        @current-change="load"
      />
      <div v-if="selected" :key="selected.sessionId">
        <ActivityLocationField
          fixed-mode
          :disabled="busy"
          :online="online"
          :address="address"
          :supplement="supplement"
          :longitude="point?.longitude ?? selected.longitude"
          :latitude="point?.latitude ?? selected.latitude"
          @select="selectPoint"
          @address="address = $event"
          @supplement="supplement = $event"
        />
        <el-button
          class="mt-2"
          type="primary"
          :loading="busy"
          :disabled="!canSave"
          @click="save"
        >
          {{ status === "draft" ? "保存本场地点" : "提交本场地点变更审核" }}
        </el-button>
      </div>
      <el-empty
        v-if="!rows.length"
        class="srvf-empty-compact"
        description="暂无场次。"
      />
      <el-button class="mt-2" :disabled="busy" @click="open = false"
        >关闭</el-button
      >
    </el-card>
    <p v-if="notice" role="status" class="mt-2 text-sm">
      {{ notice }} <SubmittedLink v-if="submitted" />
    </p>
  </section>
</template>
