<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { ElMessageBox } from "element-plus";
import { getAdminMe } from "@/api/user";
import { hasPerms } from "@/utils/auth";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  getManagedMetric,
  getManagedMetricOptions,
  saveManagedMetric,
  type ManagedMetric,
  type MetricOption,
  createDraftSession,
  createDraftPosition,
  getDraftPositions,
  getManagedChangeState,
  updateDraftSessionLocation,
  getManagedSessionLocations,
  sessionLocationPageSize,
  submitManagedDraft,
  updateManagedDraft,
  type ManagedChangeState,
  type ManagedSessionLocation
} from "@/api/srvf-activity-publish-review";
import { beijingInput, beijingIso, displayTime, timeProblem } from "./state";
import {
  canPlanDraft,
  locationError,
  sessionDefaults,
  type LocationPoint
} from "../utils/activity-defaults";
import ActivityMarkdownEditor from "../components/ActivityMarkdownEditor.vue";
import ActivityMarkdownView from "../components/ActivityMarkdownView.vue";
import ActivityLocationField from "../components/ActivityLocationField.vue";
import {
  activityVisibilityLabel,
  activityVisibilityOptions,
  type ActivityVisibility,
  type LocationSelection
} from "../components/participation-settings";

const props = defineProps<{ detail: ManagedChangeState; userId: string }>();
const emit = defineEmits<{
  reload: [];
  changed: [state: ManagedChangeState];
  invalidate: [];
}>();
const activity = computed(() => props.detail.activity);
const id = activity.value.id;
const initialMode = props.detail.draftCreationMode;
const sessions = ref<ManagedSessionLocation[]>([]);
const page = ref(1),
  total = ref(0);
const busy = ref(false),
  stale = ref(false);
const editing = ref<"details" | "session" | "location" | "metric">();
const metric = ref<ManagedMetric>();
const options = ref<MetricOption[]>([]);
const metricChoice = ref("");
const ready = computed(
  () =>
    !!metric.value?.selectable &&
    metric.value.metricRequirementCode !== "unconfigured"
);
async function readMetric() {
  const { code, data } = await getManagedMetric(id);
  if (code !== 0 || data.activityId !== id)
    throw new DraftIssue("未读取到当前活动的成果要求。");
  metric.value = data;
}
async function chooseMetric() {
  if (needsProtection.value || !editable.value) return;
  busy.value = true;
  error.value = notice.value = "";
  try {
    const list = await getManagedMetricOptions(activity.value.organizationId);
    if (!active) return;
    options.value = list;
    metricChoice.value =
      metric.value?.metricRequirementCode === "not_required"
        ? "none"
        : (metric.value?.metricSetPointer?.id ?? "");
    editing.value = "metric";
  } catch (e) {
    error.value = bizErrorMessage(e, "无法读取成果指标，请刷新核对。");
  } finally {
    busy.value = false;
  }
}
async function saveMetric() {
  const choice = options.value.find(row => row.id === metricChoice.value);
  if ((!choice && metricChoice.value !== "none") || !metric.value)
    throw new DraftIssue("请选择本次活动的成果要求。");
  const result = await saveManagedMetric(
    id,
    metric.value.metricSelectionRevision,
    choice ?? null
  );
  if (result.code !== 0 || result.data.activityId !== id)
    throw new DraftIssue("请刷新确认成果要求。");
}

const selected = ref<ManagedSessionLocation>();
const positions = ref<{ name: string; code: string }[]>([]);
const remainingPositions = ref(0);
const error = ref(""),
  notice = ref("");
