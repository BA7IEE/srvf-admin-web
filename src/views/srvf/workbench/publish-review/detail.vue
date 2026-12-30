<script setup lang="ts">
import { initialTimeIssue } from "../../activities-domain/activities/simple/review-state";
import { friendlyText } from "@/api/srvf-error";
import { useApprovalTodos } from "../utils/todos";
import { message } from "@/utils/message";
import { nextPublishReview } from "./next";
import { verifyMetricDocuments } from "./metrics";
import { verifyRegistrationForms } from "./registration-form";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch
} from "vue";
import { recentSessionEpoch } from "@/utils/auth";
import SubmittedLink from "../../activities-domain/activities/submitted/link.vue";
import {
  activityListPath,
  activityListQuery,
  activityListState,
  listContext
} from "../../activities-domain/activities/utils/list-context";
import { reviewQueue } from "../../activities-domain/activities/utils/review-queue";
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRoute,
  useRouter
} from "vue-router";
import { SrvfDetailShell, SrvfPermEmpty, SrvfStatusTag } from "@/srvf-kit";
import { getAdminMe, getMyPermissions } from "@/api/user";
import { useUserStoreHook } from "@/store/modules/user";
import {
  decidePublishReview,
  getPublishReview,
  getPendingPublishReviews,
  getReferencedReviewPolicies,
  type PublishReview,
  type ReviewAction
} from "@/api/srvf-activity-publish-review";
import FrozenFacts from "./frozen-facts.vue";
import PolicyVersions from "./policy-versions.vue";
import {
  bindReferencedPolicies,
  needsReferencedPolicies,
  policyCoverageFor,
  policyToken,
  type PolicyCoverage
} from "./policy-binding";
import ReviewSummary from "./review-summary.vue";
import {
  approvalEffect,
  frozenTitle,
  frozenOrganizationId,
  objectValue
} from "./snapshot";
import { recruitmentNotice } from "../../activities-domain/activities/simple/state";
import {
  actionPermission,
  canDecide,
  decisionBody,
  decisionFailure,
  decisionJournal,
  decisionReceipt,
  projectReview,
  readPermission,
  reviewRecord,
  reviewToken,
  statusLabels,
  type PendingDecision
} from "./state";

defineOptions({ name: "SrvfPublishReviewDetail" });
const route = useRoute(),
  router = useRouter(),
  userStore = useUserStoreHook();
const { refresh } = useApprovalTodos();
const fromActivities =
  route.query.from === "activities" && route.query.view === "reviews";
const heading = ref<HTMLElement>();
const nextButton = ref<{ $el: HTMLButtonElement }>();
const nextId = ref("");
const checkingNext = ref(false);
const nextFailed = ref(false);
const id = computed(() => String(route.params.reviewId ?? ""));
// Keep fetched snapshot objects intact for the registration-form verification proof.
const review = shallowRef<PublishReview | null>(null),
  userId = ref("");
const permissions = ref<string[]>([]);
const loading = ref(false),
  busy = ref(false),
  invalid = ref(false),
  storageBlocked = ref(false);
const error = ref("");
const pending = ref<PendingDecision | null>(null),
  lastReceipt = ref<PendingDecision | null>(null);
// Keep the confirmed action visible while the dialog's leave animation runs.
const dialogOpen = ref(false),
  dialog = ref<ReviewAction>("approve"),
  note = ref(""),
  confirmed = ref(false);
