<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";
import {
  activityVisibilityLabel,
  gradeLabel
} from "../components/participation-settings";
import { locationError } from "../utils/activity-defaults";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { getAdminMe } from "@/api/user";
import {
  bizErrorMessage as commonErrorMessage,
  friendlyText
} from "@/api/srvf-error";
import {
  getSimpleDraft,
  submitSimpleActivityReview,
  type AdminSimpleDraftResponseDto
} from "@/api/srvf-simple-activity";
import {
  displayTime,
  draftPoint,
  draftRegistration,
  policyLine,
  reviewLabel,
  placeDetail,
  roleLabels,
  visibilityOptions
} from "./state";
import {
  confirmedReviewBody,
  isVersionedReviewBody,
  reviewDraft,
  ReviewDataError,
  reviewFailure,
  reviewIssues,
  reviewRecoveryStore,
  type PendingReview,
  type ReviewReceipt
} from "./review-state";

const narrow = useMediaQuery("(max-width: 1060px)");
const props = defineProps<{
  draft: AdminSimpleDraftResponseDto;
  userId: string;
  memberId: string;
  canSubmit: boolean;
  reviewCaption: string;
  organizationName: string;
  editing: boolean;
  disabled: boolean;
  accountInvalid: boolean;
}>();
const emit = defineEmits<{
  updated: [draft: AdminSimpleDraftResponseDto];
  identityInvalid: [];
  ownerChanged: [];
  state: [state: { busy: boolean; locked: boolean; pending: boolean }];
}>();
function bizErrorMessage(error: unknown, fallback: string) {
  return error instanceof ReviewDataError
    ? error.message
    : commonErrorMessage(error, fallback);
}
const opened = ref(false);
const busy = ref(false);
const invalid = ref(false);
const storageBlocked = ref(false);
const professional = ref(false);
const confirmed = ref(false);
const preview = ref<AdminSimpleDraftResponseDto | null>(null);
const pending = ref<PendingReview | null>(null);
const receipt = ref<ReviewReceipt | null>(null);
// 只有本账号确认过的同一笔回执可以补充当前状态。单独的草稿响应不能证明申请归属。
const currentReview = computed(() => {
  const review = props.draft.review;
  return review &&
    receipt.value?.id === review.id &&
    receipt.value.status === review.status &&
    review.requestType === "initial"
    ? reviewLabel(review)
    : props.reviewCaption;
});
const issues = ref<string[]>([]);
const error = ref("");
const notice = ref("");
let alive = true;
let readGeneration = 0;
const legacy = computed(
  () =>
    !!pending.value &&
    (pending.value.readOnly || !isVersionedReviewBody(pending.value.body))
);
const inactive = computed(() => invalid.value || props.accountInvalid);
const unavailable = computed(
  () =>
    inactive.value || props.disabled || props.editing || storageBlocked.value
);
const canPrepare = computed(
  () =>
    !legacy.value &&
    !pending.value?.pendingConflict &&
    (!!pending.value ||
      (props.canSubmit &&
        props.draft.statusCode === "draft" &&
        props.draft.review?.status !== "pending" &&
        props.draft.editable))
);
const store = () =>
  reviewRecoveryStore(
    sessionStorage,
    location.origin,
    props.userId,
    props.draft.activityId,
    props.memberId
  );

watch(
  [busy, opened, pending, storageBlocked],
  () =>
    emit("state", {
      busy: busy.value,
      locked:
        busy.value || opened.value || !!pending.value || storageBlocked.value,
      pending: !!pending.value
    }),
  { immediate: true, flush: "sync" }
);
watch(
  [
    () => props.draft.draftHash,
    () => props.draft.activityId,
    () => props.editing
  ],
  () => {
    if (!pending.value) confirmed.value = false;
  }
);

