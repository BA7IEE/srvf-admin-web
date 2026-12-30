<script setup lang="ts">
import EffectiveAction from "./components/EffectiveAction.vue";
import { useElementBounding, useMediaQuery } from "@vueuse/core";
import {
  activityVisibilityLabel,
  gradeLabel
} from "./components/participation-settings";
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from "vue";
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRoute,
  useRouter
} from "vue-router";
import { ElMessageBox, type FormInstance, type FormRules } from "element-plus";
import { SrvfDetailShell } from "@/srvf-kit";
import {
  getRecentAccountId,
  hasPerms,
  isCurrentSessionEpoch,
  recentSessionEpoch
} from "@/utils/auth";
import { getAdminMe } from "@/api/user";
import { bizErrorMessage, friendlyText } from "@/api/srvf-error";
import SessionLocationEditor from "./components/SessionLocationEditor.vue";
import ActivityDraftFields from "./components/ActivityDraftFields.vue";
import ActivityRegistrationQuestions from "./components/ActivityRegistrationQuestions.vue";
import ActivityMarkdownView from "./components/ActivityMarkdownView.vue";
import ActivityCover from "./components/ActivityCover.vue";
import {
  canPlanDraft,
  canResumeSeparateDraft,
  locationError
} from "./utils/activity-defaults";
import ActivitySetupLink from "./components/ActivitySetupLink.vue";
import {
  getActivity,
  updateActivity,
  type ActivityDetail
} from "@/api/srvf-activity";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import { getManagedChangeState } from "@/api/srvf-activity-publish-review";
import DepartmentMetrics from "./simple/department-metrics.vue";
import ManagedPlanning from "./simple/managed-planning.vue";
import type { ManagedChangeState } from "@/api/srvf-activity-publish-review";
import PublishedBodyChange from "./components/PublishedBodyChange.vue";
import SubmittedLink from "./submitted/link.vue";
import ReviewSubmission from "./simple/review.vue";
import { creationJournal } from "./simple/create-recovery";
import ReturnedReview from "./simple/returned-review.vue";
import { needsHistoryCheck, reviewDraft } from "./simple/review-state";
import { activityListQuery, activityListState } from "./utils/list-context";
import {
  getSimpleDraft,
  getSimpleOrganizations,
  saveSimpleDraft,
  type AdminSimpleDraftResponseDto,
  type AdminSaveSimpleActivityDto
} from "@/api/srvf-simple-activity";
import {
  activityListPath,
  departmentEditAllowed,
  canReadAdminDraft,
  simpleDraftSaveAccess,
  useLegacyDraftEditor,
  departmentFieldsChanged,
  activityFields,
  activityChanges,
  sameFields,
  canKeepPreviousPlace,
  canEditPrimaryPlace,
  displayTime,
  draftPoint,
  draftRegistration,
  participationProblem,
  simpleReviewProblem,
  fieldsFromDraft,
  matchesTarget,
  recoveryStore,
  policyLine,
  reviewLabel,
  reviewStatusLabel,
  placeLabel,
  placeDetail,
  roleLabels,
  saveBody,
  statusLabel,
  timeProblem,
  visibilityOptions,
  type DraftFields
} from "./simple/state";

defineOptions({ name: "SrvfSimpleActivityDraft" });
const draftPage = ref<HTMLElement>();
const draftHeading = ref<HTMLElement>();
// 由现有内容滚动区提供顶栏高度，切换标签布局后也无需写死偏移。
const scrollArea = computed(() =>
  draftPage.value?.closest<HTMLElement>(".el-scrollbar__wrap")
);
const { top: visibleTop } = useElementBounding(scrollArea);
const narrow = useMediaQuery("(max-width: 1060px)");
const route = useRoute();
const router = useRouter();
const id = computed(() => String(route.params.id));
const draft = ref<AdminSimpleDraftResponseDto | null>(null);
const historyChecked = ref(false);
watch(
  draft,
  () => {
    historyChecked.value = false;
  },
  { flush: "sync" }
);
function reviewCaption(current: AdminSimpleDraftResponseDto) {
  return needsHistoryCheck(current.review) &&
    (current !== draft.value || !historyChecked.value)
    ? "暂无可核实的审核记录"
    : reviewLabel(current.review);
}
const ownDraft = ref<ManagedChangeState>();
const planner = ref<InstanceType<typeof ManagedPlanning>>();
const planningSource = ref<ManagedChangeState>();
const addSessionOnOpen = ref(false);
const startEditing = ref(false);
const departmentDraft = ref<ActivityDetail>();
const canSetDepartmentMetric = ref(false);
const canSubmit = ref(false);
const canPublish = ref(false);
const registrationSource = ref<ManagedChangeState["activity"]>();
// 详情错位与从未获权读取不同。刷新失败或随后拒读都不能解除本页的核对要求。
const detailMismatch = ref(false);
const registrationIssue = computed(() => {
  if (detailMismatch.value)
    return "活动详情与当前草稿不一致，请刷新状态重新核对后再提交。";
  const current = draft.value;
  if (
    !current ||
    current.statusCode !== "draft" ||
    current.review?.status === "pending" ||
    reviewState.value.pending
  )
    return "";
  return simpleReviewProblem(current, registrationSource.value);
});
const departmentMetrics = ref<InstanceType<typeof DepartmentMetrics>>();
const registrationQuestions =
  ref<InstanceType<typeof ActivityRegistrationQuestions>>();
const questionsPending = computed(
  () =>
    !!registrationQuestions.value?.busy || !!registrationQuestions.value?.dirty
);
const adjustOwnership = ref(false);
const legacySessions = ref<{
  title: string;
  single: boolean;
  review: ManagedChangeState["publishReview"];
}>();
const canReadDepartment = ref(false);
const mayAdjustOwnership = computed(
  () =>
    canReadDepartment.value &&
    hasPerms("activity.update.record") &&
    !accountInvalid.value &&
    !reviewState.value.locked &&
    (!!draft.value?.editable ||
      (!!ownDraft.value && ownDraft.value.publishReview.status !== "pending"))
);

