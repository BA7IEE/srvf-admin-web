<script setup lang="ts">
import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  watch
} from "vue";
import { groupRoster, supervisedRoster } from "@/api/srvf-group-roster";
import { bizErrorMessage } from "@/api/srvf-error";
import { isCurrentSessionEpoch, recentSessionEpoch } from "@/utils/auth";
import GroupRosterTable from "./GroupRosterTable.vue";
import {
  responseStatus,
  rosterChoices,
  type RosterChoice
} from "./utils/roster";

const props = defineProps<{ canReadMembers: boolean }>();
const emit = defineEmits<{ showMembers: [value: boolean] }>();

const choices = ref<RosterChoice[]>([]);
const selected = ref("");
const show = ref(!props.canReadMembers);
const loading = ref(true);
const error = ref("");
const contactNotice = ref("");
const partialNotice = ref("");
const notice = computed(() => contactNotice.value || partialNotice.value);
const contactEnabled = ref(false);
const current = computed(() =>
  choices.value.find(g => g.key === selected.value)
);
const switchLabel = computed(() => {
  const hasGroup = choices.value.some(g => g.kind === "group");
  const hasScope = choices.value.some(g => g.kind === "supervised");
  return hasGroup && hasScope ? "成员名册" : hasScope ? "分管名册" : "本组名册";
});
const session = recentSessionEpoch.value;
let active = false;
let request = 0;

function hide() {
  ++request;
  choices.value = [];
  error.value = "";
  contactNotice.value = "";
  partialNotice.value = "";
  contactEnabled.value = false;
  loading.value = true;
}
function changeMode(roster: boolean) {
  if (!roster) contactNotice.value = "";
  show.value = roster;
  emit("showMembers", !roster);
}

function selectRoster(key: string) {
  if (key === selected.value || !choices.value.some(g => g.key === key)) return;
  contactNotice.value = "";
  selected.value = key;
}

function refresh() {
  return loadOptions("");
}

// 两种身份可以并存。仅信任当前会话实际可用的选项，不按名称或权限摘要推断范围。
async function loadOptions(reason: string) {
  if (!active || document.hidden || !isCurrentSessionEpoch(session)) return;
  hide();
  const version = request;
  try {
    const [groups, scopes] = await Promise.allSettled([
      groupRoster.options(),
      supervisedRoster.options()
    ]);
    if (version !== request || !isCurrentSessionEpoch(session)) return;
    // 后端尚不支持分管名册时，保留原有五字段本组名册。
    const legacy =
      scopes.status === "rejected" && responseStatus(scopes.reason) === 404;
    const failures = [groups, scopes].filter(
      (item): item is PromiseRejectedResult =>
        item.status === "rejected" && !(item === scopes && legacy)
    );
    const data = rosterChoices(
      groups.status === "fulfilled" ? groups.value.data : [],
      scopes.status === "fulfilled" ? scopes.value.data : []
    );
    if (failures.length) {
      const expired = failures.find(
        item => responseStatus(item.reason) === 401
      );
      if (expired || !data.length) throw (expired || failures[0]).reason;
    }
    contactNotice.value = reason;
    partialNotice.value = failures.length
      ? "部分名册暂时无法核对，请稍后重试。"
      : "";
    choices.value = data;
    contactEnabled.value = !legacy;
    if (!data.some(group => group.key === selected.value)) {
      selected.value = data[0]?.key ?? "";
    }
    changeMode(!!data.length && (!props.canReadMembers || show.value));
  } catch (err) {
    if (version !== request) return;
    error.value = bizErrorMessage(err, "无法核对可查看的名册，请稍后重试");
    if (!props.canReadMembers) emit("showMembers", false);
  } finally {
    if (version === request) loading.value = false;
  }
}

function denied(key: string) {
  if (key !== selected.value) return;
  hide();
  selected.value = "";
  loading.value = false;
  error.value = "当前名册已不可查看，请重新核对任职和在组关系。";
}
function contactDenied(key: string) {
  if (key !== selected.value) return;
  void loadOptions("上次请求未能查看档案电话，已重新核对名册范围。");
}
function visibility() {
  if (document.hidden) hide();
  else void refresh();
}
function start() {
  if (active || !isCurrentSessionEpoch(session)) return;
  active = true;
  void refresh();
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("focus", refresh);
  window.addEventListener("pageshow", refresh);
  window.addEventListener("pagehide", hide);
}
function stop() {
  active = false;
  hide();
  document.removeEventListener("visibilitychange", visibility);
  window.removeEventListener("focus", refresh);
  window.removeEventListener("pageshow", refresh);
  window.removeEventListener("pagehide", hide);
}
watch(recentSessionEpoch, stop, { flush: "sync" });
onMounted(start);
onActivated(start);
onDeactivated(stop);
onBeforeUnmount(stop);
</script>

<template>
  <div v-if="error" class="main">
    <el-alert :title="error" type="warning" show-icon :closable="false">
      <el-button link type="primary" @click="refresh">重新核对</el-button>
      <el-button
        v-if="canReadMembers && show"
        link
        type="primary"
        @click="changeMode(false)"
        >返回队员列表</el-button
      >
    </el-alert>
  </div>
  <div v-else-if="loading && show" class="main">
    <el-skeleton :rows="4" animated />
  </div>
  <template v-else-if="current">
    <div v-if="canReadMembers" class="main roster-switch">
      <el-radio-group
        :model-value="show"
        aria-label="队员查看范围"
        @change="changeMode($event === true)"
      >
        <el-radio-button :value="false">队员列表</el-radio-button>
        <el-radio-button :value="true">{{ switchLabel }}</el-radio-button>
      </el-radio-group>
    </div>
    <div v-if="notice && show" class="main roster-switch">
      <el-alert :title="notice" type="warning" show-icon :closable="false">
        <el-button link type="primary" @click="refresh">重新核对</el-button>
      </el-alert>
    </div>
    <GroupRosterTable
      v-if="show"
      :key="current.key"
      :group="current"
      :groups="choices"
      :contact-enabled="contactEnabled"
      @select="selectRoster"
      @denied="denied"
      @contact-denied="contactDenied"
      @refresh="refresh"
    />
  </template>
  <div v-else-if="!canReadMembers" class="main">
    <p role="status">当前没有可查看的名册，请核对任职和组织范围。</p>
    <el-button link type="primary" @click="refresh">重新核对</el-button>
    <RouterLink to="/srvf/activities-domain/activities"
      >返回活动列表</RouterLink
    >
  </div>
</template>
<style scoped>
.roster-switch {
  margin-bottom: 0;
}
</style>