function ensureActive() {
  if (!alive || inactive.value)
    throw new Error("登录信息已改变，请以原账号重新打开草稿。");
}
async function verifyIdentity() {
  const { code, data: me } = await getAdminMe();
  ensureActive();
  if (
    code !== 0 ||
    me?.userId !== props.userId ||
    !props.memberId ||
    me.memberId !== props.memberId
  ) {
    invalid.value = true;
    preview.value = null;
    emit("identityInvalid");
    throw new Error("登录信息已改变，请以原账号重新打开草稿。");
  }
}
async function readCurrent() {
  const activityId = props.draft.activityId;
  const round = ++readGeneration;
  await verifyIdentity();
  const result = await getSimpleDraft(activityId).catch((error: unknown) => {
    const response = (
      error as { response?: { status?: number; data?: { code?: number } } }
    )?.response;
    // 读取本身已遭拒绝时，旧页面也不能继续保留此前读到的草稿。
    if (
      alive &&
      round === readGeneration &&
      activityId === props.draft.activityId &&
      (response?.status === 403 || response?.data?.code === 20001)
    ) {
      invalid.value = true;
      preview.value = null;
      emit("ownerChanged");
    }
    throw error;
  });
  ensureActive();
  await verifyIdentity();
  if (round !== readGeneration || activityId !== props.draft.activityId)
    throw new Error("活动上下文已变化，请重新打开草稿。");
  if (result.code !== 0) throw new Error("未能读取有效草稿，请重试。");
  const data = reviewDraft(result.data, activityId);
  if (
    !pending.value &&
    (props.draft.review?.id !== data.review?.id ||
      props.draft.review?.status !== data.review?.status)
  )
    notice.value = "";
  emit("updated", data);
  reconcileProgress(data);
  return data;
}
function clearPending() {
  if (pending.value) {
    store().clear(pending.value);
    storageBlocked.value = false;
  }
  pending.value = null;
}

// 同一活动的待审状态足以停止再送，但不能当作本次操作成功的回执。
function reconcileProgress(data: AdminSimpleDraftResponseDto) {
  const attempt = pending.value;
  if (attempt?.receipt || (!attempt && !opened.value)) return;
  const current = data.review;
  const waiting = current?.status === "pending";
  if (!waiting && !attempt?.pendingConflict) return;
  if (
    !current?.id?.trim() ||
    current.requestType !== "initial" ||
    (!waiting &&
      !["returned", "withdrawn", "cancelled", "approved"].includes(
        current.status
      ))
  )
    throw new ReviewDataError("暂时无法核对最新申请，请刷新审核状态。");
  clearPending();
  opened.value = confirmed.value = professional.value = false;
  preview.value = null;
  issues.value = [];
  error.value = "";
  notice.value = waiting
    ? "此活动已有申请正在审核，无需再次提交。"
    : "此活动的审核进度已更新，请按当前状态办理。";
}

// 只把按原操作号取到的真实回执存入回执记录。
async function syncCurrent() {
  try {
    const current = await readCurrent();
    preview.value = opened.value ? current : null;
    if (pending.value?.receipt) {
      store().archiveReceipt(pending.value);
      clearPending();
      opened.value = false;
    }
    return true;
  } catch (e) {
    if (alive && !inactive.value)
      error.value =
        e instanceof DOMException
          ? "审核状态已更新，但浏览器没能保存最新结果。请保留这个页面，检查可用空间后再刷新。"
          : bizErrorMessage(e, "暂时无法刷新审核状态，请保留页面并重试。");
    return false;
  }
}
async function refreshStatus() {
  if (busy.value || inactive.value || props.disabled || props.editing) return;
  busy.value = true;
  error.value = "";
  confirmed.value = false;
  await syncCurrent();
  if (pending.value?.keyConflict)
    error.value =
      "这次申请与上次提交的内容不一致，已停止重试。请刷新状态并联系管理员核对。";
  busy.value = false;
}
async function prepare() {
  if (busy.value || unavailable.value || !canPrepare.value) return;
  if (pending.value?.receipt || pending.value?.keyConflict)
    return refreshStatus();
  busy.value = true;
  error.value = "";
  notice.value = "";
  confirmed.value = false;
  opened.value = true;
  issues.value = [];
  if (!pending.value) receipt.value = null;
  try {
    const current = await readCurrent();
    if (!opened.value) return;
    preview.value = current;
    issues.value = pending.value ? [] : reviewIssues(current, locationError);
  } catch (e) {
    preview.value = null;
    if (alive && !inactive.value)
      error.value = bizErrorMessage(e, "无法读取已保存草稿，请重试核对。");
  } finally {
    busy.value = false;
  }
}
function closePreview() {
  if (!busy.value) closePendingCheck();
}
function closePendingCheck() {
  opened.value = false;
  confirmed.value = false;
  preview.value = null;
  issues.value = [];
}

