<script setup lang="ts">
import EffectiveAction from "./components/EffectiveAction.vue";
import { useMediaQuery } from "@vueuse/core";
import {
  activityVisibilityLabel,
  gradeLabel,
  registrationModeOptions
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
import { hasPerms } from "@/utils/auth";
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
import ReviewSubmission from "./simple/review.vue";
import ReturnedReview from "./simple/returned-review.vue";
import { reviewDraft } from "./simple/review-state";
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
  fieldsFromDraft,
  matchesTarget,
  recoveryStore,
  policyLine,
  reviewLabel,
  placeLabel,
  roleLabels,
  saveBody,
  statusLabel,
  timeProblem,
  visibilityOptions,
  type DraftFields
} from "./simple/state";

defineOptions({ name: "SrvfSimpleActivityDraft" });
const narrow = useMediaQuery("(max-width: 1060px)");
const route = useRoute();
const router = useRouter();
const id = computed(() => String(route.params.id));
const draft = ref<AdminSimpleDraftResponseDto | null>(null);
const ownDraft = ref<ManagedChangeState>();
const planner = ref<InstanceType<typeof ManagedPlanning>>();
const planningSource = ref<ManagedChangeState>();
const addSessionOnOpen = ref(false);
const startEditing = ref(false);
const departmentDraft = ref<ActivityDetail>();
const canSetDepartmentMetric = ref(false);
const departmentMetrics = ref<InstanceType<typeof DepartmentMetrics>>();
const registrationQuestions =
  ref<InstanceType<typeof ActivityRegistrationQuestions>>();
const questionsPending = computed(
  () =>
    !!registrationQuestions.value?.busy || !!registrationQuestions.value?.dirty
);
const adjustOwnership = ref(false);
const legacySessions = ref<{ title: string; single: boolean }>();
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
const organizationName = ref("");
const creationOrganizationId = ref<string>();
const loading = ref(false);
const saving = ref(false);
const editing = ref(false);
const error = ref("");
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
const reviewState = ref({ busy: false, locked: false, pending: false });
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
const nextStep = computed(() => {
  const d = draft.value;
  if (!d) return "";
  if (d.review?.status === "pending")
    return "已提交审核，请等待审核结果。审核中不代表活动已发布。";
  if (d.statusCode === "published")
    return "活动已发布。请按现有参与和执行流程组织活动。";
  if (d.statusCode !== "draft")
    return "此活动已不在草稿阶段，请按当前活动状态处理。";
  if (d.review?.status === "returned")
    return "审核已退回。请先阅读上方退回意见，修改并保存草稿，再由本组织有发布权限的人发布。";
  if (!d.editable)
    return "当前草稿暂不可编辑。请核实审核状态和本人的修改权限。";
  return "保存后由本组织有发布权限的人核对并发布。";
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
  } catch {
    storageWarning.value = "本设备未能保存找回记录，请收藏此详情链接后再离开。";
  }
}
function showRegistrationFormSaved() {
  notice.value = "报名表已保存。";
  void load();
}

function returnToList() {
  const { q, statusCode, initiatedByMe, page, pageSize, phase } = route.query;
  return router.push({
    path: activityListPath,
    query: { q, statusCode, initiatedByMe, page, pageSize, phase }
  });
}

