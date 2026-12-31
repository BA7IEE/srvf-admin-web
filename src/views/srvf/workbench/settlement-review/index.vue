<script setup lang="ts">
import {
  computed,
  onMounted,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch
} from "vue";
import { useRoute } from "vue-router";
import { message } from "@/utils/message";
import { useApprovalTodos } from "../utils/todos";
import { forEachVisible } from "@/srvf-kit/utils/page-reads";
import type { AxiosError } from "axios";
import { displayTime } from "@/views/srvf/activities-domain/activities/simple/state";
import { bizErrorMessage, businessMessage } from "@/api/srvf-error";
import {
  canEditContribution,
  contributionChanges,
  contributionError,
  type ContributionEdit,
  settlementDecisionMayHaveSucceeded,
  settlementReviewClient as api
} from "@/api/srvf-settlement-review";
import { getAdminMe } from "@/api/user";
import { globalAllowed } from "../../menu-access";
import {
  hasPerms,
  isCurrentSessionEpoch,
  recentSessionEpoch
} from "@/utils/auth";
import type {
  AdminAttendanceSettlementListItemDto,
  AdminParticipationLedgerEntryDto,
  AdminSettlementFirstApproveCommandDto,
  AdminSettlementFrozenResultDto,
  AdminSettlementPostingBatchDto,
  AdminSettlementReviewDetailDto
} from "../../../../../.generated/admin/types";
import {
  durationText,
  settlementFilter,
  settlementReadPermission,
  type SettlementFilter as Filter,
  contributionAdjustment,
  reviewAttendanceLabel,
  reviewEvidenceText,
  finalReviewPermissionHint,
  reviewCommand,
  reviewStage,
  reviewStatus,
  settlementReviewReceipt,
  stagePermission,
  type SettlementDecision,
  type SettlementStage
} from "./state";

type ReviewRow = AdminAttendanceSettlementListItemDto;
const { refresh } = useApprovalTodos();
const activityId = useRoute().query.activityId;
const scope =
  typeof activityId === "string" && activityId ? { activityId } : {};
type PendingReview = {
  versionId: string;
  stage: SettlementStage;
  decision: SettlementDecision;
  command: AdminSettlementFirstApproveCommandDto;
};

const pageSize = 20;
const reviewerId = ref("");
const session = recentSessionEpoch.value;
const canRead = () =>
  isCurrentSessionEpoch(session) && globalAllowed(settlementReadPermission);
const filter = ref<Filter>(scope.activityId ? "all" : "submitted");
const filters: { value: Filter; label: string }[] = [
  { value: "submitted", label: "全部待审" },
  { value: "first", label: "待首审" },
  { value: "final", label: "待终审" },
  { value: "returned", label: "已退回" },
  { value: "approved", label: "终审通过" },
  { value: "all", label: "全部" }
];
const keyword = ref("");
const appliedKeyword = ref("");
const totals = ref<Partial<Record<Filter, number>>>({});
const reasons = ref<Record<string, string>>({});
const scopeQuery = () => ({
  ...scope,
  ...(appliedKeyword.value ? { q: appliedKeyword.value } : {})
});
const rows = shallowRef<ReviewRow[]>([]);
const page = ref(1);
const total = ref(0);
const loading = ref(false);
const listError = ref("");
let listRequest = 0;

const selected = shallowRef<ReviewRow | null>(null);
const drawerOpen = ref(false);
const drawerHeading = ref<HTMLElement>();
const searchInput = ref<{ focus: () => void }>();
let opener: HTMLElement | null = null;
function restoreQueueFocus() {
  const target = opener;
  opener = null;
  void nextTick(() => {
    if (drawerOpen.value) return;
    if (target?.isConnected) target.focus();
    else searchInput.value?.focus();
  });
}
function showDrawerStart() {
  void nextTick(() => {
    drawerHeading.value?.focus({ preventScroll: true });
    drawerHeading.value?.scrollIntoView({ block: "nearest" });
  });
}
const detail = shallowRef<AdminSettlementReviewDetailDto | null>(null);
const detailPage = ref(1);
const detailLoading = ref(false);
const detailError = ref("");
let detailRequest = 0;
const batch = shallowRef<AdminSettlementPostingBatchDto | null>(null);
const batchError = ref("");
const ledger = shallowRef<AdminParticipationLedgerEntryDto[]>([]);
const ledgerPage = ref(1);
const ledgerTotal = ref(0);
const ledgerLoading = ref(false);
const ledgerError = ref("");
const showLedger = ref(false);
let ledgerRequest = 0;

