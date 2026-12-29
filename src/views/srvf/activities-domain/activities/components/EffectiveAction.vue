<script setup lang="ts">
import { ref, computed, watch, nextTick, onBeforeUnmount } from "vue";
import { ElMessageBox } from "element-plus";
import { message } from "@/utils/message";
import {
  hasPerms,
  recentSessionEpoch,
  isCurrentSessionEpoch
} from "@/utils/auth";
import { getAdminMe } from "@/api/user";
import { getManagedChangeState } from "@/api/srvf-activity-publish-review";
import { getSimpleDraft } from "@/api/srvf-simple-activity";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  audience,
  comparison,
  linked,
  editSchedule,
  requestFor,
  effectiveClient as api,
  type EffectiveTargetDto,
  type ConfirmEffectiveDto,
  type EffectiveComparisonDto,
  type ScheduleForm
} from "@/api/activity-effective";
import ActivityLocationField from "./ActivityLocationField.vue";
import type { LocationSelection } from "./participation-settings";
const props = defineProps<{
  id: string;
  statusCode: string;
  userId?: string;
  memberId?: string | null;
  simple?: boolean;
  editing?: boolean;
  disabled?: boolean;
  version?: string;
}>();
const emit = defineEmits<{
  done: [];
  invalid: [];
  reviewAvailable: [available: boolean];
  directAvailable: [available: boolean];
}>();
const available = ref<EffectiveTargetDto>();
const target = ref<EffectiveTargetDto>();
const review = ref<{
  data: EffectiveComparisonDto;
  command: ConfirmEffectiveDto;
}>();
const form = ref<ScheduleForm>();
const scope = ref(""),
  busy = ref(false),
  error = ref(""),
  unknown = ref(false);
const initial = computed(() => target.value?.statusCode === "draft");
let generation = 0;
const epoch = recentSessionEpoch.value;
function clear() {
  generation++;
  busy.value = false;
  target.value = available.value = undefined;
  review.value = form.value = undefined;
  unknown.value = false;
  error.value = "";
  emit("reviewAvailable", false);
  emit("directAvailable", false);
}
const current = (round: number) =>
  round === generation && isCurrentSessionEpoch(epoch);
async function refresh() {
  clear();
  const round = generation;
  const draft = props.statusCode === "draft";
  if (
    !current(round) ||
    !props.id ||
    (draft
      ? !props.userId || !props.memberId
      : props.statusCode !== "published")
  )
    return;
  if (!hasPerms("activity.publish.record")) {
    emit("reviewAvailable", draft);
    return;
  }
  try {
    const { data } =
      await api.AdminActivityPublishReviewsControllerGetEffectiveTarget(
        props.id
      );
    if (!current(round)) return;
    if (data.items.length === 0) {
      emit("reviewAvailable", draft);
      return;
    }
    const row = data.items[0];
    if (
      data.items.length !== 1 ||
      row.activityId !== props.id ||
      row.statusCode !== props.statusCode
    )
      throw new Error();
    available.value = row;
    emit("directAvailable", draft);
  } catch {
    if (current(round)) error.value = "未能核对发布范围。";
  }
}
watch(
  () => [
    props.id,
    props.statusCode,
    props.userId,
    props.memberId,
    props.version,
    hasPerms("activity.publish.record")
  ],
  refresh,
  { immediate: true, flush: "sync" }
);
watch(recentSessionEpoch, clear, { flush: "sync" });
onBeforeUnmount(() => {
  generation++;
});