const departmentForm = reactive({ type: "", org: "" });
const activityTypes = ref<{ value: string; label: string }[]>([]);
const organizations = ref<{ value: string; label: string }[]>([]);
const dict = useSrvfDictStoreHook();
const userId = ref("");
const memberId = ref("");
const epoch = recentSessionEpoch.value;
const organizationName = ref("");
const creationOrganizationId = ref<string>();
const loading = ref(false);
const saving = ref(false);
const editing = ref(false);
const error = ref("");
const unavailable = ref("");
const notice = ref("");
const storageWarning = ref("");
const accountInvalid = ref(false);
const formRef = ref<FormInstance>();
const fields = reactive<DraftFields>({
  title: "",
  startAt: "",
  endAt: "",
  location: "",
  isOnline: false,
  locationSupplement: "",
  capacity: null,
  registrationDeadline: "",
  description: "",
  registrationNotes: ""
});
const coverImageUrl = ref<string | null>(null);
const visibleContent = ref<unknown>(null);
const latest = ref<AdminSimpleDraftResponseDto | null>(null);
const uncertainTarget = ref<AdminSaveSimpleActivityDto | null>(null);
const conflict = ref(false);
const checking = ref(false);
const reviewState = ref({
  busy: false,
  locked: false,
  pending: false,
  correcting: false
});
const saveAccess = computed(() =>
  simpleDraftSaveAccess(draft.value, {
    accountInvalid: accountInvalid.value,
    canUpdate: hasPerms("activity.update.record"),
    canCreate: hasPerms("activity.create.record"),
    creationOrganizationId: creationOrganizationId.value
  })
);
const canSave = computed(() => saveAccess.value !== null);
// 场次、封面、报名表和其他设置各用独立接口，不能沿用简单草稿的创建权限。
const canManageDraft = computed(() => saveAccess.value === "update");
const departmentDirty = computed(() => {
  const a = departmentDraft.value;
  return (
    !!a &&
    (departmentForm.type !== a.activityTypeCode ||
      departmentForm.org !== a.organizationId ||
      (!adjustOwnership.value &&
        departmentFieldsChanged(fields, activityFields(a, a.gradeCodes))))
  );
});
const dirty = computed(
  () =>
    departmentDirty.value ||
    !!departmentMetrics.value?.dirty ||
    (editing.value &&
      !!draft.value &&
      !sameFields(fields, fieldsFromDraft(draft.value)))
);
const awaitingReview = computed(() =>
  draft.value
    ? draft.value.statusCode === "draft" &&
      draft.value.review?.status === "pending"
    : legacySessions.value?.review.status === "pending"
);
const nextStep = computed(() => {
  const d = draft.value;
  if (!d) return "";
  if (d.statusCode === "published")
    return "活动已发布。请按现有参与和执行流程组织活动。";
  if (d.statusCode !== "draft")
    return "此活动已不在草稿阶段，请按当前活动状态处理。";
  if (historyChecked.value && d.review?.status === "returned")
    return "请按退回意见修改并保存，再核对发布方式。";
  if (!d.editable)
    return "当前草稿暂不可编辑。请核实审核状态和本人的修改权限。";
  if (canSubmit.value) return "请核对并提交审核。审核通过后活动才会发布。";
  if (canPublish.value) return "请核对发布范围，确认发布后才会对参与人员可见。";
  return "请先核对活动安排和发布权限。";
});
const editHint = computed(() => {
  if (uncertainTarget.value) return "保存结果待核对，请先读取最新版本。";
  if (conflict.value) return "草稿版本已改变，请先核对最新版本。";
  if (reviewState.value.locked) return "请先核对上次的审核申请。";
  if (!canSave.value) return "当前账号无法保存，请核对组织权限和草稿状态。";
  if (saving.value) return "正在保存草稿…";
  if (checking.value) return "正在核对已保存版本…";
  if (registrationIssue.value)
    return "请核对「谁能申请」。保存其他修改不会自动开放报名。";
  const next = canSubmit.value
    ? "核对并提交审核"
    : canPublish.value
      ? "核对发布范围"
      : "核对发布方式";
  return dirty.value
    ? `有未保存的修改。保存草稿不会招募队员。保存后可以${next}。`
    : `内容未修改，完成编辑后可以${next}。`;
});
const rules: FormRules = {
  title: [
    {
      required: true,
      whitespace: true,
      message: "请填写活动标题",
      trigger: "blur"
    }
  ],
  startAt: [{ required: true, message: "请选择开始时间", trigger: "change" }],
  endAt: [{ required: true, message: "请选择结束时间", trigger: "change" }],
  location: [
    {
      required: true,
      validator: (_rule, _v, done) => {
        const previous = departmentDraft.value;
        if (
          previous &&
          canKeepPreviousPlace(fields, activityFields(previous))
        ) {
          done();
          return;
        }
        const issue = locationError(
          fields.isOnline,
          fields.location,
          fields.coordinate
        );
        done(issue ? new Error(issue) : undefined);
      },
      trigger: "change"
    }
  ],
  capacity: [
    {
      validator: (_rule, value, callback) => {
        if (
          value !== null &&
          (!Number.isInteger(value) || value < 1 || value > 2147483647)
        )
          callback(
            new Error("人数须为 1 至 2147483647 的整数，或勾选「不限人数」。")
          );
        else callback();
      },
      trigger: ["change", "blur"]
    }
  ]
};

let generation = 0;
function rememberOpenedDraft() {
  try {
    recoveryStore(
      localStorage,
      sessionStorage,
      location.origin,
      userId.value
    ).remember(id.value);
    if (memberId.value) {
      for (const second of [false, true]) {
        creationJournal(
          localStorage,
          sessionStorage,
          userId.value,
          memberId.value,
          second
        ).opened(id.value);
      }
    }
  } catch {
    storageWarning.value = "本设备未能保存找回记录，请收藏此详情链接后再离开。";
  }
}
function showRegistrationFormSaved() {
  notice.value = "报名表已保存。";
  void load();
}

function updateReviewDraft(current: AdminSimpleDraftResponseDto) {
  notice.value = "";
  draft.value = current;
  if (registrationIssue.value) focusSummary();
}

function returnToList() {
  const state = activityListState(route.query);
  return router.push({
    path: activityListPath,
    query: { ...activityListQuery(route.query), view: "drafts" },
    state: state.srvfActivityList?.focus
      ? state
      : { ...state, focusActivityView: true }
  });
}