const openedSections = ref<number[]>([]);
const policyCoverage = shallowRef<PolicyCoverage | null>(null);
const policyError = ref("");
const boundPolicies = computed(() =>
  review.value ? policyCoverageFor(review.value, policyCoverage.value) : null
);
const projection = computed(() =>
  review.value
    ? projectReview(review.value, policyCoverage.value)
    : { sections: [], issues: [] }
);
const canRead = computed(() => permissions.value.includes(readPermission));
const locked = computed(
  () =>
    !!pending.value ||
    storageBlocked.value ||
    invalid.value ||
    busy.value ||
    loading.value
);
const canApprove = computed(
  () =>
    !!review.value &&
    !locked.value &&
    canDecide(
      review.value,
      userId.value,
      permissions.value,
      "approve",
      policyCoverage.value
    )
);
const canReturn = computed(
  () =>
    !!review.value &&
    !locked.value &&
    canDecide(review.value, userId.value, permissions.value, "return")
);
const approveTitle = computed(() =>
  review.value?.requestType === "change" ? "确认通过活动变更" : "确认通过并发布"
);
const title = computed(() =>
  review.value ? frozenTitle(review.value.snapshot) : "活动发布申请"
);
const changes = computed(() =>
  review.value?.requestType === "change"
    ? projection.value.sections.find(section => section.label === "本次变更")
        ?.children
    : undefined
);
const selfReview = computed(
  () => review.value?.submittedByUserId === userId.value
);
const decisionRestriction = computed(() => {
  if (selfReview.value) return "这是本人提交的申请，不能自行通过或退回。";
  if (!permissions.value.includes(actionPermission.approve))
    return permissions.value.includes(actionPermission.return)
      ? "当前账号只能退回，不能通过。"
      : "当前账号只能查看，不能通过或退回。";
  if (projection.value.issues.length)
    return "还没有核对完申请内容，暂时不能通过。";
  if (locked.value) return "当前不能作出新的审核决定。";
  return "";
});
const publishNotice = computed(() => {
  const activity = review.value?.snapshot.activity;
  return recruitmentNotice(objectValue(activity) ? activity : undefined);
});
const outcome = computed(() => {
  const r = review.value;
  if (!r) return "";
  if (r.status === "approved")
    return r.requestType === "initial"
      ? "这份申请已通过，活动已在审核通过时发布。请到活动详情查看当前状态。"
      : "这份变更申请已通过。请到活动详情查看当前状态。";
  if (r.status === "returned")
    return "已退回修改。请组织者查看退回原因，修改后重新提交新申请；本记录不会重新变为待审。";
  if (r.status === "pending") return approvalEffect(r.requestType);
  return "这份申请已结束，不能再作新决定。";
});
let generation = 0,
  disposed = false;
