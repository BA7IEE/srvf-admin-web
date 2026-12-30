<script setup lang="ts">
import EffectiveAction from "../components/EffectiveAction.vue";
import SubmittedLink from "../submitted/link.vue";
import { useMediaQuery } from "@vueuse/core";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref
} from "vue";
import { ElMessageBox } from "element-plus";
import { getAdminMe } from "@/api/user";
import { getSimpleOrganizations } from "@/api/srvf-simple-activity";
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
import {
  activityFields,
  activityChanges,
  canKeepPreviousPlace,
  beijingInput,
  beijingIso,
  displayTime,
  deadlineText,
  scheduleTime,
  submissionNotice,
  participationProblem,
  publishRegistrationProblem,
  previewRegistration,
  timeProblem
} from "./state";
import {
  canPlanDraft,
  locationError,
  sessionDefaults,
  type LocationPoint
} from "../utils/activity-defaults";
import ActivityDraftFields from "../components/ActivityDraftFields.vue";
import ActivitySetupLink from "../components/ActivitySetupLink.vue";
import ActivityMarkdownView from "../components/ActivityMarkdownView.vue";
import ActivityLocationField from "../components/ActivityLocationField.vue";
import {
  activityVisibilityLabel,
  gradeLabel,
  registrationModeOptions,
  type LocationSelection
} from "../components/participation-settings";

const narrow = useMediaQuery("(max-width: 960px)");
const props = defineProps<{
  detail: ManagedChangeState;
  userId: string;
  startEditing?: boolean;
  addSessionOnOpen?: boolean;
}>();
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
  if (needsProtection.value || !canEditMetric.value) return;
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
const editPanel = ref<{ $el: HTMLElement }>();
const positions = ref<{ name: string; code: string }[]>([]);
const remainingPositions = ref(0);
const error = ref(""),
  notice = ref("");