async function load(edit = false, ownershipOnly = false) {
  canSubmit.value = canPublish.value = false;
  registrationSource.value = undefined;
  canSetDepartmentMetric.value = false;
  const round = ++generation;
  loading.value = true;
  error.value = "";
  unavailable.value = "";
  reviewState.value = {
    busy: false,
    locked: false,
    pending: false,
    correcting: false
  };
  legacySessions.value = undefined;
  adjustOwnership.value = false;
  draft.value = null;
  departmentDraft.value = undefined;
  planningSource.value = undefined;
  addSessionOnOpen.value = false;
  startEditing.value = false;
  ownDraft.value = undefined;
  organizationName.value = "";
  creationOrganizationId.value = undefined;
  editing.value = false;
  latest.value = null;
  uncertainTarget.value = null;
  conflict.value = false;
  try {
    coverImageUrl.value = null;
    visibleContent.value = null;
    const me = await getAdminMe();
    if (round !== generation) return;
    if (me.code !== 0 || !me.data?.userId) {
      unavailable.value = "暂时无法核对登录账号，请重新登录后再试。";
      return;
    }
    const account = getRecentAccountId();
    if (
      !isCurrentSessionEpoch(epoch) ||
      (account && me.data.userId !== account) ||
      (userId.value && me.data.userId !== userId.value) ||
      (memberId.value && me.data.memberId !== memberId.value)
    ) {
      invalidateAccount();
      return;
    }
    if (!me.data.memberId?.trim()) {
      unavailable.value =
        "当前账号未绑定队员，无法核实草稿归属。请返回列表或联系管理员核对账号。";
      return;
    }
    memberId.value = me.data.memberId;
    canReadDepartment.value = canReadAdminDraft(me.data.role);
    if (
      ownershipOnly &&
      (userId.value !== me.data.userId || !canReadDepartment.value)
    ) {
      if (userId.value !== me.data.userId) invalidateAccount();
      throw new Error("当前账号不能调整组织和类型。");
    }
    // 管理详情和简单草稿在服务端分别验权。无权读退回意见时，仍可按发起人身份读本人简单草稿。
    const managed = await getManagedChangeState(id.value).catch(
      (cause: unknown) => {
        const status = (cause as { response?: { status?: number } })?.response
          ?.status;
        if (status === 403 || status === 404) return null;
        throw cause;
      }
    );
    if (round !== generation) return;
    // 错位的管理响应不能提供任何展示、修改条件或意见。另行读取的简单草稿仍须匹配本次活动。
    const detail =
      managed?.data?.activity?.id === id.value ? managed.data : undefined;
    if (managed && !detail) detailMismatch.value = true;
    const mine = detail?.initiator?.id === me.data.memberId;
    if ((managed && managed.code !== 0) || (detail && !mine)) {
      unavailable.value = "当前账号无法打开此草稿，请返回列表核对账号。";
      return;
    }
    if (ownershipOnly && (!mine || detail?.publishReview.status === "pending"))
      throw new Error("草稿状态已改变，请重新读取。");
    const legacy =
      mine &&
      !!detail &&
      canReadDepartment.value &&
      useLegacyDraftEditor(detail);
    if (
      mine &&
      canReadDepartment.value &&
      (ownershipOnly || legacy) &&
      detail?.publishReview.status !== "pending" &&
      (edit || (legacy && detail?.counts?.sessions === 0)) &&
      hasPerms("activity.update.record")
    ) {
      // 组织、类型沿用后台原有授权。本人其他设置仍须按草稿版本保存。
      const result = await getActivity(id.value);
      if (round !== generation) return;
      const a = result.data;
      if (
        result.code !== 0 ||
        a.id !== id.value ||
        a.statusCode !== "draft" ||
        !a.updatedAt ||
        !departmentEditAllowed(
          me.data.memberId,
          a.initiatorMemberId,
          ownershipOnly ? "ownership" : "legacy"
        )
      )
        throw new Error("活动状态已变化，请返回列表查看。");
      const [, org] = await Promise.all([
        dict.ensureTypes(["activity_type"]),
        me.data.memberId ? getSimpleOrganizations().catch(() => null) : null
      ]);
      if (round !== generation) return;
      activityTypes.value = [...dict.options("activity_type")];
      organizations.value = (org?.data ?? []).map(item => ({
        label: item.pathLabel,
        value: item.organizationId
      }));
      if (!organizations.value.some(o => o.value === a.organizationId)) {
        organizations.value.push({
          label: "原承办组织",
          value: a.organizationId
        });
      }
      if (!activityTypes.value.some(t => t.value === a.activityTypeCode)) {
        activityTypes.value.push({
          label: a.activityTypeDisplayName ?? "原活动类型",
          value: a.activityTypeCode
        });
      }
      userId.value = me.data.userId;
      accountInvalid.value = false;
      adjustOwnership.value = ownershipOnly;
      departmentDraft.value = a;
      if (mine && legacy) rememberOpenedDraft();
      canSetDepartmentMetric.value =
        legacy && hasPerms("activity.update.record");
      departmentForm.type = a.activityTypeCode;
      departmentForm.org = a.organizationId;
      Object.assign(fields, activityFields(a, a.gradeCodes));
      return;
    }
    if (detail?.activity?.id === id.value) {
      coverImageUrl.value = detail.activity.coverImageUrl ?? null;
      visibleContent.value = detail.activity.content;
      if (
        me.code === 0 &&
        me.data.memberId &&
        detail.initiator?.id === me.data.memberId &&
        detail.activity.statusCode === "draft"
      ) {
        if (detail.draftCreationMode) planningSource.value = detail;
        startEditing.value = edit === true;
        userId.value = me.data.userId;
        accountInvalid.value = false;
        if (canPlanDraft(id.value, me.data.memberId, detail)) {
          rememberOpenedDraft();
          ownDraft.value = detail;
          return;
        }
        const count = detail.counts?.sessions ?? 0;
        const single =
          count === 1 &&
          ["lottery", "qualification_rank"].includes(
            detail.activity.allocationModeCode
          );
        if (!detail.draftCreationMode && (count > 1 || single)) {
          rememberOpenedDraft();
          legacySessions.value = {
            title: detail.activity.title,
            single,
            review: detail.publishReview
          };
          return;
        }
      }
    }
    const result = await getSimpleDraft(id.value).catch((cause: unknown) => {
      if (
        round === generation &&
        me.code === 0 &&
        detail &&
        canResumeSeparateDraft(id.value, me.data.memberId, detail, cause)
      ) {
        rememberOpenedDraft();
        ownDraft.value = detail;
        return null;
      }
      throw cause;
    });
    if (round !== generation || !result) return;
    userId.value = me.data.userId;
    accountInvalid.value = false;
    if (result.code !== 0) throw new Error("未能读取有效草稿，请重试。");
    const current = reviewDraft(result.data, id.value);
    if (detail && detail.activity.organizationId !== current.organizationId) {
      detailMismatch.value = true;
    } else if (typeof detail?.activity.isPublicRegistration === "boolean") {
      detailMismatch.value = false;
    }
    if (detailMismatch.value) {
      coverImageUrl.value = null;
      visibleContent.value = null;
      planningSource.value = undefined;
    } else {
      registrationSource.value = detail?.activity;
    }
    draft.value = current;
    // 组织选项已经由后端按当前成员的发起资格和创建权限过滤。
    // 仅用创建权保存时必须等核对完成，原有修改权不依赖组织名称加载。
    const checkCreationScope =
      draft.value.editable &&
      !!me.data.memberId &&
      (!detail || mine) &&
      hasPerms("activity.create.record") &&
      !hasPerms("activity.update.record");
    const organizationRequest = getSimpleOrganizations()
      .then(({ code, data }) => {
        if (round !== generation || accountInvalid.value) return;
        if (code !== 0 || !Array.isArray(data)) throw new Error();
        const option = data.find(
          o => o.organizationId === result.data.organizationId
        );
        organizationName.value = option?.pathLabel ?? "";
        if (checkCreationScope)
          creationOrganizationId.value = option?.organizationId;
      })
      .catch(() => {
        if (checkCreationScope && round === generation && !accountInvalid.value)
          error.value = "暂时无法核对可发起的组织，请刷新状态后重试。";
      });
    if (checkCreationScope) {
      await organizationRequest;
      if (round !== generation || accountInvalid.value) return;
    }
    // 提审组件在挂载时取回本标签页尚未收到结果的请求。先等锁恢复，再决定是否自动展开表单。
    if (edit) {
      await nextTick();
      if (round !== generation) return;
      if (draft.value && canSave.value && !reviewState.value.locked) {
        Object.assign(fields, fieldsFromDraft(draft.value));
        editing.value = true;
      }
    }
    rememberOpenedDraft();
  } catch (e) {
    if (round === generation) {
      const status = (e as { response?: { status?: number } })?.response
        ?.status;
      error.value =
        status === 400 || status === 403 || status === 404
          ? "暂时无法读取这份草稿。请返回我的草稿，核对当前可查看的活动。"
          : bizErrorMessage(e, "暂时无法打开本人草稿，请重试或联系管理员");
    }
  } finally {
    if (round === generation) loading.value = false;
  }
}