function journal() {
  return decisionJournal(
    sessionStorage,
    location.origin,
    userId.value,
    id.value
  );
}
function ensure(round: number) {
  if (disposed || round !== generation || invalid.value)
    throw Error("页面或账号已改变，请重新打开申请。");
}
function hidePreviousIdentity() {
  invalid.value = true;
  review.value = null;
  pending.value = null;
  lastReceipt.value = null;
  dialogOpen.value = false;
  note.value = "";
  confirmed.value = false;
  permissions.value = [];
  policyCoverage.value = null;
  policyError.value = "";
}
async function identity(round: number, expected?: string) {
  const [me, auth] = await Promise.all([getAdminMe(), getMyPermissions()]);
  ensure(round);
  if (
    me.code !== 0 ||
    auth.code !== 0 ||
    !me.data.userId ||
    !Array.isArray(auth.data.permissions)
  )
    throw Error("无法核实当前身份与有效权限。");
  if (expected && me.data.userId !== expected) {
    hidePreviousIdentity();
    throw Error("账号已变化，请以原账号重新打开，保留原处理记录。");
  }
  if (expected && !auth.data.permissions.includes(readPermission)) {
    hidePreviousIdentity();
    throw Error("查看申请的权限已改变，请返回列表。");
  }
  return { userId: me.data.userId, permissions: auth.data.permissions };
}
async function read(round: number) {
  const result = await getPublishReview(id.value).catch((error: unknown) => {
    const status = (error as { response?: { status?: number } })?.response
      ?.status;
    if (round === generation && (status === 403 || status === 404))
      hidePreviousIdentity();
    throw error;
  });
  ensure(round);
  if (result.code !== 0) throw Error("未取得有效审核内容。");
  const value = reviewRecord(result.data, id.value);
  const [metricSets] = await Promise.all([
    verifyMetricDocuments(value.frozenMetricSets),
    verifyRegistrationForms(value.snapshot)
  ]);
  value.frozenMetricSets = metricSets;
  ensure(round);
  return value;
}
async function readPolicies(value: PublishReview, round: number) {
  if (!needsReferencedPolicies(value)) return null;
  const result = await getReferencedReviewPolicies(value.id);
  ensure(round);
  if (result.code !== 0) throw Error("还没读到完整的规则，暂时无法通过。");
  return bindReferencedPolicies(value, result.data);
}
async function load() {
  if (busy.value) return;
  const round = ++generation;
  loading.value = true;
  error.value = "";
  review.value = null;
  openedSections.value = [];
  nextId.value = "";
  checkingNext.value = false;
  nextFailed.value = false;
  dialogOpen.value = false;
  confirmed.value = false;
  pending.value = null;
  lastReceipt.value = null;
  invalid.value = false;
  storageBlocked.value = false;
  policyCoverage.value = null;
  policyError.value = "";
  try {
    const auth = await identity(round);
    userId.value = auth.userId;
    permissions.value = auth.permissions;
    if (!canRead.value) return;
    const result = await read(round);
    let policies: PolicyCoverage | null = null;
    try {
      policies = await readPolicies(result, round);
    } catch (e: unknown) {
      ensure(round);
      policyError.value = decisionFailure(e).message;
    }
    const latest = await identity(round, userId.value);
    ensure(round);
    permissions.value = latest.permissions;
    try {
      pending.value = journal().read();
      lastReceipt.value = journal().lastReceipt();
    } catch {
      storageBlocked.value = true;
      error.value = "无法读取上次审核记录。请保留此页并联系管理员核对。";
    }
    review.value = result;
    policyCoverage.value = policies;
    openedSections.value = projection.value.sections
      .filter(item => !item.technical)
      .flatMap((section, index) =>
        ["本次变更", "活动安排", "场次与岗位", "地点使用安排"].includes(
          section.label
        )
          ? [index]
          : []
      );
    if (!openedSections.value.length) openedSections.value = [0];
    if (fromActivities) void nextTick(() => heading.value?.focus());
  } catch (e: unknown) {
    if (round === generation) error.value = decisionFailure(e).message;
  } finally {
    if (round === generation) loading.value = false;
  }
}
function open(action: ReviewAction) {
  if (action === "approve" ? !canApprove.value : !canReturn.value) return;
  dialog.value = action;
  dialogOpen.value = true;
  note.value = "";
  confirmed.value = false;
  error.value = "";
}
function cancel() {
  if (!busy.value) {
    dialogOpen.value = false;
    confirmed.value = false;
  }
}
function rememberSuccess(
  original: PendingDecision,
  receipt: ReturnType<typeof decisionReceipt>
) {
  pending.value = { ...original, receipt };
  journal().complete(original, receipt);
  lastReceipt.value = { ...original, receipt };
  pending.value = null;
  void refresh(true);
  checkingNext.value = true;
}
async function transmit(original: PendingDecision, round: number) {
  try {
    const result = await decidePublishReview(
      original.reviewId,
      original.action,
      original.body
    );
    ensure(round);
    await identity(round, userId.value);
    ensure(round);
    if (result.code !== 0)
      throw Error("暂时无法确认审核是否成功，请稍后核对。");
    const receipt = decisionReceipt(result.data, original);
    // This HTTP success is associated with the exact submitted request. GET status alone is not.
    const updated = reviewRecord(result.data, original.reviewId);
    const previous = review.value;
    review.value = {
      ...updated,
      submittedByDisplayName:
        previous?.submittedByUserId === updated.submittedByUserId
          ? previous.submittedByDisplayName
          : undefined,
      organizationDisplayName:
        previous?.organizationId === updated.organizationId
          ? previous.organizationDisplayName
          : undefined
    };
    try {
      rememberSuccess(original, receipt);
    } catch {
      error.value =
        "审核已成功，但浏览器没能保存结果。请再次保存，系统不会重复提交审核。";
    }
    dialogOpen.value = false;
    try {
      review.value = await read(round);
    } catch {
      if (!error.value)
        error.value = "已处理成功，详情暂时无法更新。请稍后刷新，无需再审。";
    }
  } catch (e: unknown) {
    if (round !== generation || disposed) return;
    const failure = decisionFailure(e);
    const status = (e as { response?: { status?: number } })?.response?.status;
    if (status === 403 || status === 404) {
      // 操作被拒不等于已失去读权。先收起原内容，重新核实本人和同一申请，
      // 只有仍有读权时才显示保留的原操作，绝不自动重发。
      dialogOpen.value = false;
      note.value = "";
      confirmed.value = false;
      review.value = null;
      pending.value = null;
      lastReceipt.value = null;
      policyCoverage.value = null;
      try {
        await identity(round, userId.value);
        const latest = await read(round);
        const authorized = await identity(round, userId.value);
        ensure(round);
        permissions.value = authorized.permissions;
        review.value = latest;
        pending.value = original;
      } catch {
        if (round !== generation || disposed) return;
        hidePreviousIdentity();
      }
    }
    error.value = failure.message;
    dialogOpen.value = false;
    if (failure.code === 20143 && pending.value) {
      pending.value = { ...pending.value, keyConflict: true };
      try {
        journal().write(pending.value);
      } catch {
        storageBlocked.value = true;
      }
    }
  }
}
async function submit() {
  if (
    busy.value ||
    !dialogOpen.value ||
    !review.value ||
    !confirmed.value ||
    locked.value
  )
    return;
  const shownPolicyToken = policyToken(policyCoverage.value);
  const action = dialog.value,
    shown = review.value,
    token = reviewToken(shown),
    round = generation;
  try {
    decisionBody(action, "local-validation-key", note.value);
  } catch (e: unknown) {
    error.value = decisionFailure(e).message;
    return;
  }
  busy.value = true;
  error.value = "";
  try {
    const auth = await identity(round, userId.value);
    permissions.value = auth.permissions;
    const latest = await read(round);
    const latestPolicies =
      action === "approve"
        ? await readPolicies(latest, round)
        : policyCoverage.value;
    const currentAuth = await identity(round, userId.value);
    permissions.value = currentAuth.permissions;
    ensure(round);
    if (
      reviewToken(latest) !== token ||
      (action === "approve" && policyToken(latestPolicies) !== shownPolicyToken)
    ) {
      review.value = latest;
      policyCoverage.value = latestPolicies;
      policyError.value = "";
      dialogOpen.value = false;
      confirmed.value = false;
      throw Error("申请内容或状态已变化，请重新核对后决定。本次尚未发送。");
    }
    if (
      !canDecide(
        latest,
        userId.value,
        permissions.value,
        action,
        latestPolicies
      )
    )
      throw Error("当前状态、权限或本人提交限制不允许这项决定。本次尚未发送。");
    // 只检查这次新批准的首次发布，不妨碍退回、变更审核或核对旧操作。
    if (action === "approve" && latest.requestType === "initial") {
      const activity = latest.snapshot.activity;
      if (objectValue(activity) && typeof activity.endAt === "string") {
        const deadline = activity.registrationDeadline;
        const problem = initialTimeIssue(
          activity.endAt,
          typeof deadline === "string" ? deadline : null
        );
        if (problem) {
          confirmed.value = false;
          dialogOpen.value = false;
          error.value =
            problem +
            (canDecide(latest, userId.value, permissions.value, "return")
              ? "，本次未通过。请退回给发起人调整时间。"
              : "，本次未通过。请联系发起人调整时间。");
          return;
        }
      }
    }
    const original: PendingDecision = {
      version: 2,
      reviewId: shown.id,
      activityId: shown.activityId,
      requestType: shown.requestType,
      requestVersion: shown.requestVersion,
      action,
      body: decisionBody(action, `${action}-${crypto.randomUUID()}`, note.value)
    };
    try {
      journal().write(original);
    } catch {
      throw Error(
        "浏览器无法保存这次操作，审核尚未提交。请检查可用空间后再试。"
      );
    }
    pending.value = original;
    await transmit(original, round);
  } catch (e: unknown) {
    if (round === generation) error.value = decisionFailure(e).message;
  } finally {
    if (round === generation) {
      busy.value = false;
      if (checkingNext.value) void findNext();
    }
  }
}
async function recover() {
  if (
    busy.value ||
    !pending.value ||
    pending.value.keyConflict ||
    invalid.value
  )
    return;
  busy.value = true;
  error.value = "";
  const round = generation,
    original = JSON.parse(JSON.stringify(pending.value)) as PendingDecision;
  try {
    await identity(round, userId.value);
    ensure(round);
    if (original.receipt) {
      rememberSuccess(original, original.receipt);
      return;
    }
    // No replacement from latest GET, no opposite decision, no fresh operation key.
    await transmit(original, round);
  } catch (e: unknown) {
    if (round === generation) error.value = decisionFailure(e).message;
  } finally {
    if (round === generation) {
      busy.value = false;
      if (checkingNext.value) void findNext();
    }
  }
}
async function findNext() {
  const round = generation;
  checkingNext.value = true;
  nextFailed.value = false;
  try {
    if (fromActivities) {
      const saved = listContext(route.query);
      const list = await reviewQueue(
        userId.value,
        {
          organizationId:
            typeof saved.organizationId === "string"
              ? saved.organizationId
              : undefined,
          includeDescendants: saved.includeDescendants === "true" || undefined,
          requestType:
            saved.requestType === "initial" || saved.requestType === "change"
              ? saved.requestType
              : undefined
        },
        typeof saved.q === "string" ? saved.q : undefined,
        () => round === generation && !disposed && !invalid.value
      );
      ensure(round);
      if (!list) return back();
      const position = Number(saved.position) || 1;
      const offset =
        ((Number(saved.page) || 1) - 1) * (Number(saved.pageSize) || 10);
      const remaining = list.filter(row => row.id !== id.value);
      nextId.value =
        (remaining[offset + position - 1] ?? remaining[0])?.id ?? "";
    } else {
      nextId.value = await nextPublishReview(
        getPendingPublishReviews,
        id.value,
        userId.value,
        () => ensure(round)
      );
    }
    if (nextId.value) void nextTick(() => nextButton.value?.$el.focus());
    if (!nextId.value && !error.value) {
      message("处理成功，暂无其他可审的发布申请", { type: "success" });
      back();
    }
  } catch {
    if (generation === round) nextFailed.value = true;
  } finally {
    if (generation === round) checkingNext.value = false;
  }
}