async function load(edit = false, ownershipOnly = false) {
  // 调整承办组织使用另一条读取路径。读取失败时仍可回到刚才核对过的本人草稿。
  const prior =
    ownershipOnly && !departmentDraft.value
      ? {
          draft: draft.value,
          own: ownDraft.value,
          planning: planningSource.value,
          org: organizationName.value,
          cover: coverImageUrl.value,
          content: visibleContent.value
        }
      : null;
  canSetDepartmentMetric.value = false;
  const round = ++generation;
  loading.value = true;
  error.value = "";
  reviewState.value = { busy: false, locked: false, pending: false };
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
    if (me.code !== 0 || !me.data.userId)
      throw new Error("暂时无法核对登录账号。");
    canReadDepartment.value = canReadAdminDraft(me.data.role);
    if (
      ownershipOnly &&
      (userId.value !== me.data.userId || !canReadDepartment.value)
    ) {
      if (userId.value !== me.data.userId) invalidateAccount();
      throw new Error("当前账号不能调整组织和类型。");
    }
    const managed = me.data.memberId
      ? await getManagedChangeState(id.value).catch(() => null)
      : null;
    if (round !== generation) return;
    const detail =
      managed?.code === 0 && managed.data.activity.id === id.value
        ? managed.data
        : null;
    const mine =
      !!me.data.memberId && detail?.initiator?.id === me.data.memberId;
    if (ownershipOnly && (!mine || detail?.publishReview.status === "pending"))
      throw new Error("草稿状态已改变，请重新读取。");
    const legacy =
      mine &&
      !!detail &&
      canReadDepartment.value &&
      useLegacyDraftEditor(detail);
    // 本人草稿接口独立鉴权。管理详情暂不可读时，仍优先走带草稿版本核对的编辑方式。
    const simple =
      !detail && edit && me.data.memberId
        ? await getSimpleDraft(id.value).catch(() => null)
        : null;
    if (round !== generation) return;
    if (
      simple?.code !== 0 &&
      canReadDepartment.value &&
      (!mine || ownershipOnly || legacy) &&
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
        detail?.publishReview.status === "pending" ||
        !departmentEditAllowed(
          me.data.memberId,
          a.initiatorMemberId,
          ownershipOnly ? "ownership" : legacy ? "legacy" : "department"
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
        !mine && canReadDepartment.value && hasPerms("activity.update.record");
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
          legacySessions.value = { title: detail.activity.title, single };
          return;
        }
      }
    }
    const result =
      simple ??
      (await getSimpleDraft(id.value).catch((cause: unknown) => {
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
      }));
    if (round !== generation || !result) return;
    userId.value = me.data.userId;
    accountInvalid.value = false;
    if (result.code !== 0) throw new Error("未能读取有效草稿，请重试。");
    draft.value = reviewDraft(result.data, id.value);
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
    if (round === generation && prior && !accountInvalid.value) {
      draft.value = prior.draft;
      ownDraft.value = prior.own;
      planningSource.value = prior.planning;
      organizationName.value = prior.org;
      coverImageUrl.value = prior.cover;
      visibleContent.value = prior.content;
    }
    if (round === generation)
      error.value = bizErrorMessage(
        e,
        "暂时无法打开本人草稿，请重试或联系管理员"
      );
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
  notice.value = "成果要求已保存，发起人可以回到草稿核对并提交审核。";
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
    const problem = timeProblem(
      fields.startAt,
      fields.endAt,
      fields.registrationDeadline
    );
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

async function confirmLeave() {
  if (registrationQuestions.value?.busy || departmentMetrics.value?.busy)
    return false;
  if (planner.value && !(await planner.value.confirmLeave())) return false;
  if (saving.value || checking.value || reviewState.value.busy) return false;
  if (reviewState.value.pending) {
    try {
      await ElMessageBox.confirm(
        "还有一笔提审需要核对。可回到本标签页继续确认；关闭标签页可能丢失恢复记录。确定离开？",
        "离开活动详情",
        {
          confirmButtonText: "离开，稍后核对",
          cancelButtonText: "留在此页",
          type: "warning"
        }
      );
      return true;
    } catch {
      return false;
    }
  }
  if (!dirty.value && !uncertainTarget.value && !questionsPending.value)
    return true;
  try {
    await ElMessageBox.confirm(
      uncertainTarget.value
        ? "保存结果尚未确认，离开后可用此详情链接重新读取。确定离开？"
        : "尚有未保存的修改，确定放弃并离开编辑？",
      "离开编辑",
      {
        confirmButtonText: "放弃本次编辑",
        cancelButtonText: "继续编辑",
        type: "warning"
      }
    );
    return true;
  } catch {
    return false;
  }
}
async function cancelEdit() {
  if (await confirmLeave()) await load();
}