const stage = computed(() =>
  canRead() && selected.value && detail.value
    ? reviewStage(selected.value, detail.value, reviewerId.value, hasPerms)
    : null
);
const reviewedMemberLabels = computed(
  () =>
    new Map(
      detail.value?.results?.items.map(item => [
        item.participationIdentityId,
        item.member.label
      ])
    )
);
const displayStatus = computed(() => {
  const row = selected.value;
  if (!row) return "";
  return reviewStatus({
    ...row,
    statusCode: detail.value?.version.statusCode ?? row.statusCode,
    postingBatchStatusCode:
      batch.value?.statusCode ?? row.postingBatchStatusCode
  });
});
const dialog = ref<SettlementDecision | null>(null);
const note = ref("");
const busy = ref(false);
const decisionError = ref("");
const receipt = shallowRef<Pick<PendingReview, "stage" | "decision"> | null>(
  null
);
const receiptMessage = computed(() =>
  settlementReviewReceipt(receipt.value, batch.value, batchError.value)
);
const pending = shallowRef<PendingReview | null>(null);
// Edits span all result pages of one frozen version. Retries use only the captured request.
const edits = ref(new Map<string, ContributionEdit>());
const invalidEdits = computed(() =>
  Array.from(edits.value.values()).filter(edit => contributionError(edit))
);
function editContribution(row: AdminSettlementFrozenResultDto) {
  if (
    stage.value !== "first" ||
    busy.value ||
    pending.value ||
    detailLoading.value ||
    !canEditContribution(row) ||
    edits.value.has(row.participationIdentityId)
  )
    return;
  edits.value.set(row.participationIdentityId, {
    original: row.submittedContributionPoints,
    label: [row.member?.label || "队员", row.session?.name]
      .filter(Boolean)
      .join(" · "),
    points: row.submittedContributionPoints,
    reason: ""
  });
}
const dialogOpen = computed({
  get: () => dialog.value !== null,
  set: open => {
    if (open || busy.value) return;
    dialog.value = null;
    if (!pending.value) return;
    // 结果不明时只重读列表，不在关闭弹窗时再次执行审核。
    pending.value = null;
    decisionError.value = "";
    note.value = "";
    drawerOpen.value = false;
    edits.value.clear();
    selected.value = null;
    detail.value = null;
    detailRequest++;
    ledgerRequest++;
    rows.value = [];
    if (canRead()) void loadList();
  }
});

const stageName = (value: SettlementStage) =>
  value === "first" ? "首审" : "终审";
const formatDate = (value?: string | null) => displayTime(value, "—");
const timeLabels: Record<string, string> = {
  volunteer_service: "志愿服务",
  training: "培训",
  organization: "组织工作",
  non_creditable: "不计入时长"
};

function refreshCounts(request: number) {
  totals.value = { [filter.value]: total.value };
  void forEachVisible(
    filters.filter(item => item.value !== filter.value),
    () => request === listRequest,
    async item => {
      try {
        const result = await api.AdminAttendanceSettlementsControllerList({
          ...scopeQuery(),
          ...settlementFilter(item.value),
          page: 1,
          pageSize: 1
        });
        if (
          request === listRequest &&
          result.code === 0 &&
          Number.isSafeInteger(result.data?.total) &&
          result.data.total >= 0
        )
          totals.value[item.value] = result.data.total;
      } catch {
        // 独立统计读取失败时留空，不影响已加载的列表。
      }
    }
  );
}

function readReasons(request: number) {
  void forEachVisible(
    rows.value.filter(row => row.statusCode === "returned"),
    () => request === listRequest,
    async row => {
      const id = row.settlementVersionId;
      try {
        const result =
          await api.AdminAttendanceSettlementsControllerReviewDetail(id, {
            page: 1,
            pageSize: 1
          });
        if (result.code !== 0 || result.data?.version.id !== id) throw Error();
        if (request === listRequest)
          reasons.value[id] =
            result.data.version.returnReason?.trim() || "未填写";
      } catch {
        if (request === listRequest) reasons.value[id] = "未能读取，请查看详情";
      }
    }
  );
}

async function loadList(nextPage = page.value) {
  if (!canRead()) return;
  const request = ++listRequest;
  loading.value = true;
  listError.value = "";
  page.value = nextPage;
  try {
    const result = await api.AdminAttendanceSettlementsControllerList({
      page: nextPage,
      pageSize,
      ...scopeQuery(),
      ...settlementFilter(filter.value)
    });
    if (request !== listRequest || !canRead()) return;
    if (
      result.code !== 0 ||
      !Array.isArray(result.data?.items) ||
      !Number.isSafeInteger(result.data.total) ||
      result.data.total < 0
    ) {
      listError.value = businessMessage(
        result.code,
        result.message,
        "结算列表加载失败"
      );
      return;
    }
    rows.value = result.data.items;
    total.value = result.data.total;
    if (
      !rows.value.length &&
      nextPage > 1 &&
      total.value <= (nextPage - 1) * pageSize
    ) {
      void loadList(Math.max(1, Math.ceil(total.value / pageSize)));
      return;
    }
    reasons.value = {};
    refreshCounts(request);
    readReasons(request);
  } catch (error) {
    if (request === listRequest)
      listError.value = bizErrorMessage(error, "结算列表加载失败");
  } finally {
    if (request === listRequest) {
      loading.value = false;
      if (listError.value) {
        rows.value = [];
        total.value = 0;
        totals.value = {};
        reasons.value = {};
      }
    }
  }
}

async function loadDetail(row: ReviewRow, nextPage = detailPage.value) {
  if (!canRead() || (busy.value && dialog.value)) return;
  const request = ++detailRequest;
  detailPage.value = nextPage;
  detailLoading.value = true;
  detailError.value = "";
  if (batch.value?.settlementVersionId !== row.settlementVersionId)
    batch.value = null;
  batchError.value = "";
  try {
    const result = await api.AdminAttendanceSettlementsControllerReviewDetail(
      row.settlementVersionId,
      { page: nextPage, pageSize }
    );
    if (request !== detailRequest || !canRead()) return;
    if (
      result.code !== 0 ||
      result.data?.version.id !== row.settlementVersionId
    ) {
      detailError.value = businessMessage(
        result.code,
        result.message,
        "结算详情加载失败"
      );
      return;
    }
    const fresh = result.data;
    if (
      (detail.value &&
        JSON.stringify(detail.value.version) !==
          JSON.stringify(fresh.version)) ||
      (seen.has(nextPage) && seen.get(nextPage) !== JSON.stringify(fresh))
    ) {
      invalidateReview();
      return;
    }
    detail.value = fresh;
    seen.set(nextPage, JSON.stringify(fresh));
    if (result.data.version.statusCode === "approved")
      await loadPostingBatch(row, request);
  } catch (error) {
    if (request === detailRequest)
      detailError.value = bizErrorMessage(error, "结算详情加载失败");
  } finally {
    if (request === detailRequest) {
      detailLoading.value = false;
      if (detailError.value) detail.value = null;
    }
  }
}