async function startSession() {
  if (
    editing.value ||
    loading.value ||
    questionsPending.value ||
    !canManageDraft.value ||
    reviewState.value.locked
  )
    return;
  await load();
  await nextTick();
  if (
    loading.value ||
    reviewState.value.locked ||
    !draft.value ||
    !canManageDraft.value ||
    !planningSource.value ||
    draft.value.review?.status === "pending" ||
    draft.value.statusCode !== "draft"
  )
    return;
  addSessionOnOpen.value = true;
  ownDraft.value = planningSource.value;
  draft.value = null;
}

function planningChanged(detail: ManagedChangeState) {
  ownDraft.value = detail;
  if ((detail.counts?.sessions ?? 0) > 1) addSessionOnOpen.value = false;
}

async function editOwnership() {
  if (
    questionsPending.value ||
    !mayAdjustOwnership.value ||
    loading.value ||
    editing.value ||
    planner.value?.needsProtection
  )
    return;
  notice.value = "";
  await load(true, true);
}
async function metricSaved() {
  notice.value = "成果要求已保存，可返回草稿核对并提交审核。";
  await load(true);
}
async function readAgain() {
  if (!(await confirmLeave())) return;
  notice.value = "";
  await load(true, adjustOwnership.value);
}
async function leaveOwnership() {
  if (await confirmLeave()) await load();
}

async function saveDepartmentDraft() {
  const a = departmentDraft.value;
  if (
    !a ||
    departmentMetrics.value?.busy ||
    departmentMetrics.value?.dirty ||
    saving.value ||
    conflict.value ||
    reviewState.value.locked ||
    accountInvalid.value ||
    !hasPerms("activity.update.record")
  )
    return;
  const round = generation;
  saving.value = true;
  error.value = "";
  notice.value = "";
  try {
    if (!(await formRef.value?.validate().catch(() => false))) return;
    const problem =
      (!adjustOwnership.value && participationProblem(fields)) ||
      timeProblem(fields.startAt, fields.endAt, fields.registrationDeadline);
    if (problem) {
      error.value = problem;
      return;
    }
    const patch = adjustOwnership.value
      ? {}
      : activityChanges(fields, activityFields(a, a.gradeCodes));
    const changes = {
      ...patch,
      ...(departmentForm.type !== a.activityTypeCode
        ? { activityTypeCode: departmentForm.type }
        : {}),
      ...(departmentForm.org !== a.organizationId
        ? { organizationId: departmentForm.org }
        : {})
    };
    if (!Object.keys(changes).length) {
      error.value = "还没有修改内容。";
      return;
    }
    await verifyAccount();
    if (round !== generation || accountInvalid.value) return;
    const result = await updateActivity(id.value, {
      ...changes,
      expectedUpdatedAt: a.updatedAt
    });
    if (round !== generation || accountInvalid.value) return;
    if (result.code !== 0 || result.data.id !== id.value)
      throw new Error("暂时无法核对保存结果");
    departmentDraft.value = undefined;
    notice.value = "草稿已保存。";
    await load(!adjustOwnership.value);
  } catch (e) {
    if (round !== generation) return;
    if (
      (e as { response?: { data?: { code?: number } } })?.response?.data
        ?.code === 20255
    ) {
      conflict.value = true;
      error.value =
        "别处修改了这份草稿，本次没有保存。输入内容已保留，请先核对，再重新读取草稿。";
    } else
      error.value = bizErrorMessage(
        e,
        "暂时无法确认保存结果，请核对最新草稿。"
      );
  } finally {
    saving.value = false;
  }
}

async function beginEdit() {
  if (questionsPending.value) return;
  if (loading.value || saving.value || reviewState.value.locked) return;
  notice.value = "";
  await load(true);
}

let confirmingLeave = false;
async function confirmLeave() {
  if (registrationQuestions.value?.busy || departmentMetrics.value?.busy)
    return false;
  if (planner.value && !(await planner.value.confirmLeave())) return false;
  if (saving.value || checking.value || reviewState.value.busy) return false;
  if (confirmingLeave) return false;
  const pending = reviewState.value.pending;
  if (
    !pending &&
    !dirty.value &&
    !uncertainTarget.value &&
    !questionsPending.value
  )
    return true;
  confirmingLeave = true;
  try {
    await ElMessageBox.confirm(
      pending
        ? "还有一笔提审需要核对。可回到本标签页继续确认。关闭标签页可能丢失恢复记录，确定离开？"
        : uncertainTarget.value
          ? "保存结果尚未确认，离开后可用此详情链接重新读取。确定离开？"
          : "尚有未保存的修改，确定放弃并离开编辑？",
      pending ? "离开活动详情" : "离开编辑",
      {
        // Element Plus 默认聚焦确认键。只有明确选择离开才能丢弃本次输入。
        confirmButtonText: pending ? "留在此页" : "继续编辑",
        cancelButtonText: pending ? "离开，稍后核对" : "放弃本次编辑",
        distinguishCancelAndClose: true,
        closeOnClickModal: false,
        type: "warning"
      }
    );
    return false;
  } catch (action) {
    return action === "cancel";
  } finally {
    confirmingLeave = false;
  }
}
function focusSummary(target?: HTMLElement) {
  void nextTick(() => {
    if (!draft.value || accountInvalid.value || editing.value) return;
    draftPage.value?.scrollIntoView({ block: "start" });
    const result = target?.isConnected ? target : draftHeading.value;
    result?.focus({ preventScroll: true });
    result?.scrollIntoView({ block: "nearest" });
  });
}
async function reloadSummary() {
  await load();
  focusSummary();
}
async function cancelEdit() {
  if (await confirmLeave()) await reloadSummary();
}

async function verifyAccount() {
  const round = generation;
  const { code, data } = await getAdminMe();
  if (round !== generation) return;
  const account = getRecentAccountId();
  if (
    code !== 0 ||
    !isCurrentSessionEpoch(epoch) ||
    (account && account !== userId.value) ||
    data?.userId !== userId.value ||
    !memberId.value ||
    data.memberId !== memberId.value
  ) {
    invalidateAccount();
    throw new Error("账号或绑定队员已改变");
  }
}

async function reconcile() {
  if (checking.value || accountInvalid.value) return;
  checking.value = true;
  const round = generation;
  try {
    await verifyAccount();
    if (round !== generation || accountInvalid.value) return;
    const result = await getSimpleDraft(id.value);
    if (round !== generation || accountInvalid.value) return;
    if (result.code !== 0) throw new Error("未能读取有效草稿，请重试。");
    const data = reviewDraft(result.data, id.value);
    latest.value = data;
    if (uncertainTarget.value && matchesTarget(data, uncertainTarget.value)) {
      draft.value = data;
      editing.value = false;
      uncertainTarget.value = null;
      conflict.value = false;
      error.value = "";
      notice.value = "已读回当前草稿，完整内容与本次保存目标一致。";
      focusSummary();
    } else {
      conflict.value = true;
      error.value =
        "已读取当前版本。本次编辑仍保留在表单中，请核对差异；没有再次发送保存。";
    }
  } catch (e) {
    error.value = bizErrorMessage(
      e,
      "无法核对当前版本，请保留编辑内容并重试读取"
    );
  } finally {
    checking.value = false;
  }
}

