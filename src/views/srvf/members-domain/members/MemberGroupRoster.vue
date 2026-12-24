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
import {
  groupRoster,
  type GroupRosterOptionDto
} from "@/api/srvf-group-roster";
import { bizErrorMessage } from "@/api/srvf-error";
import { recentSessionEpoch } from "@/utils/auth";
import GroupRosterTable from "./GroupRosterTable.vue";

const props = defineProps<{ canReadMembers: boolean }>();
const emit = defineEmits<{ showMembers: [value: boolean] }>();

const choices = ref<GroupRosterOptionDto[]>([]);
const selected = ref("");
const show = ref(!props.canReadMembers);
const loading = ref(true);
const error = ref("");
const current = computed(() =>
  choices.value.find(g => g.groupId === selected.value)
);
let active = false;
let request = 0;

function hide() {
  ++request;
  choices.value = [];
  error.value = "";
  loading.value = true;
}
function changeMode(roster: boolean) {
  show.value = roster;
  emit("showMembers", !roster);
}

// 后台权限摘要按 GLOBAL 读取。名册由职务和在组关系决定，必须查专用选项。
async function refresh() {
  if (!active || document.hidden) return;
  hide();
  const version = request;
  try {
    const { data } = await groupRoster.options();
    if (version !== request) return;
    choices.value = data;
    if (!data.some(group => group.groupId === selected.value)) {
      selected.value = data[0]?.groupId ?? "";
    }
    if (!data.length) changeMode(false);
    else changeMode(!props.canReadMembers || show.value);
  } catch (err) {
    if (version !== request) return;
    error.value = bizErrorMessage(err, "无法核对可查看的小组，请稍后重试");
    if (!props.canReadMembers) emit("showMembers", false);
  } finally {
    if (version === request) loading.value = false;
  }
}

function denied(id: string) {
  if (id !== selected.value) return;
  hide();
  selected.value = "";
  loading.value = false;
  error.value = "当前小组已不可查看，请重新核对任职和在组关系。";
}
function visibility() {
  if (document.hidden) hide();
  else void refresh();
}
function start() {
  if (active) return;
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
watch(recentSessionEpoch, stop);
onMounted(start);
onActivated(start);
onDeactivated(stop);
onBeforeUnmount(stop);
</script>

<template>
  <div v-if="error" class="main">
    <el-alert :title="error" type="warning" show-icon :closable="false">
      <el-button link type="primary" @click="refresh">重新核对</el-button>
      <el-button v-if="canReadMembers && show" link @click="changeMode(false)"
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
        <el-radio-button :value="true">本组名册</el-radio-button>
      </el-radio-group>
    </div>
    <GroupRosterTable
      v-if="show"
      :key="current.groupId"
      :group="current"
      :groups="choices"
      @select="selected = $event"
      @denied="denied"
      @refresh="refresh"
    />
  </template>
</template>
<style scoped>
.roster-switch {
  margin-bottom: 0;
}
</style>