async function loadPostingBatch(row: ReviewRow, request: number) {
  const stillSelected = () =>
    request === detailRequest &&
    drawerOpen.value &&
    selected.value?.settlementVersionId === row.settlementVersionId;

  try {
    const posting = await api.AdminAttendanceSettlementsControllerPostingBatch(
      row.settlementVersionId
    );
    if (!stillSelected()) return;
    if (
      posting.code === 0 &&
      posting.data?.settlementVersionId === row.settlementVersionId
    )
      batch.value = posting.data;
    else batchError.value = "暂时无法确认入账进度，请刷新后再看。";
  } catch (error) {
    if (stillSelected())
      batchError.value = bizErrorMessage(error, "入账进度读取失败");
  }
}

watch(
  [drawerOpen, selected, batch, batchError, detailLoading, busy],
  ([open, row, latest, error, loading, deciding], _, onCleanup) => {
    if (
      !open ||
      !row ||
      error ||
      loading ||
      deciding ||
      latest?.settlementVersionId !== row.settlementVersionId ||
      (latest.statusCode !== "preparing" && latest.statusCode !== "ready")
    )
      return;

    const request = detailRequest;
    const timer = window.setTimeout(
      () => void loadPostingBatch(row, request),
      1200
    );
    onCleanup(() => window.clearTimeout(timer));
  }
);

function openDetail(row: ReviewRow, event?: MouseEvent) {
  if (busy.value || dialog.value || !canRead()) return;
  if (event && event.currentTarget instanceof HTMLElement)
    opener = event.currentTarget;
  seen.clear();
  ledgerRequest++;
  edits.value.clear();
  selected.value = row;
  drawerOpen.value = true;
  showDrawerStart();
  detail.value = null;
  showLedger.value = false;
  receipt.value = null;
  decisionError.value = "";
  void loadDetail(row, 1);
}

async function loadLedger(nextPage = 1) {
  const row = selected.value;
  const activeBatch = batch.value;
  if (!row || !activeBatch?.effective) return;
  const request = ++ledgerRequest;
  showLedger.value = true;
  ledgerPage.value = nextPage;
  ledgerLoading.value = true;
  ledgerTotal.value = 0;
  ledgerError.value = "";
  ledger.value = [];
  try {
    const result =
      await api.AdminActivityParticipationControllerParticipationLedger(
        row.activityId,
        { page: nextPage, pageSize }
      );
    if (request !== ledgerRequest || selected.value !== row) return;
    if (result.code === 0 && result.data) {
      ledger.value = result.data.items;
      ledgerTotal.value = result.data.total;
    } else
      ledgerError.value = businessMessage(
        result.code,
        result.message,
        "暂时无法加载已生效的时长明细"
      );
  } catch (error) {
    if (request === ledgerRequest && selected.value === row)
      ledgerError.value = bizErrorMessage(
        error,
        "暂时无法加载已生效的时长明细"
      );
  } finally {
    if (request === ledgerRequest) ledgerLoading.value = false;
  }
}

function retryWarning(decision: SettlementDecision) {
  const action = decision === "return" ? "退回" : "通过";
  return `还没确认审核结果。可以先关闭并刷新列表。如果上次没提交成功，重试会实际${action}这份结算。`;
}

// 版本摘要覆盖整版。另核对已查看的页，避免跨页调整沿用旧行。
const seen = new Map<number, string>();
let confirmation = "";
function snapshot() {
  return JSON.stringify([
    selected.value,
    reviewerId.value,
    detail.value,
    detailPage.value,
    Array.from(edits.value)
  ]);
}
function invalidateReview() {
  detailRequest++;
  detailLoading.value = false;
  dialog.value = null;
  detail.value = null;
  edits.value.clear();
  seen.clear();
  decisionError.value =
    "版本、审核阶段或权限有变化，或暂时无法核实。请返回队列，重新核对后再确认。";
  showDrawerStart();
}

async function stillReviewable(row: ReviewRow, request: PendingReview) {
  const stamp = detailRequest;
  const active = () =>
    stamp === detailRequest &&
    drawerOpen.value &&
    selected.value === row &&
    dialog.value === request.decision &&
    canRead() &&
    detail.value &&
    reviewStage(row, detail.value, reviewerId.value, hasPerms) ===
      request.stage;
  if (!active()) return false;
  const list = await api.AdminAttendanceSettlementsControllerList({
    activityId: row.activityId,
    statusCode: "submitted",
    page: 1,
    pageSize
  });
  if (!active() || list.code !== 0) return false;
  const candidates: ReviewRow[] = list.data?.items ?? [];
  const current = candidates.find(
    item => item.settlementVersionId === row.settlementVersionId
  );
  if (
    !current ||
    current.activityId !== row.activityId ||
    current.version !== row.version ||
    current.submittedBy?.id !== row.submittedBy?.id ||
    current.reviewStage !== request.stage
  )
    return false;
  const pages = new Map(seen);
  pages.set(detailPage.value, JSON.stringify(detail.value));
  for (const [page, expected] of pages) {
    const fresh = await api.AdminAttendanceSettlementsControllerReviewDetail(
      request.versionId,
      { page, pageSize }
    );
    if (
      !active() ||
      fresh.code !== 0 ||
      !fresh.data ||
      fresh.data.version.version !== row.version ||
      reviewStage(current, fresh.data, reviewerId.value, hasPerms) !==
        request.stage ||
      JSON.stringify(fresh.data) !== expected
    )
      return false;
  }
  return true;
}