async function submit() {
  if (
    !dirty.value ||
    saving.value ||
    checking.value ||
    reviewState.value.locked ||
    conflict.value ||
    uncertainTarget.value ||
    !draft.value ||
    !canSave.value
  )
    return;
  saving.value = true;
  const round = generation;
  const original = draft.value;
  if (!(await formRef.value?.validate().catch(() => false))) {
    saving.value = false;
    return;
  }
  if (round !== generation || !canSave.value || reviewState.value.locked) {
    saving.value = false;
    return;
  }
  error.value =
    participationProblem(fields) ||
    timeProblem(fields.startAt, fields.endAt, fields.registrationDeadline);
  if (error.value) {
    saving.value = false;
    return;
  }
  let target: AdminSaveSimpleActivityDto;
  try {
    target = saveBody(original, fields);
  } catch (e) {
    saving.value = false;
    error.value = friendlyText(
      e instanceof Error ? e.message : null,
      "请核对活动地点。"
    );
    return;
  }
  let sent = false;
  try {
    await verifyAccount();
    if (round !== generation || !canSave.value || reviewState.value.locked)
      return;
    sent = true;
    const result = await saveSimpleDraft(id.value, target);
    if (round !== generation || accountInvalid.value) return;
    if (result.code !== 0) throw new Error("还没确认保存结果，请刷新核对。");
    const data = reviewDraft(result.data, id.value);
    draft.value = data;
    editing.value = false;
    notice.value = "草稿已保存，请核对活动安排。";
    focusSummary();
    void getManagedChangeState(id.value)
      .then(({ code, data: state }) => {
        if (
          round !== generation ||
          accountInvalid.value ||
          code !== 0 ||
          draft.value?.draftHash !== data.draftHash
        )
          return;
        if (
          state?.activity?.id !== id.value ||
          state.activity.organizationId !== data.organizationId
        ) {
          detailMismatch.value = true;
          return;
        }
        if (state.initiator?.id !== memberId.value) {
          ownerChanged();
          return;
        }
        if (state.activity.statusCode !== "draft") return;
        registrationSource.value = state.activity;
        coverImageUrl.value = state.activity.coverImageUrl ?? null;
        visibleContent.value = state.activity.content;
      })
      .catch(() => {
        /* 已保存的草稿仍可继续编辑。 */
      });
  } catch (e) {
    if (round !== generation || accountInvalid.value) {
      error.value = "登录信息已改变，请以原账号重新读取草稿核对保存结果";
      return;
    }
    const response = (
      e as { response?: { status: number; data?: { code?: number } } }
    )?.response;
    if (
      sent &&
      saveAccess.value === "create" &&
      (response?.status === 403 || response?.data?.code === 30100)
    ) {
      creationOrganizationId.value = undefined;
      error.value =
        "当前账号无权保存这份草稿。请核对发起人和组织权限，本次输入已保留。";
    } else if (sent && response?.data?.code === 20255) {
      conflict.value = true;
      error.value =
        "草稿已被其他操作修改，本次没有覆盖。请读取最新版本核对，本次编辑已保留。";
    } else if (sent && (!response || response.status >= 500)) {
      uncertainTarget.value = target;
      error.value = "未收到明确保存结果，正在读回核对。请勿重复保存。";
      await reconcile();
    } else error.value = bizErrorMessage(e, "保存失败，编辑内容已保留");
  } finally {
    saving.value = false;
  }
}

async function useLatest() {
  const round = generation;
  if (
    !latest.value ||
    !(await confirmLeave()) ||
    round !== generation ||
    accountInvalid.value
  )
    return;
  draft.value = latest.value;
  editing.value = false;
  latest.value = null;
  uncertainTarget.value = null;
  conflict.value = false;
  error.value = "";
  notice.value = "已采用刚读取的当前版本，可重新编辑。";
  focusSummary();
}

function ownerChanged() {
  invalidateAccount();
  unavailable.value = "无法确认你仍是草稿发起人，请返回活动列表重新核对。";
  error.value = "";
}

function invalidateAccount() {
  generation++;
  legacySessions.value = undefined;
  accountInvalid.value = true;
  registrationSource.value = undefined;
  draft.value = null;
  departmentDraft.value = undefined;
  planningSource.value = undefined;
  addSessionOnOpen.value = false;
  startEditing.value = false;
  ownDraft.value = undefined;
  latest.value = null;
  editing.value = false;
  coverImageUrl.value = null;
  visibleContent.value = null;
  organizationName.value = "";
  loading.value = false;
  notice.value = "";
  error.value = "登录信息已改变，请重新加载草稿";
}
watch(recentSessionEpoch, invalidateAccount, { flush: "sync" });
function accountChanged(e: StorageEvent) {
  if (e.key === "user-info" || e.key === null) invalidateAccount();
}
function preventClose(e: BeforeUnloadEvent) {
  if (
    planner.value?.needsProtection ||
    departmentMetrics.value?.busy ||
    questionsPending.value ||
    dirty.value ||
    saving.value ||
    uncertainTarget.value ||
    reviewState.value.busy ||
    reviewState.value.pending
  ) {
    e.preventDefault();
    e.returnValue = "";
  }
}
window.addEventListener("storage", accountChanged);
window.addEventListener("beforeunload", preventClose);
watch(
  id,
  () => {
    notice.value = "";
    detailMismatch.value = false;
    void load(route.query.edit === "1");
  },
  { immediate: true }
);
onBeforeRouteLeave(confirmLeave);
onBeforeRouteUpdate(confirmLeave);
onBeforeUnmount(() => {
  generation++;
  window.removeEventListener("storage", accountChanged);
  window.removeEventListener("beforeunload", preventClose);
});
</script>