async function verifyAccount() {
  const { data } = await getAdminMe();
  if (data.userId !== userId.value) {
    accountInvalid.value = true;
    draft.value = null;
    editing.value = false;
    throw new Error("账号已改变");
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
  error.value = timeProblem(
    fields.startAt,
    fields.endAt,
    fields.registrationDeadline
  );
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
    notice.value = "草稿已保存，请核对下方场次和下一步。";
    void getManagedChangeState(id.value)
      .then(({ data: state }) => {
        if (
          round !== generation ||
          accountInvalid.value ||
          state.activity?.id !== id.value
        )
          return;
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
        "当前账号不能凭创建权限保存这份草稿。接手他人的草稿需要修改权限，本次输入已保留。";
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
  if (!latest.value || !(await confirmLeave())) return;
  draft.value = latest.value;
  editing.value = false;
  latest.value = null;
  uncertainTarget.value = null;
  conflict.value = false;
  error.value = "";
  notice.value = "已采用刚读取的当前版本，可重新编辑。";
}

function invalidateAccount() {
  generation++;
  legacySessions.value = undefined;
  accountInvalid.value = true;
  draft.value = null;
  departmentDraft.value = undefined;
  planningSource.value = undefined;
  addSessionOnOpen.value = false;
  startEditing.value = false;
  ownDraft.value = undefined;
  latest.value = null;
  editing.value = false;
  error.value = "登录信息已改变，请重新加载草稿";
}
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
  <div class="m-3 md:m-6" data-testid="simple-draft">
    <SrvfDetailShell
      :loading="loading"
      :found="!!draft || !!departmentDraft || !!ownDraft || !!legacySessions"
      not-found-text="暂时无法打开此草稿，请重试或联系管理员核实本人资格"
      back-text="返回活动列表"
      compact
      wrap
      @back="returnToList()"
    >
      <template #title
        ><h1 class="srvf-page-title">
          {{
            departmentDraft || editing
              ? "编辑活动"
              : draft?.title ||
                ownDraft?.activity.title ||
                legacySessions?.title
          }}
        </h1>
        <el-tag
          :type="draft?.statusCode === 'published' ? 'success' : 'info'"
          >{{ statusLabel(draft?.statusCode ?? "draft") }}</el-tag
        ></template
      >
      <template #actions
        ><el-button
          v-if="!editing && canSave"
          type="primary"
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
          v-if="!editing && !ownDraft && !departmentDraft"
          :disabled="loading || reviewState.locked || questionsPending"
          @click="load()"
          >刷新状态</el-button
        ></template
      >
      <template #overview>
        <template v-if="draft">
          <el-descriptions
            border
            class="srvf-facts mt-3"
            :label-width="116"
            :column="narrow ? 1 : 2"
          >
            <el-descriptions-item label="承办组织">{{
              organizationName || "承办组织名称暂不可用"
            }}</el-descriptions-item>
            <el-descriptions-item label="发布审核">{{
              reviewLabel(draft.review)
            }}</el-descriptions-item>
          </el-descriptions>
        </template>
        <template v-else-if="legacySessions && !accountInvalid">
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
      <EffectiveAction
        v-if="
          !accountInvalid &&
          !reviewState.pending &&
          draft.review?.status !== 'pending'
        "
        :id="id"
        :version="draft.statusCode + draft.review?.status"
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
        @done="load()"
      />
      <PublishedBodyChange
        v-if="draft.statusCode === 'published' && !accountInvalid"
        :activity-id="id"
      />
      <ReturnedReview
        v-if="draft.review?.status === 'returned'"
        :draft="draft"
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
        @edit="beginEdit"
        @identity-invalid="invalidateAccount"
      />
      <el-card v-if="editing" shadow="never" class="srvf-panel mb-3">
        <h2 class="srvf-section-title mb-4!">编辑活动</h2>
        <el-form
          ref="formRef"
          :model="fields"
          :rules="rules"
          label-position="top"
          :disabled="saving || checking || !!uncertainTarget"
        >
          <ActivityDraftFields
            :model-value="fields"
            :activity-id="id"
            simple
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
                {{ reviewLabel(latest.review) }}</el-descriptions-item
              >
            </el-descriptions>
            <el-button class="mt-3" @click="useLatest"
              >放弃本次编辑，采用当前版本</el-button
            >
          </el-card>
        </div>
        <div class="flex flex-wrap gap-2">
          <el-button
            type="primary"
            :loading="saving"
            :disabled="
              checking ||
              conflict ||
              !!uncertainTarget ||
              !canSave ||
              reviewState.locked
            "
            @click="submit"
            >保存草稿</el-button
          >
          <el-button :disabled="saving || checking" @click="cancelEdit"
            >取消编辑并重新读取</el-button
          >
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
            <el-descriptions-item
              v-if="draft.locationSupplement && !draft.isOnline"
              label="具体集合点"
              >{{ draft.locationSupplement }}</el-descriptions-item
            >
            <el-descriptions-item label="活动可见范围">{{
              activityVisibilityLabel(draft.instance.visibilityCode) ??
              "无法识别"
            }}</el-descriptions-item>
            <el-descriptions-item
              :span="narrow ? 1 : 2"
              label="地点安排（地址及可见范围）"
              ><p v-for="place in draft.places" :key="place.roleCode">
                {{ roleLabels[place.roleCode] }}：{{ placeLabel(place.inline) }}
                ·
                {{
                  visibilityOptions.find(v => v.value === place.visibilityCode)
                    ?.label
                }}<span v-if="place.inline?.coordinate"
                  >（{{ place.inline.coordinate.longitude }},
                  {{ place.inline.coordinate.latitude }}）</span
                ><span
                  v-else-if="!draft.isOnline && place.roleCode === 'primary'"
                  >（未选点）</span
                >
              </p></el-descriptions-item
            >
            <el-descriptions-item :span="narrow ? 1 : 2" label="活动说明"
              ><p class="whitespace-pre-wrap">
                {{ draft.instance.description || "未填写" }}
              </p></el-descriptions-item
            >
          </el-descriptions>
        </el-card>
        <el-card
          v-if="coverImageUrl || canManageDraft"
          shadow="never"
          class="srvf-panel mb-3"
        >
          <template #header
            ><h2 class="srvf-section-title">活动封面</h2></template
          >
          <ActivityCover
            :activity-id="id"
            :cover-url="coverImageUrl"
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
            <el-descriptions-item label="录取方式"
              >先到先得，满额后可以候补</el-descriptions-item
            >
            <el-descriptions-item label="名额">{{
              draft.session.capacity ?? "不限人数"
            }}</el-descriptions-item>
            <el-descriptions-item label="默认岗位"
              >{{ draft.position.name }} ·
              {{ draft.position.capacity ?? "不限" }} 人</el-descriptions-item
            >
            <el-descriptions-item label="报名方式">{{
              registrationModeOptions.find(
                option => option.value === draft.instance.registrationModeCode
              )?.label ?? "暂未设置"
            }}</el-descriptions-item>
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
          <p v-if="!canSave" class="mt-3">
            发起人可凭原组织的创建权限保存自己创建的草稿。接手他人的草稿需要修改权限。审核中不能修改。{{
              draft.selectedTemplateVersionId
                ? "已选模板还需要处于启用状态。"
                : ""
            }}
          </p>
        </el-card>
      </template>
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="下一步"
        :description="nextStep"
        data-testid="simple-next-step"
      />
      <ReviewSubmission
        :key="`${id}:${userId}`"
        :draft="draft"
        :user-id="userId"
        :organization-name="organizationName"
        :editing="editing"
        :disabled="
          loading ||
          saving ||
          checking ||
          !!uncertainTarget ||
          conflict ||
          questionsPending
        "
        :account-invalid="accountInvalid"
        @updated="draft = $event"
        @identity-invalid="invalidateAccount"
        @state="reviewState = $event"
      />
    </template>
  </div>
</template>