function startDecision(decision: SettlementDecision) {
  if (
    dialog.value ||
    busy.value ||
    !stage.value ||
    (decision === "approve" &&
      stage.value === "first" &&
      invalidEdits.value.length) ||
    detailLoading.value ||
    !detail.value
  )
    return;
  note.value = "";
  decisionError.value = "";
  confirmation = snapshot();
  dialog.value = decision;
}

async function decide() {
  const value = selected.value;
  if (!value || !drawerOpen.value || !dialog.value || busy.value) return;
  const retry = pending.value !== null;
  let request = pending.value;
  if (
    !retry &&
    (confirmation !== snapshot() || !stage.value || detailLoading.value)
  ) {
    invalidateReview();
    return;
  }
  if (
    request &&
    (request.versionId !== value.settlementVersionId ||
      request.stage !== stage.value ||
      request.decision !== dialog.value ||
      !canRead())
  ) {
    decisionError.value = "上次审核结果仍未确认。请关闭并刷新列表，重新核对。";
    return;
  }
  if (!request) {
    const decision = dialog.value;
    const stageValue = stage.value;
    const frozen = detail.value;
    const trimmedNote = note.value.trim();
    if (
      !decision ||
      !stageValue ||
      !frozen ||
      (decision === "return" && !trimmedNote)
    )
      return;
    const revise =
      stageValue === "first" && decision === "approve" && edits.value.size > 0;
    if (revise && invalidEdits.value.length) return;
    request = {
      versionId: value.settlementVersionId,
      decision,
      stage: stageValue,
      command: {
        ...reviewCommand(frozen, crypto.randomUUID(), trimmedNote),
        ...(revise
          ? { contributionChanges: contributionChanges(edits.value) }
          : {})
      }
    };
  }
  busy.value = true;
  decisionError.value = "";
  try {
    const verified = await stillReviewable(value, request).catch(() => false);
    if (
      !verified ||
      !drawerOpen.value ||
      selected.value !== value ||
      !canRead() ||
      !detail.value ||
      reviewStage(value, detail.value, reviewerId.value, hasPerms) !==
        request.stage ||
      (!retry && confirmation !== snapshot())
    ) {
      if (retry)
        decisionError.value =
          "上次审核结果仍未确认。请关闭并刷新列表，重新核对。";
      else invalidateReview();
      return;
    }
    pending.value = request;
    const { versionId, decision, stage, command } = request;
    const result =
      decision === "approve"
        ? await (
            stage === "first"
              ? api.AdminAttendanceSettlementsControllerFirstApprove
              : api.AdminAttendanceSettlementsControllerFinalApprove
          )(versionId, command)
        : await (
            stage === "first"
              ? api.AdminAttendanceSettlementsControllerFirstReturn
              : api.AdminAttendanceSettlementsControllerFinalReturn
          )(versionId, {
            ...command,
            note: command.note ?? ""
          });
    if (selected.value !== value || !drawerOpen.value || !canRead()) {
      decisionError.value =
        "当前页面已变化，上次审核结果仍未确认。请关闭并刷新列表。";
      return;
    }
    if (result.code !== 0) {
      if (retry) {
        decisionError.value =
          "重试未通过，上次审核结果仍未确认。请关闭并刷新列表。";
        return;
      }
      pending.value = null;
      if (result.code === 20116 || result.code === 20071) {
        invalidateReview();
        return;
      }
      const hint = finalReviewPermissionHint(request, result.code);
      decisionError.value =
        hint ??
        businessMessage(
          result.code,
          result.message,
          "审核未完成，请刷新后核对。"
        );
      dialog.value = null;
      void loadDetail(value);
      void loadList();
      return;
    }
    if (
      !result.data ||
      result.data.activityId !== value.activityId ||
      (command.contributionChanges?.length
        ? !result.data.settlementVersionId ||
          result.data.settlementVersionId === versionId ||
          result.data.settlementVersion !== value.version + 1 ||
          (!result.data.replayed &&
            (result.data.versionStatusAfter !== "submitted" ||
              result.data.runStatusAfter !== "pending_final_review"))
        : result.data.settlementVersionId !== versionId ||
          result.data.settlementVersion !== value.version) ||
      result.data.stageCode !== stage ||
      result.data.actionCode !== decision
    ) {
      decisionError.value = retryWarning(decision);
      return;
    }
    pending.value = null;
    dialog.value = null;
    edits.value.clear();
    receipt.value = { stage, decision };
    showDrawerStart();
    const updated: ReviewRow = {
      ...value,
      settlementVersionId: result.data.settlementVersionId,
      version: result.data.settlementVersion,
      statusCode: result.data.versionStatusAfter,
      reviewStage:
        decision === "approve" &&
        stage === "first" &&
        result.data.versionStatusAfter === "submitted"
          ? "final"
          : null,
      postingBatchStatusCode: result.data.ledgerPostingBatchStatus
    };
    seen.clear();
    detail.value = null;
    selected.value = updated;
    void loadDetail(updated, 1);
    void loadList();
    void refresh(true);
  } catch (error) {
    if (selected.value !== value || !drawerOpen.value || !canRead()) {
      decisionError.value =
        "当前页面已变化，上次审核结果仍未确认。请关闭并刷新列表。";
      return;
    }
    if (retry || settlementDecisionMayHaveSucceeded(error)) {
      decisionError.value = retryWarning(request.decision);
    } else {
      pending.value = null;
      dialog.value = null;
      const code = (error as AxiosError<{ code?: number }>)?.response?.data
        ?.code;
      if (code === 20116 || code === 20071) {
        invalidateReview();
        return;
      }
      decisionError.value =
        finalReviewPermissionHint(request, code) ??
        bizErrorMessage(error, "审核未完成");
      void loadDetail(value);
      void loadList();
    }
  } finally {
    busy.value = false;
  }
}