<template>
  <div ref="draftPage" class="m-3 md:m-6" data-testid="simple-draft">
    <SrvfDetailShell
      :loading="loading"
      :found="!!draft || !!departmentDraft || !!ownDraft || !!legacySessions"
      :not-found-text="
        unavailable || '暂时无法打开此草稿，请重试或联系管理员核实本人资格'
      "
      back-text="返回活动列表"
      compact
      wrap
      @back="returnToList()"
    >
      <template #title
        ><h1 ref="draftHeading" tabindex="-1" class="srvf-page-title">
          {{
            departmentDraft?.title ||
            draft?.title ||
            ownDraft?.activity.title ||
            legacySessions?.title
          }}
        </h1>
        <el-tag
          :type="
            awaitingReview
              ? 'warning'
              : draft?.statusCode === 'published'
                ? 'success'
                : 'info'
          "
          >{{
            awaitingReview
              ? "审核中"
              : statusLabel(draft?.statusCode ?? "draft")
          }}</el-tag
        ></template
      >
      <template #actions
        ><el-button
          v-if="!editing && canSave && !reviewState.correcting"
          :type="
            canPublish || (canSubmit && !registrationIssue)
              ? 'default'
              : 'primary'
          "
          :disabled="loading || reviewState.locked || questionsPending"
          @click="beginEdit"
          >编辑活动</el-button
        ><el-button
          v-if="planningSource && !editing && !ownDraft && canManageDraft"
          :disabled="loading || reviewState.locked || questionsPending"
          @click="startSession"
          >添加场次和岗位</el-button
        ><el-button
          v-if="mayAdjustOwnership && !editing && !addSessionOnOpen"
          :disabled="loading || planner?.needsProtection || questionsPending"
          @click="editOwnership"
          >调整组织和类型</el-button
        ><el-button
          v-if="
            !editing &&
            !ownDraft &&
            !departmentDraft &&
            (detailMismatch ||
              !(draft && (awaitingReview || reviewState.pending)))
          "
          :disabled="
            loading ||
            (detailMismatch ? reviewState.busy : reviewState.locked) ||
            questionsPending
          "
          @click="detailMismatch ? reloadSummary() : load()"
          >刷新状态</el-button
        >
        <EffectiveAction
          v-if="
            draft &&
            !detailMismatch &&
            !accountInvalid &&
            !reviewState.pending &&
            draft.review?.status !== 'pending'
          "
          :id="id"
          :draft-source="draft"
          simple
          :editing="editing"
          :status-code="draft.statusCode"
          :user-id="userId"
          :member-id="memberId"
          :version="draft.draftHash"
          :disabled="
            loading ||
            saving ||
            checking ||
            editing ||
            !!uncertainTarget ||
            conflict ||
            questionsPending ||
            reviewState.locked
          "
          @direct-available="canPublish = $event"
          @review-available="canSubmit = $event"
          @invalid="invalidateAccount"
          @reload-draft="reloadSummary"
          @done="reloadSummary"
        />
      </template>
      <template #overview>
        <template v-if="draft">
          <el-descriptions
            v-if="!awaitingReview && !reviewState.pending"
            border
            class="srvf-facts mt-3"
            :label-width="116"
            :column="narrow ? 1 : 2"
          >
            <el-descriptions-item label="承办组织">{{
              organizationName || "承办组织名称暂不可用"
            }}</el-descriptions-item>
            <el-descriptions-item label="发布审核">{{
              reviewCaption(draft)
            }}</el-descriptions-item>
          </el-descriptions>
          <div v-show="!editing">
            <el-alert
              v-if="registrationIssue && (detailMismatch || canSubmit)"
              type="warning"
              class="mt-3"
              :closable="false"
              :title="registrationIssue"
              show-icon
            />
            <ReviewSubmission
              :key="`${id}:${userId}`"
              :draft="draft"
              :can-submit="canSubmit && !registrationIssue"
              :verify-registration="
                typeof registrationSource?.isPublicRegistration === 'boolean'
              "
              :can-edit="canSave"
              :member-id="memberId"
              :user-id="userId"
              :organization-name="organizationName"
              :editing="editing"
              :disabled="
                detailMismatch ||
                loading ||
                saving ||
                checking ||
                !!uncertainTarget ||
                conflict ||
                questionsPending
              "
              :account-invalid="accountInvalid"
              @registration="registrationSource = $event"
              @updated="updateReviewDraft"
              @result="focusSummary"
              @edit="beginEdit"
              @identity-invalid="invalidateAccount"
              @owner-changed="ownerChanged"
              @state="reviewState = $event"
            />
          </div>
        </template>
        <template v-else-if="legacySessions && !accountInvalid">
          <p class="my-3 text-sm">
            {{
              awaitingReview
                ? "等待审核结果，暂不可编辑"
                : reviewStatusLabel(legacySessions.review.status)
            }}
          </p>
          <SubmittedLink v-if="awaitingReview && memberId" />
          <template v-if="legacySessions.review.status !== 'pending'">
            <el-button
              v-if="canReadDepartment && hasPerms('activity.update.record')"
              :disabled="loading"
              @click="beginEdit"
              >编辑活动</el-button
            >
            <p class="my-3 text-sm">这份草稿可按场次修改地点。</p>
            <SessionLocationEditor
              :key="id"
              :activity-id="id"
              :allow-single-session="legacySessions.single"
              status="draft"
            />
            <ActivitySetupLink :activity-id="id" />
          </template>
        </template>
      </template>
    </SrvfDetailShell>
    <el-card
      v-if="departmentDraft && !accountInvalid"
      class="srvf-panel"
      shadow="never"
    >
      <p v-if="departmentMetrics?.dirty" class="mb-2">
        请先保存或取消下方的成果选择，再修改活动信息。
      </p>
      <el-form
        ref="formRef"
        :model="fields"
        :rules="rules"
        label-position="top"
        :disabled="
          saving || departmentMetrics?.busy || departmentMetrics?.dirty
        "
        @submit.prevent
      >
        <div class="grid gap-x-4 sm:grid-cols-2">
          <el-form-item label="承办组织">
            <el-select
              v-model="departmentForm.org"
              :disabled="!organizations.length"
            >
              <el-option
                v-for="o in organizations"
                :key="o.value"
                :label="o.label"
                :value="o.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="活动类型">
            <el-select
              v-model="departmentForm.type"
              :disabled="!activityTypes.length"
            >
              <el-option
                v-for="o in activityTypes"
                :key="o.value"
                :label="o.label"
                :value="o.value"
              />
            </el-select>
          </el-form-item>
        </div>
        <ActivityDraftFields
          v-if="!adjustOwnership"
          :model-value="fields"
          :activity-id="id"
          :organization="
            organizations.find(o => o.value === departmentForm.org)?.label
          "
          :original-mode="departmentDraft.registrationModeCode"
          :initial-capacity="departmentDraft.capacity"
          :disabled="
            saving || departmentMetrics?.busy || departmentMetrics?.dirty
          "
          @location-changed="formRef?.clearValidate('location')"
        />
      </el-form>
      <el-button
        type="primary"
        :loading="saving"
        :disabled="
          !departmentDirty ||
          conflict ||
          departmentMetrics?.busy ||
          departmentMetrics?.dirty
        "
        @click="saveDepartmentDraft"
        >保存修改</el-button
      >
      <el-button
        :disabled="saving || departmentMetrics?.busy"
        @click="readAgain"
        >重新读取草稿</el-button
      >
      <el-button
        v-if="adjustOwnership"
        :disabled="saving || departmentMetrics?.busy"
        @click="leaveOwnership"
        >返回活动</el-button
      >
      <el-button
        :disabled="saving || departmentMetrics?.busy"
        @click="returnToList()"
        >返回列表</el-button
      >
    </el-card>
    <DepartmentMetrics
      v-if="canSetDepartmentMetric && departmentDraft && !accountInvalid"
      :key="id"
      ref="departmentMetrics"
      :user-id="userId"
      :activity-id="id"
      :updated-at="departmentDraft.updatedAt"
      :disabled="departmentDirty || saving || conflict || loading"
      @saved="metricSaved"
      @invalidate="invalidateAccount"
    />
    <ManagedPlanning
      v-if="ownDraft && !accountInvalid"
      :key="id"
      ref="planner"
      :detail="ownDraft"
      :start-editing="startEditing"
      :add-session-on-open="addSessionOnOpen"
      :user-id="userId"
      @reload="load()"
      @changed="planningChanged"
      @invalidate="invalidateAccount"
    />
    <el-alert
      v-if="error"
      class="mb-3"
      type="error"
      :closable="false"
      :title="error"
      role="alert"
    />
    <el-button
      v-if="
        !draft && !departmentDraft && !ownDraft && !legacySessions && !loading
      "
      class="mb-3"
      @click="
        load(adjustOwnership || route.query.edit === '1', adjustOwnership)
      "
      >重新加载草稿</el-button
    >
    <el-alert
      v-if="notice"
      class="mb-3"
      type="success"
      :closable="false"
      :title="notice"
      role="status"
    />
    <el-alert
      v-if="storageWarning"
      class="mb-3"
      type="warning"
      :closable="false"
      :title="storageWarning"
    />
    <template v-if="draft">
      <PublishedBodyChange
        v-if="draft.statusCode === 'published' && !accountInvalid"
        :activity-id="id"
      />
      <ReturnedReview
        v-if="needsHistoryCheck(draft.review)"
        :draft="draft"
        :member-id="memberId"
        :user-id="userId"
        :account-invalid="accountInvalid"
        :editing="editing"
        :can-edit="
          canSave &&
          draft.statusCode === 'draft' &&
          !loading &&
          !questionsPending &&
          !saving &&
          !checking &&
          !uncertainTarget &&
          !conflict &&
          !reviewState.locked
        "
        @checked="historyChecked = $event"
        @edit="beginEdit"
        @identity-invalid="invalidateAccount"
        @owner-changed="ownerChanged"
      />
      <el-card
        v-if="editing"
        shadow="never"
        class="srvf-panel mb-3 draft-editor"
      >
        <el-affix
          target=".draft-editor"
          :offset="Math.max(0, visibleTop)"
          :z-index="6"
        >
          <div class="draft-save-bar">
            <div>
              <h2 class="srvf-section-title">编辑活动</h2>
              <p role="status">{{ editHint }}</p>
            </div>
            <div class="draft-edit-buttons">
              <el-button
                :disabled="saving || checking"
                :type="dirty ? 'default' : 'primary'"
                @click="cancelEdit"
              >
                {{ dirty ? "取消编辑并重新读取" : "完成编辑" }}
              </el-button>
              <el-button
                :type="dirty ? 'primary' : 'default'"
                :loading="saving"
                :disabled="
                  !dirty ||
                  checking ||
                  conflict ||
                  !!uncertainTarget ||
                  !canSave ||
                  reviewState.locked
                "
                @click="submit"
                >保存草稿</el-button
              >
            </div>
          </div>
        </el-affix>
        <el-form
          ref="formRef"
          scroll-to-error
          :scroll-into-view-options="{ block: 'center' }"
          :model="fields"
          :rules="rules"
          label-position="top"
          :disabled="saving || checking || !!uncertainTarget"
        >
          <ActivityDraftFields
            :model-value="fields"
            :activity-id="id"
            simple
            :organization="organizationName"
            :original-mode="draft.instance.registrationModeCode"
            :registration-issue="
              fields.registrationModeCode ===
              draft.instance.registrationModeCode
                ? registrationIssue
                : ''
            "
            :first-come="draft.allocationModeCode === 'first_come'"
            :initial-capacity="draft.instance.capacity"
            :lock-place="!canEditPrimaryPlace(draft)"
            :disabled="saving || checking || !!uncertainTarget"
            managed
            @location-changed="formRef?.clearValidate('location')"
          />
        </el-form>
        <div v-if="conflict || uncertainTarget" class="mb-3">
          <el-button :loading="checking" :disabled="saving" @click="reconcile"
            >读取当前版本并核对</el-button
          >
          <el-card v-if="latest" shadow="never" class="srvf-panel mt-3">
            <h3 class="srvf-subtitle mb-2!">
              当前保存的内容（上方保留本次编辑）
            </h3>
            <el-descriptions
              class="srvf-facts"
              :column="narrow ? 1 : 2"
              :label-width="narrow ? 116 : 168"
              border
            >
              <el-descriptions-item label="标题">{{
                latest.title
              }}</el-descriptions-item>
              <el-descriptions-item label="时间"
                >{{ displayTime(latest.startAt) }} —
                {{ displayTime(latest.endAt) }}</el-descriptions-item
              >
              <el-descriptions-item label="名额">{{
                latest.instance.capacity ?? "不限"
              }}</el-descriptions-item>
              <el-descriptions-item label="报名截止">{{
                displayTime(latest.instance.registrationDeadline)
              }}</el-descriptions-item>
              <el-descriptions-item :span="narrow ? 1 : 2" label="活动说明">{{
                latest.instance.description || "未填写"
              }}</el-descriptions-item>
              <el-descriptions-item :span="narrow ? 1 : 2" label="报名说明">{{
                latest.instance.registrationNotes || "未填写"
              }}</el-descriptions-item>
              <el-descriptions-item label="地点"
                ><p v-for="place in latest.places" :key="place.roleCode">
                  {{ roleLabels[place.roleCode] }}：{{
                    place.inline?.addressText
                  }}
                  ·
                  {{
                    visibilityOptions.find(
                      v => v.value === place.visibilityCode
                    )?.label
                  }}
                </p></el-descriptions-item
              >
              <el-descriptions-item label="队员等级限制">{{
                gradeLabel(latest.instance.gradeCodes)
              }}</el-descriptions-item>
              <el-descriptions-item label="状态"
                >{{ statusLabel(latest.statusCode) }} ·
                {{ reviewCaption(latest) }}</el-descriptions-item
              >
            </el-descriptions>
            <el-button class="mt-3" @click="useLatest"
              >放弃本次编辑，采用当前版本</el-button
            >
          </el-card>
        </div>
      </el-card>
      <template v-else
        ><el-card shadow="never" class="srvf-panel mb-3">
          <template #header
            ><h2 class="srvf-section-title">基本信息</h2></template
          >
          <el-descriptions
            class="srvf-facts"
            :column="narrow ? 1 : 2"
            :label-width="narrow ? 116 : 168"
            border
          >
            <el-descriptions-item label="场次">{{
              draft.session.name
            }}</el-descriptions-item>
            <el-descriptions-item label="活动时间（北京时间）"
              >{{ displayTime(draft.session.startAt) }} —
              {{ displayTime(draft.session.endAt) }}</el-descriptions-item
            >
            <el-descriptions-item
              v-if="draft.session.preparationStartAt"
              label="准备时间"
              >{{
                displayTime(draft.session.preparationStartAt)
              }}</el-descriptions-item
            >
            <el-descriptions-item
              :label="draft.isOnline ? '线上参与方式' : '地图标准地址'"
              >{{ draft.location }}</el-descriptions-item
            >
            <el-descriptions-item v-if="draftPoint(draft)" label="具体集合点">{{
              draftPoint(draft)
            }}</el-descriptions-item>
            <el-descriptions-item label="活动可见范围">{{
              activityVisibilityLabel(draft.instance.visibilityCode) ??
              "无法识别"
            }}</el-descriptions-item>
            <el-descriptions-item :span="narrow ? 1 : 2" label="地点可见范围">
              <div
                v-for="place in draft.places"
                :key="place.roleCode"
                class="place-access"
              >
                <span
                  >{{ roleLabels[place.roleCode] }} ·
                  {{
                    visibilityOptions.find(
                      v => v.value === place.visibilityCode
                    )?.label ?? "无法核实"
                  }}</span
                >
                <span v-if="placeDetail(place, draft.location)">{{
                  placeDetail(place, draft.location)
                }}</span>
                <details v-if="place.inline?.coordinate">
                  <summary>查看坐标</summary>
                  <span
                    >经度 {{ place.inline.coordinate.longitude }}，纬度
                    {{ place.inline.coordinate.latitude }}</span
                  >
                </details>
                <span
                  v-else-if="!draft.isOnline && place.roleCode === 'primary'"
                  >未选点</span
                >
              </div>
            </el-descriptions-item>
            <el-descriptions-item :span="narrow ? 1 : 2" label="活动说明"
              ><p class="whitespace-pre-wrap">
                {{ draft.instance.description || "未填写" }}
              </p></el-descriptions-item
            >
          </el-descriptions>
        </el-card>
        <el-card
          v-if="coverImageUrl || (canManageDraft && !reviewState.locked)"
          shadow="never"
          class="srvf-panel mb-3"
        >
          <template #header
            ><h2 class="srvf-section-title">活动封面</h2></template
          >
          <ActivityCover
            v-model:cover-url="coverImageUrl"
            :activity-id="id"
            :editable="canManageDraft && !reviewState.locked"
            managed
          />
        </el-card>
        <el-card v-if="visibleContent" shadow="never" class="srvf-panel mb-3">
          <template #header
            ><h2 class="srvf-section-title">详情正文</h2></template
          >
          <ActivityMarkdownView :activity-id="id" :content="visibleContent" />
        </el-card>
        <el-card shadow="never" class="srvf-panel mb-3">
          <template #header><h2 class="srvf-section-title">报名</h2></template>
          <el-descriptions
            class="srvf-facts"
            :column="narrow ? 1 : 2"
            :label-width="narrow ? 116 : 168"
            border
          >
            <el-descriptions-item label="报名方式">{{
              registrationIssue ? "报名设置待核对" : draftRegistration(draft)
            }}</el-descriptions-item>
            <el-descriptions-item label="名额">{{
              draft.session.capacity ?? "不限人数"
            }}</el-descriptions-item>
            <el-descriptions-item label="默认岗位"
              >{{ draft.position.name }} ·
              {{ draft.position.capacity ?? "不限" }} 人</el-descriptions-item
            >
            <el-descriptions-item label="队员等级限制">{{
              gradeLabel(draft.instance.gradeCodes)
            }}</el-descriptions-item>
            <el-descriptions-item label="性别限制">{{
              draft.instance.genderRequirementCode === "male"
                ? "仅男"
                : draft.instance.genderRequirementCode === "female"
                  ? "仅女"
                  : "不限"
            }}</el-descriptions-item>
            <el-descriptions-item label="报名截止（北京时间）">{{
              draft.instance.registrationDeadline
                ? displayTime(draft.instance.registrationDeadline)
                : "不限"
            }}</el-descriptions-item>
            <el-descriptions-item label="保险">{{
              draft.instance.requiresInsurance ? "需有保险" : "不要求"
            }}</el-descriptions-item
            ><el-descriptions-item :span="narrow ? 1 : 2" label="报名说明"
              ><p class="whitespace-pre-wrap">
                {{ draft.instance.registrationNotes || "未填写" }}
              </p></el-descriptions-item
            >
          </el-descriptions>
        </el-card>
        <el-card
          v-if="canManageDraft && !reviewState.locked"
          shadow="never"
          class="srvf-panel mb-3"
        >
          <template #header
            ><h2 class="srvf-section-title">报名表</h2></template
          >
          <ActivityRegistrationQuestions
            ref="registrationQuestions"
            :key="id"
            :activity-id="id"
            @saved="showRegistrationFormSaved"
          />
        </el-card>
        <el-card shadow="never" class="srvf-panel mb-3">
          <template #header
            ><h2 class="srvf-section-title">签到与考勤</h2></template
          >
          <el-descriptions
            class="srvf-facts"
            :column="narrow ? 1 : 2"
            :label-width="narrow ? 116 : 168"
            border
          >
            <el-descriptions-item label="签到时间（北京时间）"
              >{{ displayTime(draft.session.checkInOpenAt) }} —
              {{
                displayTime(draft.session.checkInCloseAt)
              }}</el-descriptions-item
            >
            <el-descriptions-item label="签退时间（北京时间）"
              >{{ displayTime(draft.session.checkOutOpenAt) }} —
              {{
                displayTime(draft.session.checkOutCloseAt)
              }}</el-descriptions-item
            >
            <el-descriptions-item label="定位签到"
              >{{ draft.instance.defaultLocationRequired ? "需要" : "不要求"
              }}<span
                v-if="
                  draft.instance.defaultLocationRequired &&
                  draft.instance.defaultCheckInRadiusMeters
                "
                >（距签到点
                {{ draft.instance.defaultCheckInRadiusMeters }} 米内）</span
              ></el-descriptions-item
            >
          </el-descriptions> </el-card
        ><el-card shadow="never" class="srvf-panel mb-3">
          <template #header><h2 class="srvf-section-title">收尾</h2></template>
          <el-descriptions
            class="srvf-facts"
            :column="narrow ? 1 : 2"
            :label-width="narrow ? 116 : 168"
            border
          >
            <el-descriptions-item v-if="draft.policies.length" label="已选政策"
              ><p
                v-for="policy in draft.policies"
                :key="`${policy.kind}:${policy.layerCode}`"
              >
                {{ policyLine(policy) }}
              </p></el-descriptions-item
            >
            <el-descriptions-item v-else label="工时与贡献"
              >按活动类型和考勤角色的默认规则计算</el-descriptions-item
            >
          </el-descriptions>
          <ActivitySetupLink
            v-if="canManageDraft && !reviewState.locked"
            :activity-id="id"
            class="mt-3"
          />
          <p v-if="!canSave && !awaitingReview" class="mt-3">
            仅发起人可在获权的组织内修改自己的草稿。审核中不能修改。{{
              draft.selectedTemplateVersionId
                ? "已选模板还需要处于启用状态。"
                : ""
            }}
          </p>
        </el-card>
      </template>
      <el-alert
        v-if="
          !editing &&
          !awaitingReview &&
          !reviewState.pending &&
          !registrationIssue
        "
        type="info"
        :closable="false"
        show-icon
        title="下一步"
        :description="nextStep"
        data-testid="simple-next-step"
      />
    </template>
  </div>
</template>

<style scoped>
.place-access {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
  align-items: baseline;
}

.place-access summary {
  color: var(--el-text-color-regular);
  cursor: pointer;
}

.place-access summary:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.draft-editor,
.draft-editor :deep(> .el-card__body) {
  overflow: visible;
}

.draft-save-bar,
.draft-edit-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.draft-save-bar {
  justify-content: space-between;
  padding-block: 12px;
  margin-bottom: 16px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.draft-save-bar p {
  margin-top: 4px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.draft-edit-buttons .el-button {
  margin: 0;
}

@media (width <= 640px) {
  .draft-edit-buttons .el-button {
    min-height: 44px;
  }
}
</style>
