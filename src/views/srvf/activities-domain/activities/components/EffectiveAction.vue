<script setup lang="ts">
import { ref, computed, watch, nextTick, onBeforeUnmount } from "vue";
import { useEventListener } from "@vueuse/core";
import { ElMessageBox, type ButtonInstance } from "element-plus";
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
import { initialTimeIssue } from "../simple/review-state";
import ActivityLocationField from "./ActivityLocationField.vue";
import PublicationSummary from "./PublicationSummary.vue";
import {
  checkPublishAudience,
  checkPublishPreview,
  draftPoint,
  draftUsesFirstCome,
  PublishAudienceMismatch,
  type PublishDraftSource
} from "../simple/state";
import type { LocationSelection } from "./participation-settings";
const props = defineProps<{
  id: string;
  statusCode: string;
  userId?: string;
  memberId?: string | null;
  simple?: boolean;
  draftSource?: PublishDraftSource;
  editing?: boolean;
  disabled?: boolean;
  version?: string;
}>();
const emit = defineEmits<{
  done: [];
  invalid: [];
  reloadDraft: [];
  reviewAvailable: [available: boolean];
  directAvailable: [available: boolean];
}>();
const available = ref<EffectiveTargetDto>();
const target = ref<EffectiveTargetDto>();
const review = ref<{
  data: EffectiveComparisonDto;
  draftFirstCome?: boolean;
  deadline?: string | null;
  command: ConfirmEffectiveDto;
}>();
const form = ref<ScheduleForm>();
const scope = ref(""),
  busy = ref(false),
  error = ref(""),
  unknown = ref(false);