const pending = computed(() => props.detail.publishReview.status === "pending");
const editable = computed(
  () => !pending.value && !stale.value && hasPerms("activity.update.record")
);
const needsProtection = computed(() => busy.value || !!editing.value);
const form = reactive({
  title: "",
  visibilityCode: "internal" as ActivityVisibility,
  description: "",
  body: "",
  name: "",
  start: "",
  end: "",
  capacity: null as number | null,
  position: "队员",
  address: "",
  supplement: "",
  point: null as LocationPoint | null,
  online: false
});
const initialBody = computed(() => {
  const content = activity.value.content;
  return content &&
    typeof content === "object" &&
    "body" in content &&
    typeof content.body === "string"
    ? content.body
    : "";
});
let active = true;
onBeforeUnmount(() => {
  active = false;
});
async function confirmLeave() {
  if (busy.value) return false;
  if (!editing.value) return true;
  return ElMessageBox.confirm(
    "尚有未保存的内容。确定放弃本次编辑？",
    "退出编辑",
    {
      confirmButtonText: "放弃编辑",
      cancelButtonText: "继续编辑"
    }
  ).then(
    () => true,
    () => false
  );
}
defineExpose({ confirmLeave, needsProtection });
async function cancel() {
  if (await confirmLeave()) {
    editing.value = undefined;
    error.value = "";
  }
}
function begin(
  mode: NonNullable<typeof editing.value>,
  row?: ManagedSessionLocation
) {
  if (needsProtection.value || !editable.value) return;
  const a = activity.value;
  const longitude = row ? row.longitude : a.locationLongitude;
  const latitude = row ? row.latitude : a.locationLatitude;
  selected.value = row;
  Object.assign(form, {
    title: a.title,
    visibilityCode: a.visibilityCode ?? "internal",
    description: a.description ?? "",
    body: initialBody.value,
    start: beijingInput(a.startAt).slice(0, 16),
    end: beijingInput(a.endAt).slice(0, 16),
    name: `第${total.value + 1}场`,
    capacity: a.capacity ?? null,
    position: "队员",
    online: a.isOnline,
    address: row ? row.locationText : a.location,
    point:
      longitude != null && latitude != null ? { longitude, latitude } : null,
    supplement: (row ? row.locationSupplement : a.locationSupplement) ?? ""
  });
  error.value = notice.value = "";
  editing.value = mode;
}
function changeMode(online: boolean) {
  form.online = online;
  form.point = null;
  form.address = form.supplement = "";
}
function choose(value: LocationSelection) {
  form.address = value.address;
  form.point = { latitude: value.latitude, longitude: value.longitude };
}
class DraftIssue extends Error {}
async function current() {
  const [me, state] = await Promise.all([
    getAdminMe(),
    getManagedChangeState(id)
  ]);
  if (
    !active ||
    me.code !== 0 ||
    me.data.userId !== props.userId ||
    state.code !== 0 ||
    !canPlanDraft(id, me.data.memberId, state.data, initialMode)
  ) {
    if (active) emit("invalidate");
    throw new DraftIssue("账号或草稿状态有变化，请重新打开。");
  }
  return state.data;
}
async function readSessions(target = page.value) {
  const { code, data } = await getManagedSessionLocations(id, target);
  if (code !== 0) throw new DraftIssue("场次读取失败，请刷新。");
  if (!active) return;
  sessions.value = data.items;
  total.value = data.total;
  page.value = target;
  selected.value = undefined;
}
async function viewPositions(row: ManagedSessionLocation) {
  if (needsProtection.value) return;
  if (selected.value === row) {
    selected.value = undefined;
    return;
  }
  busy.value = true;
  error.value = "";
  try {
    const { code, data } = await getDraftPositions(id, row.sessionId);
    if (code !== 0) throw new DraftIssue("岗位读取失败，请重试。");
    positions.value = data.items;
    remainingPositions.value = data.total - data.items.length;
    selected.value = row;
  } catch (e) {
    error.value = bizErrorMessage(e, "暂时无法读取岗位。");
  } finally {
    busy.value = false;
  }
}
async function loadPage(target: number) {
  if (needsProtection.value) return;
  busy.value = true;
  error.value = "";
  try {
    await Promise.all([readSessions(target), readMetric()]);
  } catch (e) {
    error.value = bizErrorMessage(e, "场次读取失败，请刷新。");
    stale.value = true;
  } finally {
    busy.value = false;
  }
}
onMounted(() => loadPage(1));
function locationPatch() {
  return {
    locationText: form.address.trim(),
    locationSupplement: form.supplement.trim(),
    ...(form.online ? {} : form.point)
  };
}
async function saveDetails() {
  const a = activity.value;
  const place = locationPatch();
  const changed =
    form.online !== a.isOnline ||
    place.locationText !== a.location ||
    (form.point?.longitude ?? null) !== (a.locationLongitude ?? null) ||
    (form.point?.latitude ?? null) !== (a.locationLatitude ?? null);
  const noteChanged = place.locationSupplement !== (a.locationSupplement ?? "");
  const problem = locationError(form.online, form.address, form.point);
  if ((changed || noteChanged) && problem) throw new DraftIssue(problem);
  if (!form.title.trim()) throw new DraftIssue("请填写活动标题");
  const patch = {
    ...(form.title.trim() !== a.title ? { title: form.title.trim() } : {}),
    ...(form.visibilityCode !== (a.visibilityCode ?? "internal")
      ? { visibilityCode: form.visibilityCode }
      : {}),
    ...(form.description.trim() !== (a.description ?? "")
      ? { description: form.description.trim() }
      : {}),
    ...(form.body !== initialBody.value
      ? { content: { format: "markdown" as const, body: form.body } }
      : {}),
    ...(changed
      ? {
          isOnline: form.online,
          location: place.locationText,
          ...(form.online
            ? {
                defaultLocationRequired: false,
                defaultCheckInRadiusMeters: null
              }
            : {
                locationLongitude: form.point?.longitude,
                locationLatitude: form.point?.latitude
              })
        }
      : {}),
    ...(noteChanged || changed
      ? { locationSupplement: place.locationSupplement }
      : {})
  };
  if (!Object.keys(patch).length) throw new DraftIssue("还没有修改内容。");
  const { code, data } = await updateManagedDraft(id, {
    expectedUpdatedAt: a.updatedAt,
    ...patch
  });
  if (code !== 0 || data.activity?.id !== id)
    throw new DraftIssue("没有收到草稿保存结果，请刷新核对。");
}
async function addSession() {
  const a = activity.value;
  const issue =
    timeProblem(form.start, form.end) ||
    locationError(a.isOnline, form.address, form.point);
  if (issue) throw new DraftIssue(issue);
  const startAt = beijingIso(form.start),
    endAt = beijingIso(form.end);
  if (
    Date.parse(startAt) < Date.parse(a.startAt) ||
    Date.parse(endAt) > Date.parse(a.endAt)
  )
    throw new DraftIssue("场次时间须在活动起止时间内。");
  if (!form.name.trim() || !form.position.trim())
    throw new DraftIssue("请填写场次和岗位名称。");
  const saved = await createDraftSession(id, {
    code: "session_" + crypto.randomUUID().replaceAll("-", ""),
    name: form.name.trim(),
    startAt,
    endAt,
    capacity: form.capacity ?? null,
    ...sessionDefaults(a, form)
  });
  if (saved.code !== 0 || !saved.data.sessionId)
    throw new DraftIssue("没有收到场次保存结果，请刷新核对。");
  try {
    const result = await createDraftPosition(
      id,
      saved.data.sessionId,
      form.position.trim(),
      form.capacity ?? null
    );
    if (result.code !== 0 || !result.data?.positionId) throw new DraftIssue("");
  } catch {
    editing.value = undefined;
    notice.value =
      "场次已保存，岗位结果待核对。请点该场次的「查看岗位」，没有岗位时可以单独补上。";
  }
}
async function saveLocation() {
  const issue = locationError(form.online, form.address, form.point);
  if (issue) throw new DraftIssue(issue);
  const row = selected.value;
  if (!row) throw new DraftIssue("请重新选择场次。");
  const result = await updateDraftSessionLocation(
    id,
    row.sessionId,
    locationPatch()
  );
  if (result.code !== 0 || result.data.sessionId !== row.sessionId)
    throw new DraftIssue("请刷新核对场次地点。");
}
async function perform(kind: "save" | "submit" | "position") {
  if (busy.value || !editable.value) return;
  if (kind === "submit") {
    if (
      editing.value ||
      !total.value ||
      !ready.value ||
      props.detail.publishReview.emergencyDraft
    )
      return;
    busy.value = true;
    const confirmed = await ElMessageBox.confirm(
      `提交「${activity.value.title}」的 ${total.value} 个场次？审核通过后，活动范围为「${activityVisibilityLabel(activity.value.visibilityCode) ?? "无法识别"}」。`,
      "提交发布审核",
      { confirmButtonText: "确认提交", cancelButtonText: "再检查一下" }
    ).then(
      () => true,
      () => false
    );
    if (!confirmed || !active || !editable.value) {
      busy.value = false;
      return;
    }
  }
  busy.value = true;
  error.value = notice.value = "";
  let sent = false,
    completed = false;
  try {
    const state = await current();
    if (
      !active ||
      !editable.value ||
      state.publishReview.status === "pending" ||
      state.activity.updatedAt !== activity.value.updatedAt
    ) {
      stale.value = true;
      throw new DraftIssue("草稿或审核状态有变化，请刷新核对后再操作。");
    }
    const mode = editing.value;
    sent = true;
    if (kind === "submit") {
      const result = await submitManagedDraft(id);
      if (result.code !== 0 || result.data.activityId !== id)
        throw new DraftIssue("请刷新确认审核状态。");
    } else if (kind === "position") {
      const row = selected.value;
      if (!row || (await getDraftPositions(id, row.sessionId)).data.total !== 0)
        throw new DraftIssue("请先重新查看岗位。");
      const result = await createDraftPosition(
        id,
        row.sessionId,
        "队员",
        row.capacity ?? null
      );
      if (result.code !== 0 || !result.data.positionId)
        throw new DraftIssue("请重新核对岗位。");
    } else if (mode === "metric") await saveMetric();
    else if (mode === "details") await saveDetails();
    else if (mode === "session") await addSession();
    else if (mode === "location") await saveLocation();
    else return;
    completed = true;
    editing.value = undefined;
    const after = await current();
    if (!active) return;
    emit("changed", after);
    if (mode === "metric") await readMetric();
    await readSessions(
      mode === "session"
        ? Math.ceil((total.value + 1) / sessionLocationPageSize)
        : page.value
    );
    if (kind === "submit" && after.publishReview.status !== "pending")
      throw new DraftIssue("请刷新核对最新审核状态。");
    if (!notice.value)
      notice.value =
        kind === "submit"
          ? "已提交，等待审核。"
          : kind === "position"
            ? "岗位已补上。"
            : "已保存。";
  } catch (e) {
    const status = (e as { response?: { status?: number } })?.response?.status;
    if (
      completed ||
      (sent && !(e instanceof DraftIssue) && (!status || status >= 500))
    ) {
      stale.value = true;
      error.value = "暂时无法核对保存结果，请刷新状态，先不要重复提交。";
    } else
      error.value =
        e instanceof DraftIssue
          ? e.message
          : bizErrorMessage(e, "操作失败，请核对草稿。");
  } finally {
    busy.value = false;
  }
}
async function refresh() {
  if (await confirmLeave()) emit("reload");
}
</script>