async function submitReview() {
  if (
    busy.value ||
    unavailable.value ||
    !confirmed.value ||
    !preview.value ||
    pending.value?.pendingConflict ||
    issues.value.length ||
    legacy.value ||
    pending.value?.receipt ||
    pending.value?.keyConflict
  )
    return;
  busy.value = true;
  error.value = "";
  notice.value = "";
  let sent = false;
  try {
    if (!pending.value) {
      const confirmedDraft = preview.value!;
      const current = await readCurrent();
      if (!opened.value) return;
      if (current.draftHash !== confirmedDraft.draftHash) {
        preview.value = current;
        confirmed.value = false;
        issues.value = reviewIssues(current, locationError);
        notice.value =
          "已保存内容或审核状态发生变化，下面已更新。请重新核对并确认。";
        return;
      }
      issues.value = reviewIssues(current, locationError);
      if (issues.value.length) {
        confirmed.value = false;
        return;
      }
      const attempt: PendingReview = {
        body: confirmedReviewBody(
          confirmedDraft,
          props.draft.activityId,
          crypto.randomUUID()
        )
      };
      // Persist before sending. Storage failure must never create an unrepeatable request.
      store().write(attempt);
      pending.value = attempt;
    } else {
      // 确认按钮停留期间，另一页可能已经提交。先读进度，不能把旧操作改绑到新版本。
      const current = await readCurrent();
      if (!pending.value || current.statusCode !== "draft") return;
    }
    ensureActive();
    if (!isVersionedReviewBody(pending.value.body))
      throw new Error("只能核对上次的审核申请，不能替换版本或再次提交。");
    sent = true;
    const result = await submitSimpleActivityReview(
      props.draft.activityId,
      pending.value.body
    );
    ensureActive();
    await verifyIdentity();
    const data = result.data;
    if (
      result.code !== 0 ||
      data.activityId !== props.draft.activityId ||
      data.requestType !== "initial" ||
      data.submittedByUserId !== props.userId ||
      !data.id ||
      data.directPublish !== false
    )
      throw new Error("收到的结果与本次申请不一致，请核对后再操作。");
    receipt.value = {
      id: data.id,
      status: data.status,
      requestVersion: data.requestVersion,
      submittedAt: data.submittedAt
    };
    professional.value = false;
    pending.value = { ...pending.value, receipt: receipt.value };
    try {
      store().write(pending.value);
    } catch {
      error.value =
        "已提交审核，但浏览器没能保存结果。请保留这个页面并刷新审核状态。";
    }
    confirmed.value = false;
    notice.value =
      data.status === "pending"
        ? "已提交发布审核，请等待审核结果；本次提交不代表活动已发布。"
        : "已确认上次提交的审核申请。请以下方重新读取的活动和审核状态为准。";
    await syncCurrent();
  } catch (e) {
    if (!alive || inactive.value) return;
    confirmed.value = false;
    const kind = reviewFailure(e);
    if (!sent && pending.value) {
      preview.value = null;
      error.value = bizErrorMessage(
        e,
        "暂时无法核对上次提审的进度，本次未重发。请检查网络后重试。"
      );
    } else if (!sent) {
      error.value =
        e instanceof DOMException
          ? "浏览器无法保存这次操作，审核申请尚未提交。请检查可用空间后再试。"
          : bizErrorMessage(
              e,
              "暂时无法核对活动信息，审核申请尚未提交。请检查网络后再试。"
            );
    } else if (kind === "uncertain") {
      error.value =
        "暂时无法确认是否提交成功。请继续核对这次提交，不要重复申请。";
      await syncCurrent();
    } else if (kind === "pending" && pending.value) {
      // 20032 已明确本次没有新建。即使随后断网，恢复时也只能查进度。
      pending.value = { ...pending.value, pendingConflict: true };
      try {
        store().write(pending.value);
      } catch {
        storageBlocked.value = true;
      }
      closePendingCheck();
      await syncCurrent();
    } else if (kind === "key-conflict") {
      if (pending.value) {
        pending.value = { ...pending.value, keyConflict: true };
        try {
          store().write(pending.value);
        } catch {
          storageBlocked.value = true;
        }
      }
      error.value =
        "这次申请与上次提交的内容不一致，已停止重试。请刷新状态并联系管理员核对。";
      await syncCurrent();
    } else {
      // sessionStorage may have been cloned while this page's first POST was in flight.
      // A rejection ends this attempt, not every send of the persisted operation.
      professional.value = kind === "professional";
      const reason =
        kind === "stale"
          ? "草稿内容有变化"
          : kind === "professional"
            ? "还有活动设置需要负责人核对"
            : (e as { response?: { status?: number } })?.response?.status ===
                403
              ? "当前身份不能提交此活动，请核对本人资格和组织权限"
              : bizErrorMessage(e, "此次核对未完成");
      error.value = `${reason}。上次提交的结果仍待确认，之前的提交可能还在处理。已保留原来的申请，请继续核对或联系管理员。`;
      await syncCurrent();
    }
  } finally {
    busy.value = false;
  }
}