const writing = ref(false);
const mismatched = ref(false);
const initial = computed(() => target.value?.statusCode === "draft");
let generation = 0;
const epoch = recentSessionEpoch.value;
function clear() {
  generation++;
  busy.value = false;
  writing.value = false;
  mismatched.value = false;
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

async function sameAuthor(round: number) {
  const me = await getAdminMe();
  return (
    current(round) &&
    me.code === 0 &&
    !!me.data?.memberId &&
    me.data.memberId === props.memberId &&
    me.data.userId === props.userId
  );
}
function invalidateDraft(round: number) {
  if (!current(round)) return;
  clear();
  emit("invalid");
}

// 只有在发起人已核实的详情页才读取单条候选。预览和生效前重读本人及版本，
// 结果未知时仅本人可按原操作重试。没有既有回执时仍可能首次生效。
async function verifyDraft(
  round: number,
  proposal: EffectiveTargetDto
): Promise<
  | false
  | {
      point?: string;
      sessionId?: string;
      firstCome?: boolean;
      deadline?: string | null;
    }
> {
  if (!(await sameAuthor(round))) return false;
  if (unknown.value) return {};
  if (!props.draftSource) return false;
  checkPublishAudience(proposal, props.draftSource);
  if (props.simple) {
    const { code, data } = await getSimpleDraft(props.id);
    if (
      code !== 0 ||
      data.activityId !== props.id ||
      data.statusCode !== "draft" ||
      data.review?.status === "pending" ||
      data.draftHash !== props.version
    )
      return false;
    checkPublishAudience(proposal, data);
    return {
      deadline: data.instance.registrationDeadline,
      point: draftPoint(data),
      sessionId: data.session.id,
      firstCome: draftUsesFirstCome(data)
    };
  }
  const { code, data } = await getManagedChangeState(props.id);
  if (
    code !== 0 ||
    data.activity.id !== props.id ||
    data.activity.statusCode !== "draft" ||
    data.initiator?.id !== props.memberId ||
    data.publishReview.status === "pending" ||
    data.activity.updatedAt !== props.version
  )
    return false;
  checkPublishAudience(proposal, data.activity);
  return {
    firstCome: draftUsesFirstCome(data.activity),
    deadline: data.activity.registrationDeadline
  };
}
let opener: HTMLElement | undefined;
let confirming = false;
const closing = ref<"cancel" | "published">();
const safeAction = ref<ButtonInstance>();
function focusReturn() {
  void nextTick(() => {
    if (target.value && !closing.value)
      safeAction.value?.$el.focus({ preventScroll: true });
  });
}
// 只绑定当前发布弹窗的遮罩。按下时阻止浏览器把焦点移到 body，
// 紧随其后的 Escape 仍由本层处理，不需要在页面上监听按键。
useEventListener(
  () => safeAction.value?.$el.closest('[role="dialog"]'),
  "mousedown",
  (event: MouseEvent) => {
    if (event.target !== event.currentTarget || closing.value) return;
    event.preventDefault();
    focusReturn();
  }
);
let lastPointer:
  | Pick<MouseEvent, "clientX" | "clientY" | "timeStamp">
  | undefined;
function rememberPointer({ detail, clientX, clientY, timeStamp }: MouseEvent) {
  lastPointer = detail ? { clientX, clientY, timeStamp } : undefined;
}
function guardPublishClick(event: MouseEvent) {
  if (
    !initial.value ||
    !(event.target instanceof Element) ||
    !event.target.closest("button")
  )
    return;
  const previous = lastPointer;
  rememberPointer(event);
  // 快速连点可能落到刚换位的确认或重试按钮上。触屏会把点击吸附到附近按钮。
  if (
    event.detail > 1 ||
    (event.detail &&
      previous &&
      event.timeStamp - previous.timeStamp < 400 &&
      Math.hypot(
        event.clientX - previous.clientX,
        event.clientY - previous.clientY
      ) <= 12)
  ) {
    event.preventDefault();
    event.stopPropagation();
    focusReturn();
  }
}
function open(row: EffectiveTargetDto, event: MouseEvent) {
  if (
    busy.value ||
    props.disabled ||
    target.value ||
    row !== available.value ||
    !isCurrentSessionEpoch(epoch)
  )
    return;
  closing.value = undefined;
  mismatched.value = false;
  opener =
    event.currentTarget instanceof HTMLElement
      ? event.currentTarget
      : undefined;
  target.value = row;
  if (initial.value) rememberPointer(event);
  scope.value = "";
  form.value = editSchedule(row, "");
  // 关闭后再次打开，结果未知的确认仍使用原操作号，只能由本人主动重试。
  if (!initial.value || !unknown.value) {
    unknown.value = false;
    review.value = undefined;
    error.value = "";
    if (initial.value) void proceed();
  }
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
  if (closing.value || writing.value) return;
  if (!initial.value && !(await allowDiscard())) return;
  // 预览可以中途取消。下一次打开时不能接收上次的迟到结果。
  generation++;
  busy.value = false;
  closing.value = "cancel";
}
function backToDraft() {
  if (!mismatched.value) return close();
  if (busy.value || closing.value || !target.value) return;
  clear();
  emit("reloadDraft");
}
async function restoreFocus() {
  if (!closing.value || !target.value) return;
  if (closing.value === "published") {
    clear();
    emit("done");
    return;
  }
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
    writing.value ||
    (busy.value && !initial.value)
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
    mismatched.value ||
    busy.value ||
    closing.value ||
    confirming ||
    props.disabled
  )
    return;
  // 保持焦点在同一弹窗，避免加载时禁用或卸载已聚焦的按钮。
  if (initial.value) focusReturn();
  busy.value = true;
  writing.value = !!review.value;
  error.value = "";
  const round = generation;
  let sent = false;
  try {
    const verified = initial.value
      ? await verifyDraft(round, review.value?.data ?? t)
      : {};
    if (!verified) return invalidateDraft(round);
    if (!current(round) || props.disabled || target.value !== t) return;
    if (!review.value) {
      const dto = requestFor(t, scope.value, form.value);
      const { data } =
        await api.AdminActivityPublishReviewsControllerPreviewEffective(
          t.activityId,
          dto
        );
      if (!current(round) || target.value !== t) return;
      if (initial.value) {
        // 请求在途时也可能换绑。先清理已失效的身份，不能把上一人的内容当作范围错误显示。
        if (!(await sameAuthor(round))) return invalidateDraft(round);
        if (!current(round) || target.value !== t) return;
        checkPublishAudience(data, t);
      }
      if (
        data.activityId !== t.activityId ||
        data.statusCode !== t.statusCode ||
        data.organizationId !== t.organizationId ||
        !data.snapshotHash
      )
        throw new Error("活动已改变，请重新读取。");
      if (initial.value) {
        checkPublishPreview(data, verified);
        const problem = initialTimeIssue(
          data.overview.endAt,
          verified.deadline
        );
        if (problem) throw new Error(problem + "，请返回草稿修改并保存。");
      }
      review.value = {
        data,
        deadline: verified.deadline,
        draftFirstCome:
          verified.firstCome &&
          !!props.draftSource &&
          draftUsesFirstCome(props.draftSource),
        command: {
          ...dto,
          confirmation: true,
          operationKey: crypto.randomUUID(),
          expectedSnapshotHash: data.snapshotHash
        }
      };
    } else {
      if (initial.value && !unknown.value && !(await sameAuthor(round)))
        return invalidateDraft(round);
      if (!current(round) || props.disabled || target.value !== t) return;
      if (initial.value && !unknown.value) {
        if (review.value.deadline !== verified.deadline)
          throw new Error("报名截止时间已变化，请返回草稿重新核对。");
        const problem = initialTimeIssue(
          review.value.data.overview.endAt,
          verified.deadline
        );
        if (problem) throw new Error(problem + "，请返回草稿修改并保存。");
      }
      sent = true;
      const { data } =
        await api.AdminActivityPublishReviewsControllerConfirmEffective(
          t.activityId,
          review.value.command
        );
      if (!current(round) || target.value !== t) return;
      if (initial.value && !(await sameAuthor(round)))
        return invalidateDraft(round);
      if (!current(round) || target.value !== t) return;
      if (data.activityId !== t.activityId || !data.receiptId)
        throw new Error();
      message(initial.value ? "活动已发布" : "安排已生效", { type: "success" });
      if (initial.value) {
        // 等弹窗和遮罩一起关闭，再让详情接管焦点，避免连点落在后面的详情上。
        closing.value = "published";
        return;
      }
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
    mismatched.value = e instanceof PublishAudienceMismatch;
    // 最终检查失败时，撤掉过期的确认按钮。已发出但未拿到回执的原操作仍需保留。
    if (initial.value && !sent && !unknown.value) review.value = undefined;
    unknown.value =
      unknown.value || (sent && (!response || (response.status ?? 0) >= 500));
    if (response?.data?.code === 20144) {
      unknown.value = false;
      review.value = undefined;
      error.value = initial.value
        ? "活动已有变化，请重新读取预览。"
        : "活动或名单有变化，输入已保留，请重新核对最新差异。";
    } else
      error.value = unknown.value
        ? initial.value
          ? "发布结果未确认。重试会再次提交原操作，若上次未生效，这次可能直接发布。"
          : "变更结果未确认。重试会再次提交原操作，仍可能让变更生效。"
        : e instanceof Error && !response && !("request" in e)
          ? e.message
          : bizErrorMessage(e, "无法完成操作，请检查内容和权限。");
  } finally {
    if (current(round)) {
      busy.value = false;
      writing.value = false;
    }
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
    :show-close="!initial && !busy"
    width="min(560px,94vw)"
    :align-center="initial"
    :title="initial ? '核对发布' : review ? '核对变更' : '调整安排'"
    @focus.self="initial && focusReturn()"
    @click.capture="guardPublishClick"
    @closed="restoreFocus"
    @keydown.capture="handleEscape"
  >
    <div v-if="initial" class="publish-preview" aria-live="polite">
      <PublicationSummary
        v-if="review"
        :preview="review.data"
        :deadline="review.deadline"
        :draft-first-come="!unknown && review.draftFirstCome"
      />
      <p v-else-if="busy" role="status">正在读取发布预览…</p>
    </div>
    <div v-else class="space-y-3">
      <strong>{{ review?.data.title ?? target.title }}</strong>
      <template v-if="review">
        <div v-for="(row, i) in comparison(review.data)" :key="i">
          <strong>{{ row.name }}</strong>
          <p v-for="line in row.lines" :key="line">{{ line }}</p>
        </div>
        <p>
          确认后立即生效，保留已有报名。时间或地点变更提醒预计涉及
          {{ review.data.recipientCount }} 名报名者（含待审和候补）。
        </p>
      </template>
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
      <div v-if="error" class="publish-error">
        <el-alert :title="error" type="error" :closable="false" />
      </div>
      <template v-if="initial">
        <p v-if="review && !unknown" class="publish-notice">
          确认后将立即发布本次活动。
        </p>
        <el-button
          ref="safeAction"
          :aria-disabled="writing"
          @click="backToDraft"
          >{{ mismatched ? "返回并刷新草稿" : "返回草稿" }}</el-button
        >
        <el-button
          v-if="review"
          key="confirm"
          type="primary"
          :disabled="disabled"
          :loading="busy"
          @click="proceed"
          >{{ unknown ? "用原操作重试" : "确认直接发布" }}</el-button
        >
        <el-button
          v-else-if="!busy && !mismatched"
          key="retry"
          :disabled="disabled"
          @click="proceed"
          >重新读取预览</el-button
        >
      </template>
      <template v-else>
        <el-button
          v-if="review && !unknown"
          :disabled="busy"
          @click="
            review = undefined;
            error = '';
          "
          >返回修改</el-button
        >
        <el-button
          type="primary"
          :disabled="disabled"
          :loading="busy"
          @click="proceed"
          >{{
            unknown ? "用原操作重试" : review ? "确认立即生效" : "核对变更"
          }}</el-button
        >
      </template>
    </template>
  </el-dialog>
</template>

<style scoped lang="scss">
.publish-preview {
  max-height: max(140px, calc(100dvh - 260px));
  overflow: auto;
  overscroll-behavior: contain;
}

.publish-error {
  margin-bottom: 16px;
  text-align: start;
}

.publish-notice {
  margin-bottom: 12px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
</style>