<template>
  <div class="space-y-4">
    <el-alert
      v-if="pending"
      title="已提交发布审核，审核期间不能修改。"
      type="info"
      :closable="false"
    />
    <el-alert
      v-else-if="detail.publishReview.status === 'returned'"
      :title="
        detail.publishReview.reviewNote
          ? '退回原因　' + detail.publishReview.reviewNote
          : '审核已退回，修改后可以重新提交。'
      "
      type="warning"
      :closable="false"
    />
    <el-alert
      v-if="!pending && !hasPerms('activity.update.record')"
      title="当前账号只能在这里查看。如需修改，请联系活动管理员。"
      type="info"
      :closable="false"
    />
    <el-alert
      v-else-if="initialMode !== 'managed' && editable"
      title="活动地点和场次地点可分别设置。修改后请核对每场的集合点。"
      type="info"
      :closable="false"
    />
    <el-card shadow="never">
      <template #header>
        <div class="flex-bc flex-wrap gap-2">
          <h2 class="font-medium">活动安排</h2>
          <el-button
            v-if="editable"
            :disabled="needsProtection"
            @click="begin('details')"
            >编辑活动和正文</el-button
          >
        </div>
      </template>
      <div class="space-y-2 wrap-break-word">
        <p>
          活动可见范围　{{
            activityVisibilityLabel(activity.visibilityCode) ?? "无法识别"
          }}
        </p>
        <p>
          {{ displayTime(activity.startAt) }} 至
          {{ displayTime(activity.endAt) }}（北京时间）
        </p>
        <p>
          {{ activity.isOnline ? "线上参与方式" : "活动地点" }}　{{
            activity.location
          }}
        </p>
        <p
          v-if="
            !activity.isOnline &&
            activity.locationLongitude != null &&
            activity.locationLatitude != null
          "
        >
          经纬度　{{ activity.locationLongitude }}，{{
            activity.locationLatitude
          }}
        </p>
        <p v-if="activity.locationSupplement">
          具体集合点 / 位置补充　{{ activity.locationSupplement }}
        </p>
        <p v-if="activity.description">{{ activity.description }}</p>
        <ActivityMarkdownView
          v-if="activity.content && editing !== 'details'"
          :activity-id="id"
          :content="activity.content"
        />
      </div>
    </el-card>
    <el-card shadow="never">
      <template #header>
        <div class="flex-bc flex-wrap gap-2">
          <h2 class="font-medium">场次与岗位（{{ total }}）</h2>
          <el-button
            v-if="editable"
            type="primary"
            plain
            :disabled="needsProtection"
            @click="begin('session')"
            >添加场次</el-button
          >
        </div>
      </template>
      <p v-if="!total && !busy" class="text-sm">
        还没有场次。先添加场次和岗位，再提交审核。
      </p>
      <ul v-else>
        <li
          v-for="row in sessions"
          :key="row.sessionId"
          class="mb-3 space-y-1 wrap-break-word"
        >
          <div class="flex flex-wrap items-center gap-2">
            <strong>{{ row.name }}</strong>
            <span
              >{{ displayTime(row.startAt) }} 至
              {{ displayTime(row.endAt) }}</span
            >
            <el-button
              link
              type="primary"
              :disabled="needsProtection"
              @click="viewPositions(row)"
            >
              {{ selected === row && !editing ? "收起岗位" : "查看岗位" }}
            </el-button>
            <el-button
              v-if="editable && row.statusCode === 'scheduled'"
              link
              type="primary"
              :disabled="needsProtection"
              @click="begin('location', row)"
              >修改场次地点</el-button
            >
          </div>
          <p>{{ row.locationText }}</p>
          <p v-if="row.locationSupplement">
            具体集合点 / 位置补充　{{ row.locationSupplement }}
          </p>
          <template v-if="!editing && selected === row">
            <p v-if="positions.length">
              岗位　{{ positions.map(item => item.name).join("、")
              }}<span v-if="remainingPositions"
                >，另有 {{ remainingPositions }} 个岗位</span
              >
            </p>
            <p v-else>
              还没有岗位。<el-button
                v-if="editable && row.statusCode === 'scheduled'"
                :disabled="busy"
                @click="perform('position')"
                >补上队员岗位</el-button
              >
            </p>
          </template>
        </li>
      </ul>
      <el-pagination
        v-if="total > sessionLocationPageSize"
        :disabled="needsProtection"
        :page-size="sessionLocationPageSize"
        :total="total"
        :current-page="page"
        layout="prev, pager, next"
        @current-change="loadPage"
      />
    </el-card>
    <el-card shadow="never">
      <template #header><h2 class="font-medium">成果要求</h2></template>
      <div class="flex flex-wrap items-center gap-3">
        <template v-if="editing === 'metric'">
          <el-select
            v-model="metricChoice"
            placeholder="请选择成果要求"
            aria-label="成果要求"
            :disabled="busy"
            class="max-w-sm"
          >
            <el-option label="无需填报成果" value="none" />
            <el-option
              v-for="opt in options"
              :key="opt.id"
              :label="'必须填报 · ' + opt.name + '（v' + opt.version + '）'"
              :value="opt.id"
            />
          </el-select>
          <el-button
            type="primary"
            :loading="busy"
            :disabled="!metricChoice || stale"
            @click="perform('save')"
            >保存成果要求</el-button
          >
          <el-button :disabled="busy" @click="cancel">取消</el-button>
        </template>
        <template v-else>
          <span v-if="metric">{{
            ready
              ? metric.metricRequirementCode === "required"
                ? "必须填报 · " + metric.metricSetName
                : "无需填报成果"
              : "请在提交审核前选好成果要求。"
          }}</span>
          <el-button
            v-if="editable && metric"
            :disabled="needsProtection"
            @click="chooseMetric"
            >选择成果要求</el-button
          >
        </template>
      </div>
    </el-card>
    <el-card v-if="editing && editing !== 'metric'" shadow="never">
      <template #header>{{
        editing === "session"
          ? "添加场次和岗位"
          : editing === "details"
            ? "编辑活动和正文"
            : "修改场次地点 · " + selected?.name
      }}</template>
      <el-form label-position="top" :disabled="busy || stale" @submit.prevent>
        <template v-if="editing === 'details'">
          <el-form-item label="活动标题"
            ><el-input v-model="form.title" maxlength="100"
          /></el-form-item>
          <el-form-item label="活动可见范围">
            <el-select v-model="form.visibilityCode" class="w-full!">
              <el-option
                v-for="option in activityVisibilityOptions"
                :key="option.value"
                :value="option.value"
                :label="option.label"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="简短说明"
            ><el-input
              v-model="form.description"
              type="textarea"
              maxlength="2000"
          /></el-form-item>
        </template>
        <template v-if="editing === 'session'">
          <el-form-item label="场次名称"
            ><el-input v-model="form.name" maxlength="200"
          /></el-form-item>
          <div class="grid gap-x-4 md:grid-cols-2">
            <el-form-item label="开始时间（北京时间）"
              ><el-input v-model="form.start" type="datetime-local"
            /></el-form-item>
            <el-form-item label="结束时间（北京时间）"
              ><el-input v-model="form.end" type="datetime-local"
            /></el-form-item>
            <el-form-item label="岗位名称"
              ><el-input v-model="form.position" maxlength="200"
            /></el-form-item>
            <el-form-item label="本场及岗位名额（留空不限）"
              ><el-input-number
                v-model="form.capacity"
                :min="1"
                :precision="0"
                :controls="false"
            /></el-form-item>
          </div>
          <p class="mb-2 text-sm">
            本场默认使用活动地点，可单独修改。签到、签退窗口覆盖活动全程。
          </p>
        </template>
        <el-form-item :label="editing === 'details' ? '活动地点' : '场次地点'">
          <ActivityLocationField
            :fixed-mode="editing !== 'details' || total > 0"
            :disabled="busy || stale"
            :online="form.online"
            :address="form.address"
            :longitude="form.point?.longitude"
            :latitude="form.point?.latitude"
            :supplement="form.supplement"
            @select="choose"
            @mode="changeMode"
            @address="form.address = $event"
            @supplement="form.supplement = $event"
          />
          <p v-if="editing === 'details' && total" class="mt-1 text-sm">
            已有场次的地点单独保存。修改活动地点后，请逐场核对。
          </p>
        </el-form-item>
        <el-form-item v-if="editing === 'details'" label="详情正文">
          <ActivityMarkdownEditor
            v-model="form.body"
            :activity-id="id"
            managed
            :disabled="busy || stale"
          />
        </el-form-item>
      </el-form>
      <el-button
        type="primary"
        :loading="busy"
        :disabled="stale"
        @click="perform('save')"
        >{{
          editing === "session"
            ? "保存场次和岗位"
            : editing === "details"
              ? "保存活动和正文"
              : "保存场次地点"
        }}</el-button
      >
      <el-button :disabled="busy" @click="cancel">取消</el-button>
    </el-card>
    <p v-if="error" class="text-(--el-color-danger)" role="alert">
      {{ error }}
    </p>
    <p v-if="detail.publishReview.emergencyDraft">
      应急活动请在队员端按应急流程补全资料。
    </p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <div class="flex flex-wrap gap-2">
      <el-button
        v-if="editable"
        type="primary"
        :disabled="
          needsProtection ||
          !total ||
          !ready ||
          !!detail.publishReview.emergencyDraft
        "
        @click="perform('submit')"
        >提交发布审核</el-button
      >
      <el-button :disabled="busy" @click="refresh">刷新状态</el-button>
    </div>
  </div>
</template>