const canSubmit = ref(false);
const pending = computed(() => props.detail.publishReview.status === "pending");
const creationOrganizationId = ref<string>();
// 父页已核对当前发起人。用创建权续编时，原承办组织还须在本人可发起范围内。
async function checkCreationScope() {
  if (
    pending.value ||
    hasPerms("activity.update.record") ||
    !hasPerms("activity.create.record")
  )
    return;
  const { code, data } = await getSimpleOrganizations();
  if (!active) return;
  if (code !== 0 || !Array.isArray(data))
    throw new DraftIssue("暂时无法核对可发起的组织，请刷新状态后重试。");
  creationOrganizationId.value = data.find(
    org => org.organizationId === activity.value.organizationId
  )?.organizationId;
}
const canEditDraft = computed(
  () =>
    hasPerms("activity.update.record") ||
    (hasPerms("activity.create.record") &&
      !!creationOrganizationId.value &&
      creationOrganizationId.value === activity.value.organizationId)
);
const editable = computed(
  () =>
    activity.value.statusCode === "draft" &&
    !pending.value &&
    !stale.value &&
    canEditDraft.value
);
const canEditMetric = computed(
  () => editable.value && hasPerms("activity.update.record")
);
// 从单场草稿临时打开的添加页，不能在此改走多场提审。
const addingFromSingle = ref(!!props.addSessionOnOpen);
const needsProtection = computed(() => busy.value || !!editing.value);
const form = reactive({
  ...activityFields(activity.value, props.detail.gradeCodes),
  name: "",
  start: "",
  end: "",
  position: "队员",
  address: "",
  supplement: "",
  point: null as LocationPoint | null,
  online: false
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
    if (addingFromSingle.value) emit("reload");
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
    ...activityFields(a, props.detail.gradeCodes),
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
  void nextTick(() =>
    editPanel.value?.$el?.scrollIntoView?.({ block: "nearest" })
  );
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
    await Promise.all([
      readSessions(target),
      readMetric(),
      checkCreationScope()
    ]);
  } catch (e) {
    error.value =
      e instanceof DraftIssue
        ? e.message
        : bizErrorMessage(e, "暂时无法读取草稿，请刷新状态后重试。");
    stale.value = true;
  } finally {
    busy.value = false;
  }
}
onMounted(async () => {
  await loadPage(1);
  if (!active || stale.value || !editable.value) return;
  if (props.addSessionOnOpen) begin("session");
  else if (props.startEditing) begin("details");
});
function locationPatch() {
  return {
    locationText: form.address.trim(),
    locationSupplement: form.supplement.trim(),
    ...(form.online ? {} : form.point)
  };
}
async function saveDetails() {
  const a = activity.value;
  if (!form.title.trim()) throw new DraftIssue("请填写活动标题");
  const problem =
    participationProblem(form) ||
    timeProblem(form.startAt, form.endAt, form.registrationDeadline) ||
    (!canKeepPreviousPlace(form, activityFields(a)) &&
      locationError(form.isOnline, form.location, form.coordinate));
  if (problem) throw new DraftIssue(problem);
  if (
    form.capacity !== null &&
    (!Number.isInteger(form.capacity) ||
      form.capacity < 1 ||
      form.capacity > 2147483647)
  )
    throw new DraftIssue("请填写有效名额，或勾选「不限人数」。");
  const patch = activityChanges(
    form,
    activityFields(a, props.detail.gradeCodes)
  );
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
      addingFromSingle.value ||
      editing.value ||
      !total.value ||
      !ready.value ||
      props.detail.publishReview.emergencyDraft
    )
      return;
    error.value = publishRegistrationProblem(activity.value);
    if (error.value) return;
    busy.value = true;
    const confirmed = await ElMessageBox.confirm(
      `提交「${activity.value.title}」的 ${total.value} 个场次？审核通过后，活动范围为「${activityVisibilityLabel(activity.value.visibilityCode) ?? "无法识别"}」。报名方式为「${previewRegistration(activity.value.registrationModeCode ?? "")}」。${submissionNotice(activity.value)}`,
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
    const [state] = await Promise.all([current(), checkCreationScope()]);
    if (
      !active ||
      !editable.value ||
      state.publishReview.status === "pending" ||
      state.activity.updatedAt !== activity.value.updatedAt ||
      state.activity.organizationId !== activity.value.organizationId
    ) {
      stale.value = true;
      throw new DraftIssue("草稿或审核状态有变化，请刷新核对后再操作。");
    }
    const mode = editing.value;
    if (mode === "metric" && !canEditMetric.value) return;
    sent = true;
    if (kind === "submit") {
      const problem = publishRegistrationProblem(state.activity);
      if (problem) throw new DraftIssue(problem);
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
    if (addingFromSingle.value && mode === "session") {
      if ((after.counts?.sessions ?? 0) < 2) {
        emit("reload");
        return;
      }
      addingFromSingle.value = false;
    }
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
    } else if (editing.value === "metric" && status === 403)
      error.value = "你没有设置成果要求的权限。请联系管理员核对本人权限。";
    else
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
      title="等待发布审核。由发布审核人处理，批准前仍是草稿，暂时不能修改。"
      type="info"
      :closable="false"
      ><SubmittedLink
    /></el-alert>
    <el-alert
      v-else-if="detail.publishReview.status === 'returned'"
      :title="
        detail.publishReview.reviewNote
          ? '退回原因　' + detail.publishReview.reviewNote
          : '审核已退回，请先核对并修改草稿。'
      "
      type="warning"
      :closable="false"
    />
    <el-alert
      v-if="!pending && !busy && !stale && !canEditDraft"
      title="当前账号只能查看。请联系管理员核对承办组织的活动创建或修改权限。"
      type="info"
      :closable="false"
    />
    <el-alert
      v-else-if="initialMode !== 'managed' && editable"
      title="活动地点和场次地点可分别设置。修改后请核对每场的集合点。"
      type="info"
      :closable="false"
    />
    <el-card
      v-if="editing && editing !== 'metric'"
      ref="editPanel"
      class="srvf-panel"
      shadow="never"
    >
      <template #header>{{
        editing === "session"
          ? "添加场次和岗位"
          : editing === "details"
            ? "编辑活动"
            : "修改场次地点 · " + selected?.name
      }}</template>
      <el-form label-position="top" :disabled="busy || stale" @submit.prevent>
        <template v-if="editing === 'details'">
          <ActivityDraftFields
            :model-value="form"
            :activity-id="id"
            managed
            :disabled="busy || stale"
            :fixed-mode="total > 0"
            :original-mode="activity.registrationModeCode"
            :initial-capacity="activity.capacity"
          />
          <p v-if="total" class="mb-3 text-sm">
            场次的时间和地点单独保存。修改后请核对每个场次。
          </p>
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
        <el-form-item v-if="editing !== 'details'" label="场次地点">
          <ActivityLocationField
            fixed-mode
            :disabled="busy || stale"
            :online="form.online"
            :address="form.address"
            :longitude="form.point?.longitude"
            :latitude="form.point?.latitude"
            :supplement="form.supplement"
            @select="choose"
            @address="form.address = $event"
            @supplement="form.supplement = $event"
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
              ? "保存修改"
              : "保存场次地点"
        }}</el-button
      >
      <el-button :disabled="busy" @click="cancel">取消</el-button>
    </el-card>
    <el-card class="srvf-panel" shadow="never">
      <template #header>
        <div class="flex-bc flex-wrap gap-2">
          <h2 class="srvf-section-title">基本信息</h2>
          <el-button
            v-if="editable"
            :disabled="needsProtection"
            @click="begin('details')"
            >编辑活动</el-button
          >
        </div>
      </template>
      <div class="space-y-2 wrap-break-word">
        <el-descriptions
          border
          class="srvf-facts"
          :column="narrow ? 1 : 2"
          :label-width="116"
        >
          <el-descriptions-item label="活动可见范围">
            {{ activityVisibilityLabel(activity.visibilityCode) ?? "无法识别" }}
          </el-descriptions-item>
          <el-descriptions-item label="活动时间">
            {{ scheduleTime(activity.startAt) }} 至
            {{ scheduleTime(activity.endAt) }}（北京时间）
          </el-descriptions-item>
          <el-descriptions-item
            :label="activity.isOnline ? '线上参与方式' : '活动地点'"
          >
            {{ activity.location }}
          </el-descriptions-item>
          <el-descriptions-item
            v-if="
              !activity.isOnline &&
              activity.locationLongitude != null &&
              activity.locationLatitude != null
            "
            label="经纬度"
          >
            {{ activity.locationLongitude }}，{{ activity.locationLatitude }}
          </el-descriptions-item>
          <el-descriptions-item
            v-if="activity.locationSupplement"
            label="具体集合点 / 位置补充"
            :span="narrow ? 1 : 2"
          >
            {{ activity.locationSupplement }}
          </el-descriptions-item>
          <el-descriptions-item
            v-if="activity.description"
            label="活动说明"
            :span="narrow ? 1 : 2"
            >{{ activity.description }}</el-descriptions-item
          >
        </el-descriptions>
        <ActivityMarkdownView
          v-if="activity.content && editing !== 'details'"
          :activity-id="id"
          :content="activity.content"
        />
      </div>
    </el-card>
    <el-card class="srvf-panel" shadow="never">
      <template #header>
        <div class="flex-bc flex-wrap gap-2">
          <h2 class="srvf-section-title">报名</h2>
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
      <div class="mb-3 space-y-1">
        <el-descriptions
          border
          class="srvf-facts"
          :column="narrow ? 1 : 2"
          :label-width="116"
        >
          <el-descriptions-item label="报名方式">
            {{
              registrationModeOptions.find(
                opt => opt.value === activity.registrationModeCode
              )?.label ?? "原稿未列明报名方式"
            }}
          </el-descriptions-item>
          <el-descriptions-item label="名额">{{
            activity.capacity ?? "不限"
          }}</el-descriptions-item>
          <el-descriptions-item label="报名截止">{{
            deadlineText(activity.registrationDeadline)
          }}</el-descriptions-item>
          <el-descriptions-item label="性别限制">
            {{
              activity.genderRequirementCode === "male"
                ? "仅男"
                : activity.genderRequirementCode === "female"
                  ? "仅女"
                  : "不限"
            }}
          </el-descriptions-item>
          <el-descriptions-item label="队员等级限制" :span="narrow ? 1 : 2">{{
            gradeLabel(detail.gradeCodes)
          }}</el-descriptions-item>
          <el-descriptions-item
            v-if="activity.registrationNotes"
            label="报名说明"
            :span="narrow ? 1 : 2"
          >
            <span class="whitespace-pre-wrap">{{
              activity.registrationNotes
            }}</span>
          </el-descriptions-item>
        </el-descriptions>
        <ActivitySetupLink v-if="editable" :activity-id="id" />
      </div>
      <h3 class="srvf-subtitle">场次与岗位（{{ total }}）</h3>
      <el-empty
        v-if="!total && !busy"
        class="srvf-empty-compact"
        description="还没有场次。先添加场次和岗位，再核对发布。"
      />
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
            <el-empty
              v-else
              class="srvf-empty-compact"
              description="还没有岗位。"
            >
              <el-button
                v-if="editable && row.statusCode === 'scheduled'"
                :disabled="busy"
                @click="perform('position')"
                >补上队员岗位</el-button
              >
            </el-empty>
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
    <el-card class="srvf-panel" shadow="never">
      <template #header
        ><h2 class="srvf-section-title">签到与考勤</h2></template
      >
      <p>
        {{
          activity.defaultLocationRequired
            ? "默认需要定位签到"
            : "默认不要求定位签到"
        }}{{
          activity.defaultLocationRequired &&
          activity.defaultCheckInRadiusMeters
            ? "，允许距离 " + activity.defaultCheckInRadiusMeters + " 米"
            : ""
        }}。每场以各自的签到设置为准。
      </p>
    </el-card>
    <el-card class="srvf-panel" shadow="never">
      <template #header><h2 class="srvf-section-title">收尾</h2></template>
      <h3 class="srvf-subtitle mb-2!">成果要求</h3>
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
              :label="
                '必须填报 · ' + opt.name + '（第 ' + opt.version + ' 版）'
              "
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
              : pending
                ? "当前未显示成果要求。"
                : "请在发布前选好成果要求。"
          }}</span>
          <el-button
            v-if="canEditMetric && metric"
            :disabled="needsProtection"
            @click="chooseMetric"
            >选择成果要求</el-button
          >
        </template>
      </div>
    </el-card>
    <p v-if="error" class="text-(--el-color-danger)" role="alert">
      {{ error }}
    </p>
    <p v-if="detail.publishReview.emergencyDraft">
      <ActivitySetupLink :activity-id="id" emergency />
    </p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <div class="flex flex-wrap gap-2">
      <EffectiveAction
        v-if="!pending && !detail.publishReview.emergencyDraft"
        :id="id"
        :draft-source="activity"
        status-code="draft"
        :user-id="userId"
        :member-id="detail.initiator?.id"
        :version="activity.updatedAt"
        :disabled="needsProtection || !total || !ready || stale"
        @review-available="canSubmit = $event"
        @invalid="refresh"
        @reload-draft="refresh"
        @done="refresh"
      />
      <el-button
        v-if="
          canSubmit &&
          editable &&
          !addingFromSingle &&
          !detail.publishReview.emergencyDraft
        "
        :disabled="needsProtection || !total || !ready"
        type="primary"
        @click="perform('submit')"
        >提交发布审核</el-button
      >
      <el-button :disabled="busy" @click="refresh">刷新状态</el-button>
    </div>
  </div>
</template>