// 只有在发起人已核实的详情页才读取单条候选。预览和生效前重读本人及版本，
// 既有确认请求结果未知时只允许同账号以原操作号取回结果。
async function verifyDraft(round: number) {
  const me = await getAdminMe();
  if (!current(round)) return false;
  if (
    me.code !== 0 ||
    !me.data?.memberId ||
    me.data.memberId !== props.memberId ||
    me.data.userId !== props.userId
  )
    return false;
  if (unknown.value) return true;
  if (props.simple) {
    const { code, data } = await getSimpleDraft(props.id);
    return (
      code === 0 &&
      data.activityId === props.id &&
      data.statusCode === "draft" &&
      data.review?.status !== "pending" &&
      data.draftHash === props.version
    );
  }
  const { code, data } = await getManagedChangeState(props.id);
  return (
    code === 0 &&
    data.activity.id === props.id &&
    data.activity.statusCode === "draft" &&
    data.initiator?.id === me.data.memberId &&
    data.publishReview.status !== "pending" &&
    data.activity.updatedAt === props.version
  );
}
let opener: HTMLElement | undefined;
let confirming = false;
const closing = ref(false);
function open(row: EffectiveTargetDto, event: MouseEvent) {
  if (
    busy.value ||
    props.disabled ||
    row !== available.value ||
    !isCurrentSessionEpoch(epoch)
  )
    return;
  closing.value = false;
  opener =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : undefined;
  target.value = row;
  scope.value = "";
  form.value = editSchedule(row, "");
  review.value = undefined;
  error.value = "";
  unknown.value = false;
}
async function allowDiscard() {
  if (!target.value || busy.value || confirming) return false;
  if (
    JSON.stringify(form.value) ===
    JSON.stringify(editSchedule(target.value, scope.value))
  )
    return true;
  confirming = true;
  const current = target.value;
  try {
    await ElMessageBox.confirm("本次修改还没有生效，放弃修改？", "放弃修改", {
      autofocus: false,
      confirmButtonText: "放弃修改",
      cancelButtonText: "继续编辑"
    });
    return target.value === current && !busy.value;
  } catch {
    return false;
  } finally {
    confirming = false;
  }
}
async function close() {
  if (closing.value || !(await allowDiscard())) return;
  closing.value = true;
}
async function restoreFocus() {
  if (!closing.value) return;
  const button = opener;
  target.value = undefined;
  await nextTick();
  if (!target.value && button?.isConnected) button.focus();
}
// 只接管本层。下拉展开时由选择框处理，收起后它仍会拦截冒泡。
function handleEscape(event: KeyboardEvent) {
  if (
    event.key !== "Escape" ||
    event.defaultPrevented ||
    closing.value ||
    event.repeat ||
    event.isComposing ||
    event.keyCode === 229 ||
    confirming ||
    busy.value
  )
    return;
  const source = event.target;
  if (!(source instanceof HTMLElement)) return;
  if (source.closest('[aria-expanded="true"], [role="listbox"]')) return;
  if (source.closest(".el-dialog") !== event.currentTarget) return;
  event.preventDefault();
  event.stopPropagation();
  void close();
}
async function selectScope(id: string) {
  if ((await allowDiscard()) && target.value) {
    scope.value = id;
    form.value = editSchedule(target.value, id);
    error.value = "";
  }
}
function move(p: LocationSelection) {
  if (form.value)
    Object.assign(form.value, {
      location: p.address,
      locationLongitude: String(p.longitude),
      locationLatitude: String(p.latitude)
    });
}
async function proceed() {
  const t = target.value;
  if (
    !t ||
    !form.value ||
    busy.value ||
    closing.value ||
    confirming ||
    props.disabled
  )
    return;
  busy.value = true;
  error.value = "";
  const round = generation;
  let sent = false;
  try {
    if (initial.value && !(await verifyDraft(round))) {
      if (current(round)) {
        clear();
        emit("invalid");
      }
      return;
    }
    if (!current(round) || props.disabled || target.value !== t) return;
    if (!review.value) {
      const dto = requestFor(t, scope.value, form.value);
      const { data } =
        await api.AdminActivityPublishReviewsControllerPreviewEffective(
          t.activityId,
          dto
        );
      if (!current(round) || target.value !== t) return;
      if (
        data.activityId !== t.activityId ||
        data.statusCode !== t.statusCode ||
        !data.snapshotHash
      )
        throw new Error("活动已改变，请重新读取。");
      review.value = {
        data,
        command: {
          ...dto,
          confirmation: true,
          operationKey: crypto.randomUUID(),
          expectedSnapshotHash: data.snapshotHash
        }
      };
    } else {
      sent = true;
      const { data } =
        await api.AdminActivityPublishReviewsControllerConfirmEffective(
          t.activityId,
          review.value.command
        );
      if (!current(round) || target.value !== t) return;
      if (data.activityId !== t.activityId || !data.receiptId)
        throw new Error();
      message(initial.value ? "活动已发布" : "安排已生效", { type: "success" });
      clear();
      emit("done");
    }
  } catch (e) {
    if (!current(round) || target.value !== t) return;
    const response = (
      e as { response?: { status?: number; data?: { code?: number } } }
    ).response;
    if (response?.status === 403 || response?.status === 404) {
      clear();
      emit("invalid");
      return;
    }
    unknown.value = unknown.value || (sent && !response);
    if (response?.data?.code === 20144) {
      review.value = undefined;
      error.value = "活动或名单有变化，输入已保留，请重新核对最新差异。";
    } else
      error.value = unknown.value
        ? "结果未确认，请用原操作重试，系统会先查回执。"
        : e instanceof Error && !response && !("request" in e)
          ? e.message
          : bizErrorMessage(e, "无法完成操作，请检查内容和权限。");
  } finally {
    if (current(round)) busy.value = false;
  }
}
</script>
<template>
  <el-button
    v-if="available && !editing"
    :disabled="disabled"
    :type="available.statusCode === 'draft' ? 'primary' : 'default'"
    @click="open(available, $event)"
    >{{
      available.statusCode === "draft" ? "核对并发布" : "调整时间、地点或名额"
    }}</el-button
  >
  <span v-else-if="error && !editing" role="alert">
    {{ error }}<el-button link @click="refresh">重新核对</el-button>
  </span>
  <el-dialog
    v-if="target && form"
    :model-value="!closing"
    append-to-body
    destroy-on-close
    :close-on-click-modal="false"
    :before-close="close"
    :close-on-press-escape="false"
    :show-close="!busy"
    width="min(560px,94vw)"
    :title="
      review
        ? initial
          ? '确认发布'
          : '核对变更'
        : initial
          ? '发布前核对'
          : '调整安排'
    "
    @closed="restoreFocus"
    @keydown.capture="handleEscape"
  >
    <div class="space-y-3">
      <strong>{{ review?.data.title ?? target.title }}</strong>
      <div v-if="initial">
        <p v-for="line in audience(review?.data ?? target)" :key="line">
          {{ line }}
        </p>
      </div>
      <template v-if="review">
        <div v-for="(row, i) in comparison(review.data)" :key="i">
          <strong>{{ row.name }}</strong>
          <p v-for="line in row.lines" :key="line">{{ line }}</p>
        </div>
        <p>
          {{
            initial
              ? "确认后立即发布，保留原发起人。"
              : "确认后立即生效。按时间或地点变化通知 " +
                review.data.recipientCount +
                " 名受影响的报名者（含待审和候补），保留已有报名。"
          }}
        </p>
      </template>
      <p v-else-if="initial">
        共 {{ target.sessions.length }} 场，下一步核对各场安排。
      </p>
      <el-form v-else :disabled="busy" label-position="top" @submit.prevent>
        <el-form-item label="调整范围"
          ><el-select :model-value="scope" @change="selectScope"
            ><el-option
              value=""
              :label="
                linked(target) ? '整场与唯一场次' : '整场安排'
              " /><el-option
              v-for="s in target.sessions"
              :key="s.sessionId"
              :value="s.sessionId"
              :label="s.name"
          /></el-select>
          <small
            >{{
              scope
                ? "只调整本场次，整场信息保持不变。"
                : linked(target)
                  ? "同步调整整场与唯一场次。"
                  : "仅修改活动概览，各场次的具体安排保持不变。"
            }}时间按北京时间填写。</small
          ></el-form-item
        >
        <div class="flex flex-wrap gap-3">
          <el-form-item label="开始时间"
            ><el-input
              v-model="form.startAt"
              type="datetime-local" /></el-form-item
          ><el-form-item label="结束时间"
            ><el-input v-model="form.endAt" type="datetime-local"
          /></el-form-item>
        </div>
        <el-form-item label="名额（留空不限）"
          ><el-input v-model="form.capacity" inputmode="numeric"
        /></el-form-item>
        <ActivityLocationField
          fixed-mode
          :online="target.isOnline"
          :address="form.location"
          :supplement="form.locationSupplement"
          :longitude="
            form.locationLongitude == null
              ? null
              : Number(form.locationLongitude)
          "
          :latitude="
            form.locationLatitude == null ? null : Number(form.locationLatitude)
          "
          coordinate-system="wgs84"
          @address="form.location = $event"
          @supplement="form.locationSupplement = $event"
          @select="move"
        />
      </el-form>
    </div>
    <template #footer>
      <el-alert
        v-if="error"
        :title="error"
        type="error"
        :closable="false"
        class="mb-2"
      />
      <el-button
        v-if="review && !unknown"
        :disabled="busy"
        @click="
          review = undefined;
          error = '';
        "
        >{{ initial ? "返回" : "返回修改" }}</el-button
      >
      <el-button
        type="primary"
        :disabled="disabled"
        :loading="busy"
        @click="proceed"
        >{{
          unknown
            ? "用原操作重试"
            : review
              ? initial
                ? "确认直接发布"
                : "确认立即生效"
              : initial
                ? "核对发布范围"
                : "核对变更"
        }}</el-button
      >
    </template>
  </el-dialog>
</template>