const findingNext = ref(false);
async function nextReview() {
  const previous = selected.value;
  const reviewed = receipt.value;
  if (!previous || !reviewed || findingNext.value) return;
  findingNext.value = true;
  const stillHere = () => selected.value === previous && drawerOpen.value;
  try {
    const stages: SettlementStage[] = [reviewed.stage];
    const other = reviewed.stage === "first" ? "final" : "first";
    if (filter.value !== reviewed.stage && hasPerms(stagePermission[other]))
      stages.push(other);
    for (const reviewStageCode of stages) {
      for (let p = 1; stillHere(); p++) {
        const { code, data } =
          await api.AdminAttendanceSettlementsControllerList({
            ...scopeQuery(),
            reviewStage: reviewStageCode,
            page: p,
            pageSize
          });
        if (!stillHere()) return;
        if (code !== 0 || !Array.isArray(data?.items)) throw Error();
        for (const row of data.items) {
          if (
            row.settlementVersionId === previous.settlementVersionId ||
            row.submittedBy?.id === reviewerId.value ||
            row.reviewStage !== reviewStageCode ||
            row.statusCode !== "submitted" ||
            !row.submittedBy
          )
            continue;
          // 终审需核对本人是否为首审人，该信息只有详情提供。
          if (reviewStageCode === "final") {
            const check =
              await api.AdminAttendanceSettlementsControllerReviewDetail(
                row.settlementVersionId,
                { page: 1, pageSize: 1 }
              );
            if (!stillHere()) return;
            if (check.code !== 0 || !check.data) throw Error();
            if (!reviewStage(row, check.data, reviewerId.value, hasPerms))
              continue;
          }
          openDetail(row);
          return;
        }
        if (!data.items.length || p * pageSize >= data.total) break;
      }
    }
    if (stillHere()) {
      drawerOpen.value = false;
      message("当前筛选下没有下一条可审的结算", { type: "info" });
      void loadList();
    }
  } catch {
    if (stillHere()) message("下一条待审读取失败，请重试", { type: "error" });
  } finally {
    findingNext.value = false;
  }
}

onBeforeUnmount(() => {
  listRequest++;
  detailRequest++;
  ledgerRequest++;
  drawerOpen.value = false;
});
onMounted(() => {
  void loadList();
  void getAdminMe()
    .then(result => {
      if (result.code === 0) reviewerId.value = result.data.userId;
    })
    .catch(() => {
      reviewerId.value = "";
    });
});
</script>