function back() {
  if (busy.value) return;
  if (fromActivities) {
    const state = activityListState(route.query);
    if (state.srvfActivityList) state.srvfActivityList.focus = id.value;
    return router.push({
      path: activityListPath,
      query: activityListQuery(route.query),
      state
    });
  }
  return router.push({
    path: "/srvf/workbench/approvals",
    query: { task: "publish" }
  });
}
function beforeUnload(event: BeforeUnloadEvent) {
  if (busy.value) {
    event.preventDefault();
    event.returnValue = "";
  }
}
window.addEventListener("beforeunload", beforeUnload);
onBeforeRouteLeave(() => {
  if (busy.value) return false;
  cancel();
  return true;
});
onBeforeRouteUpdate(() => {
  if (busy.value) return false;
  cancel();
  return true;
});
watch(id, () => load(), { immediate: true });
watch(
  [recentSessionEpoch, () => userStore.username],
  () => {
    generation++;
    hidePreviousIdentity();
    busy.value = false;
    loading.value = false;
    nextId.value = "";
    error.value = "账号已变化，请重新打开申请。";
  },
  { flush: "sync" }
);
onBeforeUnmount(() => {
  disposed = true;
  generation++;
  window.removeEventListener("beforeunload", beforeUnload);
});
</script>

<template>
  <div data-testid="publish-review-detail" class="review-detail">
    <SrvfDetailShell
      :loading="loading"
      :found="!!review"
      :not-found-text="error || '未找到该申请或当前不可读取'"
      :back-text="fromActivities ? '返回待我处理' : '返回发布审核工作台'"
      compact
      wrap
      @back="back"
    >
      <template #title>
        <h1 ref="heading" class="srvf-page-title" tabindex="-1">{{ title }}</h1>
        <SrvfStatusTag
          v-if="review"
          :value="review.status"
          :label-dict="statusLabels"
          :tag-dict="{
            pending: 'warning',
            approved: 'success',
            returned: 'danger'
          }"
        />
      </template>
      <template #actions>
        <el-button
          v-if="
            review &&
            (review.requestType === 'change' || review.status === 'approved')
          "
          plain
          :disabled="busy"
          @click="
            router.push({
              name: 'SrvfActivityCockpit',
              params: { id: review.activityId }
            })
          "
          >查看活动</el-button
        >
        <template v-if="review?.status === 'pending'">
          <el-button
            type="primary"
            :disabled="!canApprove"
            @click="open('approve')"
          >
            {{
              review.requestType === "change" ? "通过活动变更" : "通过并发布"
            }}
          </el-button>
          <el-button :disabled="!canReturn" @click="open('return')"
            >退回修改</el-button
          >
        </template>
      </template>
      <template #overview>
        <template v-if="review">
          <ReviewSummary :review="review" :changes="changes" />
          <small class="text-(--el-text-color-secondary)"
            >这里显示提交审核时的版本。</small
          >
          <p class="review-outcome">{{ outcome }}</p>
          <div v-if="lastReceipt?.receipt && !pending" class="decision-buttons">
            <el-button
              v-if="nextId"
              ref="nextButton"
              type="primary"
              :disabled="busy"
              @click="
                router.replace({
                  name: 'SrvfPublishReviewDetail',
                  params: { reviewId: nextId },
                  query: route.query,
                  state: fromActivities
                    ? activityListState(route.query)
                    : undefined
                })
              "
              >下一条待审</el-button
            >
            <el-button
              v-else-if="checkingNext || nextFailed"
              :loading="checkingNext"
              @click="findNext"
            >
              {{ nextFailed ? "重新查找下一条待审" : "正在查找下一条待审" }}
            </el-button>
            <el-button :disabled="busy" @click="back">回列表</el-button>
          </div>
          <p
            v-if="review.status === 'pending' && decisionRestriction"
            :data-testid="selfReview ? 'self-review' : undefined"
          >
            {{ decisionRestriction }}
            <SubmittedLink v-if="selfReview && !busy" />
          </p>
        </template>
      </template>
    </SrvfDetailShell>
    <el-button v-if="!review && !loading" :disabled="busy" @click="load"
      >重新读取申请</el-button
    >
    <el-alert
      v-if="error"
      :title="error"
      type="error"
      :closable="false"
      show-icon
    />
    <el-alert
      v-if="policyError"
      :title="'未能读取适用规则。' + policyError"
      type="error"
      :closable="false"
      show-icon
    />
    <SrvfPermEmpty
      v-if="!loading && !canRead && !error"
      action="查看活动发布审核"
      :code="readPermission"
    />
    <el-alert
      v-if="lastReceipt?.receipt"
      type="success"
      :closable="false"
      title="已确认审核成功"
      show-icon
    >
      请到活动详情查看当前状态。
      <details>
        <summary>技术详情（仅排查用）</summary>
        审核人 ID：{{ lastReceipt.receipt.reviewedByUserId }}；处理时间：
        {{ lastReceipt.receipt.reviewedAt }}
      </details>
    </el-alert>
    <el-card
      v-if="pending"
      shadow="never"
      class="srvf-panel review-block"
      data-testid="decision-pending"
    >
      <h3 class="srvf-subtitle">
        {{
          pending.receipt
            ? "审核已成功，请保存处理结果"
            : "上次审核结果还需核对"
        }}
      </h3>
      <p>
        上次选择：{{
          pending.action === "return"
            ? "退回修改"
            : pending.requestType === "change"
              ? "通过活动变更"
              : "通过并发布"
        }}；当时的说明：{{ pending.body.reviewNote || "未填写" }}。
      </p>
      <p
        v-if="pending.action === 'approve' && pending.requestType === 'initial'"
      >
        {{ recruitmentNotice() }}
      </p>
      <p v-if="!pending.receipt">
        上次提交可能仍在处理中。请先核对上次的审核结果，确认前不能重新审核。
      </p>
      <p>
        这份记录只保存在当前账号的这个标签页。请先不要关闭页面或清除浏览器数据。
      </p>
      <el-button
        :loading="busy"
        :disabled="busy || pending.keyConflict || invalid"
        @click="recover"
        >{{ pending.receipt ? "保存处理结果" : "核对上次审核结果" }}</el-button
      >
      <p v-if="pending.keyConflict">
        这次提交与上次的记录不一致，已停止重试。请联系管理员核对。
      </p>
    </el-card>
    <template v-if="review">
      <el-card shadow="never" class="srvf-panel review-block">
        <template #header
          ><h2 class="srvf-section-title">申请明细</h2></template
        >
        <p v-if="review.affectedMemberCount !== undefined">
          当前受影响的参与人员
          {{ review.affectedMemberCount }} 人（以本次查看时为准）。
        </p>
        <p v-if="review.reviewNote">处理说明：{{ review.reviewNote }}</p>
        <el-alert
          v-if="projection.issues.length"
          title="部分内容无法核对，暂时不能通过"
          type="warning"
          :closable="false"
          show-icon
        >
          <ul>
            <li v-for="issue in projection.issues" :key="issue">
              {{
                friendlyText(
                  issue.split("：").at(-1),
                  "部分申请内容暂时无法核对，请联系管理员。"
                )
              }}
            </li>
          </ul>
          如有退回权限，请写明需要修改的地方后退回。
        </el-alert>
        <el-collapse v-model="openedSections">
          <el-collapse-item
            v-for="(section, index) in projection.sections.filter(
              s => !s.technical
            )"
            :key="index"
            :title="section.label"
            :name="index"
          >
            <FrozenFacts :facts="section.children ?? [section]" />
          </el-collapse-item>
        </el-collapse>
      </el-card>
      <PolicyVersions v-if="boundPolicies" :coverage="boundPolicies" />
      <el-card shadow="never" class="srvf-panel review-block">
        <details class="review-record">
          <summary>技术详情（仅排查用）</summary>
          <p
            v-for="item in projection.sections.filter(s => s.technical)"
            :key="item.label"
          >
            {{ item.label }}：{{ item.value }}
          </p>
          <dl>
            <dt>申请记录 ID</dt>
            <dd>{{ review.id }}</dd>
            <dt>活动 ID</dt>
            <dd>{{ review.activityId }}</dd>
            <dt>送审时的活动标题</dt>
            <dd>{{ title }}</dd>
            <dt>送审时的承办组织 ID</dt>
            <dd>
              {{ frozenOrganizationId(review.snapshot) || "快照中未提供" }}
            </dd>
            <dt>提交人 ID</dt>
            <dd>{{ review.submittedByUserId }}</dd>
            <dt>提交时间原值</dt>
            <dd>{{ review.submittedAt }}</dd>
            <dt>申请类型 / 状态原码</dt>
            <dd>{{ review.requestType }} / {{ review.status }}</dd>
            <dt>申请版本 / 基线修订</dt>
            <dd>{{ review.requestVersion }} / {{ review.baseRevision }}</dd>
            <template v-if="review.reviewedByUserId">
              <dt>审核人 ID</dt>
              <dd>{{ review.reviewedByUserId }}</dd>
              <dt>处理时间原值</dt>
              <dd>{{ review.reviewedAt }}</dd>
            </template>
          </dl>
        </details>
        <el-button size="small" :disabled="busy || loading" @click="load"
          >刷新申请记录</el-button
        >
      </el-card>
    </template>
    <el-dialog
      :model-value="dialogOpen"
      :title="dialog === 'approve' ? approveTitle : '退回修改'"
      width="600px"
      :close-on-click-modal="false"
      :close-on-press-escape="!busy"
      :show-close="!busy"
      @update:model-value="cancel"
    >
      <p>{{ title }} · 第 {{ review?.requestVersion }} 版</p>
      <p>
        {{
          dialog === "approve"
            ? review?.requestType === "change"
              ? "通过后将按这份申请更新活动，请核对变更前后的安排。"
              : `通过后活动会立即发布。${publishNotice}`
            : "请写清组织者需要修改的内容；组织者修改后需重新提审。"
        }}
      </p>
      <el-input
        v-model="note"
        type="textarea"
        :rows="4"
        maxlength="500"
        show-word-limit
        :disabled="busy || !!pending"
        :placeholder="
          dialog === 'approve' ? '审核说明（可选）' : '退回原因（必填）'
        "
      />
      <el-checkbox v-model="confirmed" :disabled="busy || !!pending">{{
        dialog === "approve"
          ? "我已核对本次审核内容"
          : "我确认按上述原因退回这份申请"
      }}</el-checkbox>
      <p v-if="error" role="alert">{{ error }}</p>
      <template #footer
        ><el-button :disabled="busy" @click="cancel">取消</el-button
        ><el-button
          type="primary"
          :loading="busy"
          :disabled="!confirmed || busy || !!pending"
          @click="submit"
          >{{ dialog === "approve" ? approveTitle : "确认退回修改" }}</el-button
        ></template
      >
    </el-dialog>
  </div>
</template>

<style scoped lang="scss">
.review-detail {
  overflow-wrap: anywhere;
}

.review-block {
  margin-top: 12px;
}

.review-detail p {
  margin: 10px 0;
  line-height: 1.7;
}

.review-outcome {
  font-weight: 600;
}

.review-record {
  margin-bottom: 12px;
}

.review-record summary {
  cursor: pointer;
}

.review-record dl {
  display: grid;
  grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
  gap: 4px 12px;
  margin: 8px 0;
}

.review-record dd {
  margin: 0;
}

.decision-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.review-detail :deep(.el-checkbox) {
  height: auto;
  margin-top: 16px;
  white-space: normal;
}

.review-detail :deep(.el-checkbox__label) {
  white-space: normal;
}
</style>