function accountChanged(e: StorageEvent) {
  if (e.key === "user-info" || e.key === null) {
    invalid.value = true;
    preview.value = null;
    receipt.value = null;
  }
}
onMounted(() => {
  try {
    pending.value = store().read();
    receipt.value = pending.value?.receipt ?? null;
    if (
      pending.value &&
      (pending.value.pendingConflict ||
        props.draft.review?.status === "pending")
    ) {
      busy.value = true;
      void syncCurrent().finally(() => {
        busy.value = false;
      });
    }
    if (pending.value?.keyConflict)
      error.value =
        "这次申请与上次提交的内容不一致，已停止重试。请刷新状态并联系管理员核对。";
  } catch (e) {
    storageBlocked.value = true;
    error.value = friendlyText(
      e instanceof Error ? e.message : null,
      "无法读取上次提交的审核记录，请刷新核对。"
    );
  }
  window.addEventListener("storage", accountChanged);
});
onBeforeUnmount(() => {
  alive = false;
  readGeneration++;
  window.removeEventListener("storage", accountChanged);
});
</script>

<template>
  <el-card
    v-if="canPrepare || pending || receipt || storageBlocked || notice"
    class="srvf-panel mt-3"
    shadow="never"
    data-testid="simple-review"
  >
    <h2 class="srvf-section-title">
      {{
        draft.review?.status === "pending"
          ? "审核进度"
          : pending || receipt
            ? "核对送审结果"
            : "提交审核"
      }}
    </h2>
    <p v-if="canPrepare && !pending && !receipt" class="my-2">
      核对已保存的活动安排后提交。审核期间不能修改草稿，审核通过后才会发布。
    </p>
    <el-alert
      v-if="editing"
      type="info"
      :closable="false"
      title="请先保存或取消本次编辑，再核对提审。"
    />
    <el-alert
      v-if="inactive"
      type="error"
      :closable="false"
      title="登录信息已改变，请以原账号重新打开草稿。"
    />
    <template v-else>
      <el-alert
        v-if="legacy && !pending?.receipt"
        class="my-3"
        type="warning"
        :closable="false"
        title="上次的申请需要核对，暂时不能再次提交"
        description="上次提交的结果还无法确认。请保留这个页面，联系管理员核对，先不要再次提交。"
      />
      <el-alert
        v-if="
          pending && !pending.receipt && !pending.pendingConflict && !legacy
        "
        class="my-3"
        type="warning"
        :closable="false"
        title="本标签页还有一笔提审需要核对"
        description="请保留此页面。继续核对时，如上次提交未完成，可能会按原版本再次提交。即使这次被拒绝，之前的提交也可能还在处理。核实前不能修改草稿或另行提交，可联系管理员协助。关闭页面或等待超时不会取消申请，清除浏览器数据可能丢失记录。"
      />
      <el-alert
        v-if="pending?.pendingConflict"
        class="my-3"
        type="info"
        :closable="false"
        title="已有申请，暂时无法读取最新进度。请刷新审核状态，不要再次提交。"
      />
      <el-alert
        v-if="professional"
        class="my-3"
        type="warning"
        :closable="false"
        title="请负责人核对完整的活动设置"
        description="这个页面没有显示全部活动设置。即使可以编辑草稿，也请先联系活动负责人核对，刷新页面无法解决。"
      />
      <el-alert
        v-if="notice"
        class="my-3"
        type="info"
        :closable="false"
        :title="notice"
        role="status"
      />
      <el-alert
        v-if="error"
        class="my-3"
        type="error"
        :closable="false"
        :title="error"
        role="alert"
      />
      <p v-if="receipt" class="my-2">
        已确认第 {{ receipt.requestVersion }} 次提交结果（{{
          reviewLabel({
            id: receipt.id,
            status: receipt.status,
            requestType: "initial"
          })
        }}）。当前状态以刷新结果为准。
      </p>
      <p class="my-2">当前审核：{{ currentReview }}</p>
      <el-button
        v-if="
          canPrepare && !opened && !pending?.receipt && !pending?.keyConflict
        "
        type="primary"
        :loading="busy"
        :disabled="unavailable"
        @click="prepare"
        >{{ pending ? "继续核对上次提审" : "核对并提交审核" }}</el-button
      >
      <el-button
        v-if="!opened || pending?.receipt || pending?.keyConflict"
        :loading="busy"
        :disabled="inactive || disabled || editing"
        @click="refreshStatus"
        >刷新审核状态</el-button
      >
      <section v-if="opened" class="mt-4" data-testid="review-confirmation">
        <h3 class="srvf-subtitle mb-3!">提交前核对</h3>
        <el-button
          v-if="!preview"
          :loading="busy"
          :disabled="unavailable"
          @click="prepare"
          >重新读取已保存草稿</el-button
        >
        <template v-if="preview">
          <p v-if="pending" class="mb-3 text-sm">
            下方为当前已保存内容，仅供核对。恢复仍使用上次已确认的版本，不会以这些新内容替换原提交。
          </p>
          <el-descriptions
            class="srvf-facts"
            :column="narrow ? 1 : 2"
            :label-width="narrow ? 116 : 168"
            border
          >
            <el-descriptions-item label="活动">{{
              preview.title
            }}</el-descriptions-item>
            <el-descriptions-item label="承办组织">{{
              organizationName || "请核对活动详情中的承办组织"
            }}</el-descriptions-item>
            <el-descriptions-item label="活动可见范围">{{
              activityVisibilityLabel(preview.instance.visibilityCode) ??
              "无法识别"
            }}</el-descriptions-item>
            <el-descriptions-item label="活动时间（北京时间）"
              >{{ displayTime(preview.startAt) }} 至
              {{ displayTime(preview.endAt) }}</el-descriptions-item
            >
            <el-descriptions-item label="活动名额">
              {{
                preview.instance.capacity === null
                  ? "不限人数"
                  : `${preview.instance.capacity} 人`
              }}</el-descriptions-item
            >
            <el-descriptions-item label="队员等级限制">{{
              gradeLabel(preview.instance.gradeCodes)
            }}</el-descriptions-item>
            <el-descriptions-item label="报名方式">{{
              draftRegistration(preview)
            }}</el-descriptions-item>
            <el-descriptions-item label="性别限制">{{
              preview.instance.genderRequirementCode === "male"
                ? "仅男"
                : preview.instance.genderRequirementCode === "female"
                  ? "仅女"
                  : "不限"
            }}</el-descriptions-item>
            <el-descriptions-item label="报名截止">{{
              displayTime(preview.instance.registrationDeadline)
            }}</el-descriptions-item>
            <el-descriptions-item label="主地点">{{
              preview.location
            }}</el-descriptions-item>
            <el-descriptions-item
              v-if="draftPoint(preview)"
              label="具体集合点"
              >{{ draftPoint(preview) }}</el-descriptions-item
            >
            <el-descriptions-item :span="narrow ? 1 : 2" label="场次安排"
              >{{ preview.session.name }} ·
              {{ preview.session.capacity ?? "不限" }} 人<br />
              {{ displayTime(preview.session.startAt) }} 至
              {{ displayTime(preview.session.endAt) }}
            </el-descriptions-item>
            <el-descriptions-item label="准备时间">{{
              displayTime(preview.session.preparationStartAt)
            }}</el-descriptions-item>
            <el-descriptions-item label="默认岗位"
              >{{ preview.position.name }} ·
              {{ preview.position.capacity ?? "不限" }} 人<br />
              {{
                preview.position.startAt
                  ? displayTime(preview.position.startAt)
                  : "开始时间继承场次"
              }}
              至
              {{
                preview.position.endAt
                  ? displayTime(preview.position.endAt)
                  : "结束时间继承场次"
              }}
            </el-descriptions-item>
            <el-descriptions-item :span="narrow ? 1 : 2" label="各用途地点">
              <div
                v-for="place in preview.places"
                :key="place.roleCode"
                class="mb-2"
              >
                <p>
                  {{ roleLabels[place.roleCode] }}
                  <span v-if="placeDetail(place, preview.location)">
                    · {{ placeDetail(place, preview.location) }}</span
                  >
                  ·
                  {{
                    visibilityOptions.find(
                      v => v.value === place.visibilityCode
                    )?.label
                  }}
                </p>
                <p
                  v-if="
                    place.inline?.instruction &&
                    (place.roleCode !== 'primary' ||
                      place.inline.instruction.trim() !== draftPoint(preview))
                  "
                >
                  {{ place.inline.instruction }}
                </p>
                <details
                  v-if="place.inline?.coordinate || place.inline?.providerCode"
                >
                  <summary class="cursor-pointer">技术详情（仅排查用）</summary>
                  <p v-if="place.inline?.coordinate">
                    坐标：{{ place.inline.coordinate.longitude }}，{{
                      place.inline.coordinate.latitude
                    }}（{{ place.inline.coordinate.coordinateSystemCode }}）
                  </p>
                  <p v-if="place.inline?.providerCode">
                    地图来源：{{ place.inline.providerCode }}
                  </p>
                </details>
                <p>
                  可用于签到：{{ place.inline?.checkInEligible ? "是" : "否"
                  }}<span v-if="place.inline?.radiusMeters !== undefined">
                    · 半径 {{ place.inline.radiusMeters }} 米</span
                  >（不代表已启用定位签到）
                </p>
              </div>
            </el-descriptions-item>
            <el-descriptions-item :span="narrow ? 1 : 2" label="活动说明"
              ><p class="whitespace-pre-wrap">
                {{ preview.instance.description || "未填写" }}
              </p></el-descriptions-item
            >
            <el-descriptions-item :span="narrow ? 1 : 2" label="报名说明"
              ><p class="whitespace-pre-wrap">
                {{ preview.instance.registrationNotes || "未填写" }}
              </p></el-descriptions-item
            >
            <el-descriptions-item
              v-if="preview.policies.length"
              label="已选政策"
            >
              <p
                v-for="policy in preview.policies"
                :key="`${policy.kind}:${policy.layerCode}`"
              >
                {{ policyLine(policy) }}
              </p>
            </el-descriptions-item>
          </el-descriptions>
          <el-alert
            v-for="issue in issues"
            :key="issue"
            class="mt-2"
            type="warning"
            :closable="false"
            :title="issue"
          />
          <p class="my-3 text-sm">
            请按以上已保存的安排核对。修改后需要重新确认。{{
              preview.selectedTemplateVersionId
                ? "未改动的设置沿用所选模板。"
                : "本次活动未使用模板。"
            }}
            提交时还会核对资格和其他设置。
          </p>
        </template>
        <el-checkbox
          v-if="preview"
          v-model="confirmed"
          class="review-confirmation-check"
          :disabled="
            busy ||
            unavailable ||
            legacy ||
            !!issues.length ||
            !!pending?.receipt ||
            !!pending?.keyConflict
          "
        >
          {{
            pending
              ? "我会继续核对上次提交的结果，保留当时确认的版本"
              : "我已核对本页安排，确认用这个版本申请发布。审核通过后才会发布。"
          }}
        </el-checkbox>
        <div class="mt-4 flex flex-wrap gap-2">
          <el-button :disabled="busy" @click="closePreview">{{
            pending ? "暂时关闭，稍后核对" : "取消，返回草稿"
          }}</el-button>
          <el-button
            v-if="!pending?.receipt && !pending?.keyConflict && !legacy"
            type="primary"
            :loading="busy"
            :disabled="unavailable || !confirmed || !preview || !!issues.length"
            @click="submitReview"
            >{{ pending ? "确认核对上次提审" : "确认提交发布审核" }}</el-button
          >
        </div>
      </section>
    </template>
  </el-card>
</template>

<style scoped>
.review-confirmation-check {
  align-items: flex-start;
  height: auto;
}

.review-confirmation-check :deep(.el-checkbox__label) {
  line-height: 1.5;
  white-space: normal;
}
</style>