<template>
  <section aria-label="结算审核">
    <el-card shadow="never">
      <div v-if="scope.activityId" class="mb-3 flex items-center gap-3">
        <span>仅查看所选活动的结算记录</span>
        <RouterLink
          class="srvf-list-link"
          :to="{
            path: '/srvf/workbench/approvals',
            query: { task: 'settlements' }
          }"
        >
          查看全部活动
        </RouterLink>
      </div>
      <el-form
        inline
        @submit.prevent="
          appliedKeyword = keyword.trim();
          loadList(1);
        "
      >
        <el-form-item label="审核状态">
          <el-select v-model="filter" class="w-48!" @change="loadList(1)">
            <el-option
              v-for="item in filters"
              :key="item.value"
              :label="item.label + '（' + (totals[item.value] ?? '—') + '）'"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="搜索">
          <el-input
            ref="searchInput"
            v-model="keyword"
            clearable
            maxlength="200"
            placeholder="活动名称或提交人"
            @clear="
              appliedKeyword = '';
              loadList(1);
            "
          />
        </el-form-item>
        <el-button native-type="submit">查询</el-button>
      </el-form>
      <el-alert
        v-if="listError"
        :title="listError"
        type="error"
        :closable="false"
        show-icon
      />
      <el-table
        v-loading="loading"
        :data="rows"
        row-key="settlementVersionId"
        empty-text="暂无符合条件的结算记录"
      >
        <el-table-column label="活动" prop="activityTitle" min-width="180" />
        <el-table-column label="结算版本" width="120">
          <template #default="{ row }">第 {{ row.version }} 版</template>
        </el-table-column>
        <el-table-column label="状态" min-width="155">
          <template #default="{ row }">{{ reviewStatus(row) }}</template>
        </el-table-column>
        <el-table-column
          v-if="rows.some(row => row.statusCode === 'returned')"
          label="退回原因"
          min-width="180"
        >
          <template #default="{ row }">{{
            row.statusCode === "returned"
              ? (reasons[row.settlementVersionId] ?? "读取中…")
              : "—"
          }}</template>
        </el-table-column>
        <el-table-column label="提交人" min-width="125">
          <template #default="{ row }">{{
            row.submittedBy?.nickname || row.submittedBy?.username || "—"
          }}</template>
        </el-table-column>
        <el-table-column label="提交时间" min-width="150">
          <template #default="{ row }">{{
            formatDate(row.submittedAt)
          }}</template>
        </el-table-column>
        <el-table-column label="操作" width="100">
          <template #default="{ row }">
            <el-button
              type="primary"
              link
              :aria-label="
                row.activityTitle + ' 第' + row.version + '版 查看详情'
              "
              @click="openDetail(row, $event)"
              >查看详情</el-button
            >
          </template>
        </el-table-column>
      </el-table>
      <el-pagination
        v-if="total > pageSize"
        class="mt-3"
        layout="total, prev, pager, next"
        :current-page="page"
        :page-size="pageSize"
        :total="total"
        @current-change="loadList"
      />
    </el-card>

    <el-drawer
      v-model="drawerOpen"
      title="结算审核详情"
      size="min(1120px, 100%)"
      @opened="showDrawerStart"
      @closed="restoreQueueFocus"
    >
      <div v-if="selected" v-loading="detailLoading">
        <h2 ref="drawerHeading" tabindex="-1" class="srvf-section-title mb-2!">
          {{ selected.activityTitle }}
        </h2>
        <p class="mb-3">
          第 {{ selected.version }} 版 · {{ displayStatus }}
          <el-button
            link
            type="primary"
            :disabled="busy"
            @click="
              drawerOpen = false;
              loadList();
            "
            >返回原筛选</el-button
          >
        </p>
        <RouterLink
          class="mr-3 srvf-list-link"
          :to="{
            name: 'SrvfActivityCockpit',
            params: { id: selected.activityId }
          }"
          target="_blank"
          rel="noopener"
          >查看活动</RouterLink
        >
        <el-button
          :disabled="detailLoading || busy"
          @click="loadDetail(selected)"
          >刷新详情</el-button
        >
        <el-alert
          v-if="detailError"
          class="mt-3"
          :title="detailError"
          type="error"
          :closable="false"
          show-icon
        />
        <el-alert
          v-if="receiptMessage"
          class="mt-3"
          :title="receiptMessage"
          type="success"
          :closable="false"
          show-icon
        >
          <el-button type="primary" :loading="findingNext" @click="nextReview"
            >下一条待审</el-button
          >
          <el-button @click="drawerOpen = false">回列表</el-button>
        </el-alert>
        <el-alert
          v-if="decisionError && !dialogOpen"
          role="alert"
          class="mt-3"
          :title="decisionError"
          type="error"
          :closable="false"
          show-icon
        />
        <template v-if="detail">
          <el-descriptions class="mt-4" :column="2" border>
            <el-descriptions-item label="参与人数">{{
              detail.version.personCount
            }}</el-descriptions-item>
            <el-descriptions-item label="场次参与人次">{{
              detail.version.sessionParticipationCount
            }}</el-descriptions-item>
            <el-descriptions-item label="锁定考勤时间">{{
              formatDate(
                detail.sealRevisions.find(
                  seal => seal.id === detail?.version.evidenceSealId
                )?.sealedAt
              )
            }}</el-descriptions-item>
            <el-descriptions-item
              v-if="detail.version.priorVersionId"
              label="与上一版对比"
            >
              新增 {{ detail.diff.addedItemCount }} · 移除
              {{ detail.diff.removedItemCount }} · 变更
              {{ detail.diff.changedItemCount }}
            </el-descriptions-item>
            <el-descriptions-item
              v-if="detail.version.returnReason"
              label="退回原因"
              :span="2"
              >{{ detail.version.returnReason }}</el-descriptions-item
            >
          </el-descriptions>
          <el-alert
            v-if="detail.gaps.some(gap => gap.count > 0)"
            class="mt-3"
            title="还有需要核对的考勤记录"
            type="warning"
            :closable="false"
            show-icon
          />
          <p
            v-if="
              detail.version.returnFromStage === 'first' ||
              detail.version.returnFromStage === 'final'
            "
            class="mt-3"
          >
            {{
              detail.version.returnFromStage === "first" ? "一审" : "终审"
            }}退回。负责人修改后重新送审，新版从一审开始。
          </p>
          <p v-else-if="stage" class="mt-3">
            {{
              stage === "first"
                ? "请先核对人员和时长，再确认贡献值。"
                : "一审已通过，请对照原提交和一审核定结果。"
            }}
            本页不能直接修改到离时间。需负责人补正时，请在退回原因中写明人员和时间。
          </p>
          <h3 class="srvf-subtitle mt-5! mb-2!">送审时的逐场次结果</h3>
          <el-table
            v-if="detail.results"
            :data="detail.results.items"
            row-key="id"
            empty-text="这版没有逐场次结果"
          >
            <el-table-column label="队员" min-width="130" fixed="left">
              <template #default="{ row }">
                <div>{{ row.member?.label || "队员信息待核对" }}</div>
                <div class="text-xs">记录版本 {{ row.revision }}</div>
                <div class="mt-1 text-xs">
                  {{ reviewAttendanceLabel(row.resultCode) }}
                </div>
              </template>
            </el-table-column>
            <el-table-column label="场次" prop="session.name" min-width="118" />
            <el-table-column label="认定时长" min-width="158">
              <template #default="{ row }">
                <span v-if="row.timeResultState === 'legacy'"
                  >{{ row.recognizedServiceHours }} 小时</span
                >
                <div v-else-if="row.timeResultState === 'ready'">
                  <div
                    v-for="bucket in row.timeBuckets"
                    :key="bucket.categoryCode"
                  >
                    {{ timeLabels[bucket.categoryCode] || "其他时长" }}
                    {{ durationText(bucket.recognizedSeconds) }}
                  </div>
                </div>
                <span v-else>来源尚未准备</span>
              </template>
            </el-table-column>
            <el-table-column label="认定贡献" min-width="224">
              <template #default="{ row }">
                <div
                  v-if="row.firstReviewContributionPoints != null"
                  class="rounded bg-amber-50 p-2 text-amber-950"
                >
                  <strong
                    >原提交 {{ row.submittedContributionPoints }} → 一审
                    {{ row.firstReviewContributionPoints }} 分</strong
                  >
                  <div class="mt-1 whitespace-pre-wrap wrap-break-word">
                    一审修改理由 · {{ row.firstReviewAdjustmentReason }}
                  </div>
                </div>
                <div
                  v-else-if="
                    row.contributionResultState === 'legacy' ||
                    (row.contributionResultState === 'ready' &&
                      row.nativeRecognizedContributionPoints !== null)
                  "
                >
                  {{
                    row.contributionResultState === "legacy"
                      ? row.recognizedContributionPoints
                      : row.nativeRecognizedContributionPoints
                  }}
                  分
                  <div
                    v-if="contributionAdjustment(row) !== null"
                    class="text-xs"
                  >
                    人工调整 · 系统建议
                    {{ contributionAdjustment(row) }} 分
                  </div>
                </div>
                <span v-else>来源尚未准备</span>
                <template v-if="stage === 'first' && canEditContribution(row)">
                  <el-button
                    v-if="!edits.has(row.participationIdentityId)"
                    link
                    type="primary"
                    :disabled="detailLoading || busy || !!pending"
                    @click="editContribution(row)"
                    >调整贡献值</el-button
                  >
                  <div v-else class="mt-2">
                    <el-input
                      v-model="edits.get(row.participationIdentityId)!.points"
                      aria-label="调整后贡献值"
                      inputmode="decimal"
                      :disabled="busy || !!pending"
                      ><template #append>分</template></el-input
                    >
                    <el-input
                      v-model="edits.get(row.participationIdentityId)!.reason"
                      class="mt-2"
                      aria-label="一审修改理由"
                      type="textarea"
                      :rows="2"
                      maxlength="500"
                      placeholder="填写修改理由（必填）"
                      :disabled="busy || !!pending"
                    />
                    <div
                      v-if="
                        contributionError(
                          edits.get(row.participationIdentityId)!
                        )
                      "
                      class="mt-1 text-xs text-red-600"
                    >
                      {{
                        contributionError(
                          edits.get(row.participationIdentityId)!
                        )
                      }}
                    </div>
                    <el-button
                      link
                      :disabled="busy || !!pending"
                      @click="edits.delete(row.participationIdentityId)"
                      >取消调整</el-button
                    >
                  </div>
                </template>
              </template>
            </el-table-column>
            <el-table-column label="时长来源" min-width="156">
              <template #default="{ row }">
                {{ reviewEvidenceText(row).sources }}
                <div
                  v-for="(note, i) in row.attendanceReasons"
                  :key="i"
                  class="mt-1 whitespace-pre-wrap wrap-break-word text-xs"
                >
                  {{ note }}
                </div>
              </template>
            </el-table-column>
            <el-table-column label="认定依据" min-width="166">
              <template #default="{ row }">
                <div class="whitespace-pre-wrap wrap-break-word">
                  {{ reviewEvidenceText(row).reason }}
                </div>
              </template>
            </el-table-column>
            <el-table-column label="现场补录及原因" min-width="166">
              <template #default="{ row }">
                <div class="whitespace-pre-wrap wrap-break-word">
                  {{ reviewEvidenceText(row).onsite }}
                </div>
              </template>
            </el-table-column>
          </el-table>
          <el-pagination
            v-if="detail.results && detail.results.total > pageSize"
            class="mt-3"
            layout="total, prev, pager, next"
            :current-page="detailPage"
            :page-size="pageSize"
            :total="detail.results.total"
            @current-change="loadDetail(selected, $event)"
          />
          <p
            v-if="
              detail.version.statusCode === 'submitted' &&
              !stage &&
              !detailLoading
            "
            class="mt-3"
          >
            {{
              !reviewerId
                ? "未能确认当前账号，暂时只能查看。"
                : selected.submittedBy?.id === reviewerId
                  ? "这是你提交的版本，需要由其他人员审核。"
                  : selected.reviewStage === "final" &&
                      detail.isCurrentUserFirstReviewer === true
                    ? "你已完成这份版本的首审，请由其他有权限的人员终审。"
                    : "当前账号只能查看这份版本。"
            }}
          </p>
          <div v-if="stage" class="mt-4">
            <p v-if="stage === 'first' && edits.size" class="mb-2">
              共调整 {{ edits.size }} 项，通过后会生成新版本交终审。
              <span v-if="invalidEdits.length" class="text-red-600"
                >请补齐
                {{ invalidEdits.map(edit => edit.label).join("、") }}
                的分值和理由。</span
              >
            </p>
            <el-button
              :disabled="detailLoading"
              @click="startDecision('return')"
              >{{ stageName(stage) }}退回</el-button
            >
            <el-button
              :disabled="
                detailLoading || (stage === 'first' && invalidEdits.length > 0)
              "
              type="primary"
              @click="startDecision('approve')"
              >{{ stageName(stage) }}通过</el-button
            >
          </div>
          <template v-if="detail.version.statusCode === 'approved'">
            <h3 class="srvf-subtitle mt-5! mb-2!">时长入账</h3>
            <el-alert
              v-if="batchError"
              :title="batchError"
              type="warning"
              :closable="false"
              show-icon
            />
            <template v-if="batch">
              <p class="mb-2">
                {{ batch.effective ? "已正式入账" : "尚未正式入账" }} · 已准备
                {{ batch.preparedCount }} / {{ batch.totalCount }} 笔 · 失败
                {{ batch.failureCount }} 笔
              </p>
              <el-button
                v-if="batch.effective"
                :disabled="ledgerLoading"
                @click="loadLedger()"
                >查看已生效时长</el-button
              >
            </template>
            <template v-if="showLedger && batch?.effective">
              <h4 class="srvf-subtitle mt-3! mb-2!">已生效时长明细</h4>
              <el-alert
                v-if="ledgerError"
                :title="ledgerError"
                type="error"
                :closable="false"
                show-icon
              />
              <el-table
                v-else
                v-loading="ledgerLoading"
                :data="ledger"
                row-key="entryKey"
                empty-text="暂无已生效时长明细"
              >
                <el-table-column label="队员" min-width="125">
                  <template #default="{ row }">
                    {{
                      reviewedMemberLabels.get(row.participationIdentityId) ||
                      "—"
                    }}
                  </template>
                </el-table-column>
                <el-table-column label="日期" min-width="135">
                  <template #default="{ row }">{{
                    row.ledgerDate.slice(0, 10)
                  }}</template>
                </el-table-column>
                <el-table-column
                  label="时长增减（小时）"
                  prop="serviceHoursDelta"
                  min-width="140"
                />
                <el-table-column
                  label="贡献增减（分）"
                  prop="creditedPointsDelta"
                  min-width="135"
                />
                <el-table-column label="本次入账" min-width="100">
                  <template #default="{ row }">{{
                    row.postingBatchId === batch.id ? "是" : "—"
                  }}</template>
                </el-table-column>
              </el-table>
              <el-pagination
                v-if="ledgerTotal > pageSize"
                class="mt-3"
                layout="total, prev, pager, next"
                :current-page="ledgerPage"
                :page-size="pageSize"
                :total="ledgerTotal"
                @current-change="loadLedger"
              />
            </template>
          </template>
        </template>
      </div>
    </el-drawer>

    <el-dialog
      v-model="dialogOpen"
      :title="dialog === 'return' ? '确认退回结算' : '确认通过结算'"
      width="min(460px, 94vw)"
      :close-on-click-modal="!busy"
      :close-on-press-escape="!busy"
      :show-close="!busy"
    >
      <p v-if="selected" class="mb-2">
        {{ selected.activityTitle }} · 第 {{ selected.version }} 版 ·
        {{ displayStatus }}
      </p>
      <p class="mb-3">
        {{
          dialog === "return"
            ? "请写明需要补充的人员或记录。负责人重提后从一审开始。"
            : stage === "first"
              ? "通过后，这一版本交给终审人员。"
              : "终审通过后将办理时长入账。"
        }}
      </p>
      <div v-if="stage === 'first' && edits.size" class="mb-3">
        <p v-if="dialog === 'return'">
          退回不会保存这 {{ edits.size }} 项调整。
        </p>
        <template v-else>
          <strong>以下 {{ edits.size }} 项调整将生成新版本</strong>
          <ul class="max-h-56 overflow-auto">
            <li
              v-for="[id, edit] in edits"
              :key="id"
              class="mt-2 wrap-break-word"
            >
              {{ edit.label }} · {{ edit.original }} → {{ edit.points }} 分
              <div class="text-xs">{{ edit.reason }}</div>
            </li>
          </ul>
        </template>
      </div>
      <el-form-item
        :label="dialog === 'return' ? '退回原因' : '审核备注（选填）'"
      >
        <el-input
          v-model="note"
          :aria-label="
            dialog === 'return' ? '退回原因（必填）' : '审核备注（选填）'
          "
          :aria-required="dialog === 'return'"
          :placeholder="
            dialog === 'return' ? '请写明需要核实的人员和记录（必填）' : '选填'
          "
          type="textarea"
          maxlength="500"
          show-word-limit
          :disabled="busy || !!pending"
        />
      </el-form-item>
      <el-alert
        v-if="decisionError"
        class="mt-3"
        :title="decisionError"
        type="warning"
        :closable="false"
        show-icon
      />
      <template #footer>
        <el-button :disabled="busy" @click="dialogOpen = false">
          {{ pending && !busy ? "关闭并刷新列表" : "取消" }}
        </el-button>
        <el-button
          type="primary"
          :loading="busy"
          :disabled="dialog === 'return' && !note.trim()"
          @click="decide"
        >
          {{
            pending && !busy
              ? pending.decision === "return"
                ? "重试退回"
                : "重试通过"
              : dialog === "return"
                ? "确认退回"
                : "确认通过"
          }}
        </el-button>
      </template>
    </el-dialog>
  </section>
</template>
