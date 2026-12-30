<script setup lang="ts">
import { ElMessageBox } from "element-plus";
import { getMyGlobalPermissions } from "@/api/srvf-authz";
import { uploadAttachment } from "@/api/srvf-attachment";
import { draftGallery } from "./draft-gallery";
import {
  getActivity,
  setActivityGallery,
  setActivityCover
} from "@/api/srvf-activity";
import { canSetCover, draftCover } from "./draft-cover";
import {
  createDirectActivity,
  getActivityTypes,
  type ActivityOption
} from "@/api/srvf-activity-templates";
import { distinctOptions, templateLabel } from "../templates/model";
import { openTemplateManager } from "../templates/open";
import ActivityMarkdownEditor from "../components/ActivityMarkdownEditor.vue";
import {
  computed,
  nextTick,
  onMounted,
  onBeforeUnmount,
  reactive,
  ref,
  watch
} from "vue";
import type { FormInstance, FormRules } from "element-plus";
import ActivityParticipation from "../components/ActivityParticipation.vue";
import ActivityInstanceSettings from "../components/ActivityInstanceSettings.vue";
import ActivityLocationField from "../components/ActivityLocationField.vue";
import {
  locationError,
  lastOrganization,
  defaultActivityTime,
  resolveOrganization,
  rememberOrganization
} from "../utils/activity-defaults";
import type { LocationSelection } from "../components/participation-settings";
import ReCol from "@/components/ReCol";
import type { AdminSimplePlaceCoordinateDto } from "@/api/srvf-simple-activity";
import type {
  ActivityRegistrationMode,
  ActivityVisibility
} from "@/api/srvf-activity";
import { hasPerms, recentSessionEpoch } from "@/utils/auth";
import { creationAccess, CreationAccessError } from "./create-access";
import {
  type RecoveryMode,
  creationJournal,
  mayRemoveCreation,
  definitelyRejected,
  newCreationKey,
  verifiedReceipt
} from "./create-recovery";
import RecoveryPanel from "./recovery-panel.vue";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  createSimpleActivity,
  getManagedActivityReviewContext,
  getSimpleTemplates,
  type AdminSimpleOrganizationOptionDto,
  type AdminSimpleTemplateVersionOptionDto
} from "@/api/srvf-simple-activity";
import {
  asMarkdownContent,
  templateSettings,
  templateParticipation,
  participationProblem,
  templateHasOverrides,
  beijingIso,
  beijingInput,
  recoveryStore,
  timeProblem,
  type PendingCreate
} from "./state";

const props = defineProps<{
  userId: string;
  memberId: string;
  second: boolean;
}>();
const ownerId = props.userId;
const memberId = props.memberId;
const organizationKey = `srvf:activity-org:${ownerId}`;
const emit = defineEmits<{
  created: [id: string];
  cancel: [];
  drafts: [];
  switchRecord: [event: MouseEvent];
  later: [];
  layout: [compact: boolean];
}>();
const access = creationAccess(ownerId, memberId, recentSessionEpoch.value);
const store = recoveryStore(
  localStorage,
  sessionStorage,
  location.origin,
  ownerId
);
const formRef = ref<FormInstance>();
const createRoot = ref<HTMLElement>();
const busy = ref(false);
const loadingTemplates = ref(false);
const organizations = ref<AdminSimpleOrganizationOptionDto[]>([]);
const templates = ref<AdminSimpleTemplateVersionOptionDto[]>([]);
const templateError = ref("");
const error = ref("");
const accountInvalid = ref(false);
const mode = ref<"editing" | RecoveryMode>("checking");
const panel = ref<InstanceType<typeof RecoveryPanel>>();
const interrupted = ref(false);
const localInput = ref(false);
const checkedAccess = ref(false);
const hasRecord = ref(false);
const hasOther = ref(false);
const attemptedAt = ref<number>();
const alternate = computed(() => {
  if (
    !checkedAccess.value ||
    accountInvalid.value ||
    busy.value ||
    mode.value === "invalid" ||
    mode.value === "checking"
  )
    return "";
  if (hasOther.value) return props.second ? "查看记录一" : "查看记录二";
  return hasRecord.value ? "另建活动" : "";
});
const recordName = computed(() => {
  if (!hasOther.value || !alternate.value) return "";
  const label = props.second ? "记录二" : "记录一";
  if (!attemptedAt.value || !interrupted.value) return label;
  const time = beijingInput(new Date(attemptedAt.value).toISOString())
    .slice(5, 19)
    .replace("T", " ");
  return label + " · " + time + " 尝试创建（北京时间）";
});
const outcome = ref<HTMLElement>();
const recordIntro = ref<HTMLElement>();
const compact = computed(() => mode.value !== "editing");
const dirty = ref(false);
const inputProblem = ref(false);
const hasPictures = computed(
  () => !!coverFile.value || gallery.value.length > 0
);
const picturesMissing = ref(false);
const canResumePictures = ref(false);
let key = newCreationKey();
let generation = 0;
let initialized = false;

const saveGallery = draftGallery();
const gallery = ref<{ file: File; url: string }[]>([]);
const galleryError = ref("");
const galleryCount = ref(0);
let createdHere = "";
let bindingUnknown = false;
const coverInput = ref<HTMLInputElement>();
const galleryInput = ref<HTMLInputElement>();
function pickReplacement(index: number) {
  document.getElementById(`gallery-${index}`)?.click();
}
function removePhoto(index: number) {
  if (busy.value) return;
  const [photo] = gallery.value.splice(index, 1);
  if (photo) URL.revokeObjectURL(photo.url);
  galleryError.value = "";
}
function selectPhotos(event: Event, index?: number) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  if (!files.length || busy.value || accountInvalid.value) return;
  if (
    files.some(
      file =>
        !file.size ||
        !["image/jpeg", "image/png", "image/gif", "image/webp"].includes(
          file.type
        )
    )
  ) {
    galleryError.value = "请选择非空的 JPEG、PNG、GIF 或 WebP 图片。";
    return;
  }
  if (index === undefined && files.length + gallery.value.length > 20) {
    galleryError.value = "相册最多 20 张，请减少选择。";
    return;
  }
  galleryError.value = "";
  const photos = files.map(file => ({ file, url: URL.createObjectURL(file) }));
  if (index === undefined) gallery.value.push(...photos);
  else {
    removePhoto(index);
    gallery.value.splice(index, 0, photos[0]);
  }
}
const cover = draftCover();
const coverFile = ref<File>();
const coverUrl = ref("");
const coverAllowed = ref(false);
let active = true;
function selectCover(file?: File) {
  if (
    file &&
    (!file.size ||
      !["image/jpeg", "image/png", "image/gif", "image/webp"].includes(
        file.type
      ))
  ) {
    error.value = "请选择非空的 JPEG、PNG、GIF 或 WebP 图片。";
    return;
  }
  if (coverUrl.value) URL.revokeObjectURL(coverUrl.value);
  coverUrl.value = file ? URL.createObjectURL(file) : "";
  coverFile.value = file;
  cover.clear();
}
function pickCover(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (file && !busy.value && !accountInvalid.value) selectCover(file);
}
async function checkCoverAccess() {
  try {
    const result = await getMyGlobalPermissions();
    return (
      active &&
      !accountInvalid.value &&
      result.code === 0 &&
      canSetCover(result.data.permissions)
    );
  } catch {
    return false;
  }
}
const page = ref(1);
const total = ref(0);
const useTemplate = ref(false);
const activityTypes = ref<ActivityOption[]>([]);
const typeError = ref("");
const loadingTypes = ref(false);
async function loadTypes() {
  typeError.value = "";
  loadingTypes.value = true;
  try {
    activityTypes.value = distinctOptions((await getActivityTypes()).data);
    if (!activityTypes.value.length)
      typeError.value = "还没有启用的活动类型，请联系管理员。";
  } catch (e) {
    typeError.value = bizErrorMessage(e, "读取活动类型失败");
  } finally {
    loadingTypes.value = false;
  }
}
const directSettings = reactive({
  gradeCodes: [] as string[],
  genderRequirementCode: undefined as string | null | undefined,
  requiresInsurance: false,
  registrationModeCode: "open_apply" as ActivityRegistrationMode,
  visibilityCode: "internal" as ActivityVisibility,
  defaultLocationRequired: false,
  defaultCheckInRadiusMeters: undefined as number | null | undefined
});
const fields = reactive({
  activityTypeCode: "",
  capacity: undefined as number | undefined,
  organizationId: "",
  templateVersionId: "",
  title: "",
  ...defaultActivityTime(),
  location: "",
  isOnline: false,
  locationSupplement: "",
  coordinate: undefined as AdminSimplePlaceCoordinateDto | undefined,
  registrationDeadline: "",
  description: "",
  registrationNotes: "",
  content: "",
  ...templateSettings()
});
function changeMode(online: boolean) {
  fields.isOnline = online;
  fields.coordinate = undefined;
  fields.location = "";
  fields.locationSupplement = "";
  fields.defaultLocationRequired = online ? false : undefined;
  fields.defaultCheckInRadiusMeters = undefined;
  formRef.value?.clearValidate("location");
  directSettings.defaultLocationRequired = false;
  directSettings.defaultCheckInRadiusMeters = undefined;
}
const settings = computed(() => (useTemplate.value ? fields : directSettings));
function manageTemplates() {
  openTemplateManager(ownerId, () => {
    if (
      !accountInvalid.value &&
      mode.value === "editing" &&
      useTemplate.value &&
      fields.organizationId
    )
      void loadTemplates(1);
  });
}
function clearTemplateOptions() {
  templateRequest++;
  templates.value = [];
  loadingTemplates.value = false;
  templateError.value = "";
  total.value = 0;
}
function keepRestrictions() {
  const source = useTemplate.value ? directSettings : fields;
  const target = useTemplate.value ? fields : directSettings;
  if (
    source.visibilityCode === "invitation" ||
    target.visibilityCode === "invitation"
  ) {
    target.visibilityCode = "invitation";
    target.registrationModeCode = "invitation_only";
  } else {
    if (source.visibilityCode === "department")
      target.visibilityCode = "department";
    if (source.registrationModeCode === "invitation_only")
      target.registrationModeCode = "invitation_only";
  }
}
function changeOrganization() {
  const wasTemplate = useTemplate.value;
  useTemplate.value = false;
  if (wasTemplate) keepRestrictions();
  clearTemplateOptions();
  page.value = 1;
  fields.templateVersionId = "";
  resetTemplateSettings();
}
function changeCreationMethod() {
  keepRestrictions();
  if (useTemplate.value)
    void loadTemplates(page.value, !!fields.templateVersionId);
  else clearTemplateOptions();
}
function selectLocation(value: LocationSelection) {
  if (fields.isOnline || mode.value !== "editing") return;
  formRef.value?.clearValidate("location");
  fields.location = value.address;
  fields.coordinate = {
    longitude: value.longitude,
    latitude: value.latitude,
    coordinateSystemCode: value.coordinateSystem
  };
}
const canCreate = computed(() => hasPerms("activity.create.record"));
const more = ref(false);
const chosen = computed(() =>
  templates.value.find(t => t.id === fields.templateVersionId)
);
function resetTemplateSettings() {
  if (mode.value === "editing")
    Object.assign(
      fields,
      templateSettings(chosen.value?.visibilityCode),
      templateParticipation(chosen.value?.visibilityCode, fields)
    );
}
const templateOverrides = computed(() =>
  templateHasOverrides(fields, chosen.value?.visibilityCode)
);
const required = (message: string) => [
  { required: true, message, trigger: "change" }
];
const rules: FormRules = {
  organizationId: required("请选择承办组织"),
  templateVersionId: required("请选择常用模板"),
  activityTypeCode: required("请选择活动类型"),
  title: [
    {
      required: true,
      whitespace: true,
      message: "请填写活动标题",
      trigger: "blur"
    }
  ],
  startAt: required("请选择开始时间"),
  endAt: required("请选择结束时间"),
  location: [
    {
      required: true,
      validator: (_rule, _value, done) => {
        const problem = locationError(
          fields.isOnline,
          fields.location,
          fields.coordinate
        );
        done(problem ? new Error(problem) : undefined);
      },
      trigger: "change"
    }
  ]
};

let templateRequest = 0;
async function loadTemplates(nextPage = 1, preserve = false) {
  const request = ++templateRequest;
  templates.value = [];
  if (!preserve) {
    fields.templateVersionId = "";
    resetTemplateSettings();
  }
  total.value = 0;
  page.value = nextPage;
  templateError.value = "";
  loadingTemplates.value = false;
  if (!fields.organizationId || !useTemplate.value) return;
  loadingTemplates.value = true;
  try {
    const { data } = await getSimpleTemplates(fields.organizationId, nextPage);
    if (request !== templateRequest) return;
    templates.value = data.items;
    total.value = data.total;
    if (!preserve && !data.items.length && nextPage > 1)
      return loadTemplates(1);
    if (
      preserve &&
      useTemplate.value &&
      fields.templateVersionId &&
      !chosen.value
    ) {
      fields.templateVersionId = "";
      error.value = "上次选择的模板版本不在当前列表中，请重新选择。";
    }
  } catch (e) {
    if (request === templateRequest) {
      templateError.value = bizErrorMessage(
        e,
        "暂时无法读取模板，仍可直接创建活动"
      );
    }
  } finally {
    if (request === templateRequest) loadingTemplates.value = false;
  }
}

async function retryTemplates(event: MouseEvent) {
  const field = (event.currentTarget as HTMLElement).closest<HTMLElement>(
    ".template-field"
  );
  // 重试按钮随加载状态卸载。先把焦点留在模板栏，只有用户还在此处时才移交给结果。
  field?.focus({ preventScroll: true });
  const loading = loadTemplates(page.value, !!fields.templateVersionId);
  const request = templateRequest;
  await loading;
  await nextTick();
  if (
    request === templateRequest &&
    field?.isConnected &&
    document.activeElement === field
  )
    field
      .querySelector<HTMLElement>(
        '[role="combobox"], button:not(:disabled), [role="status"]'
      )
      ?.focus();
}

function snapshot() {
  return {
    fields: { ...fields },
    directSettings: { ...directSettings },
    useTemplate: useTemplate.value,
    page: page.value,
    more: more.value,
    pictures: hasPictures.value || picturesMissing.value
  };
}
const journal = creationJournal<ReturnType<typeof snapshot>>(
  localStorage,
  sessionStorage,
  ownerId,
  memberId,
  props.second
);
function persist() {
  try {
    journal.writeInput(key, snapshot());
    inputProblem.value = false;
    return true;
  } catch {
    inputProblem.value = true;
    return false;
  }
}
let baseline = "";
const values = () => JSON.stringify([fields, directSettings]);
watch(
  [fields, directSettings, useTemplate, hasPictures],
  () => {
    if (mode.value !== "editing" || busy.value || !active) return;
    error.value = "";
    if (!dirty.value && !hasPictures.value && values() === baseline) return;
    dirty.value = true;
    persist();
  },
  { deep: true, flush: "sync" }
);

function current(round: number) {
  if (!active || round !== generation || accountInvalid.value) return false;
  if (!access.current()) {
    invalidate();
    return false;
  }
  return true;
}
function invalidate() {
  generation++;
  accountInvalid.value = true;
  mode.value = "invalid";
  error.value = "登录信息已改变。请关闭窗口并刷新页面，按当前身份继续。";
  releasePictures();
}
function failAccess(reason: unknown) {
  checkedAccess.value =
    reason instanceof CreationAccessError && reason.otherOrganizations;
  if (reason instanceof CreationAccessError && reason.changed) {
    invalidate();
    return;
  }
  const status = (reason as { response?: { status?: number } })?.response
    ?.status;
  mode.value = "failed";
  error.value =
    reason instanceof CreationAccessError
      ? reason.message
      : status === 403
        ? "当前账号不能发起活动。请联系管理员核对队员身份和组织权限。"
        : "暂时无法核对你的身份和可发起的组织。请检查网络后重试，本次核对不会创建活动。";
}

async function open() {
  if (accountInvalid.value || !active) return;
  const round = ++generation;
  mode.value = "checking";
  checkedAccess.value = false;
  error.value = "";
  let record;
  try {
    record = journal.read();
    interrupted.value = record?.kind === "pending";
    localInput.value = record?.kind === "input";
    attemptedAt.value =
      record?.kind === "pending" ? record.attemptedAt : undefined;
    hasRecord.value = !!record;
    hasOther.value = journal.hasOther() || (props.second && !!store.pending());
  } catch {
    mode.value = "invalid";
    error.value =
      "无法读取本标签页的创建记录。请先到我的草稿核对，保留此标签页。";
    return;
  }
  try {
    const org =
      record?.kind === "input"
        ? record.input.fields.organizationId
        : record?.kind === "pending"
          ? record.body.organizationId
          : undefined;
    const allowed = await access.verify(org);
    if (!current(round)) return;
    organizations.value = allowed;
    checkedAccess.value = true;
    // 跨标签页的发送或回执可能早于这次身份核对完成。
    record = journal.read();
    if (!record && !props.second && store.pending()) {
      hasRecord.value = true;
      // 旧版只有账号，没有提交时的队员绑定。不要补认或重放。
      mode.value = "legacy";
      return;
    }
    if (record && record.kind !== "input") {
      key = record.key;
      interrupted.value = record.kind === "pending";
      if (record.kind === "elsewhere" && record.uncertain)
        error.value =
          "无法核实这个标签页的旧副本是否已提交。请到我的草稿核对。";
      mode.value = record.kind;
      return;
    }
    if (!initialized) {
      if (record) {
        key = record.key;
        const saved = record.input;
        Object.assign(fields, saved.fields);
        Object.assign(directSettings, saved.directSettings);
        useTemplate.value = saved.useTemplate;
        more.value = saved.more;
        picturesMissing.value = saved.pictures;
        dirty.value = true;
      } else {
        fields.organizationId = resolveOrganization(
          allowed,
          "",
          hasOther.value ? "" : lastOrganization(organizationKey)
        );
      }
      baseline = values();
      initialized = true;
      if (useTemplate.value)
        void loadTemplates(record?.input.page ?? 1, !!record);
      void loadTypes();
    }
    void checkCoverAccess().then(allowed => {
      if (current(round)) coverAllowed.value = allowed;
    });
    mode.value = "editing";
    void focusStatus();
  } catch (cause) {
    if (current(round)) failAccess(cause);
  }
}

async function validate() {
  if (!(await formRef.value?.validate().catch(() => false))) {
    return false;
  }
  const problem =
    participationProblem(settings.value) ||
    timeProblem(fields.startAt, fields.endAt, fields.registrationDeadline);
  if (problem) {
    error.value = problem;
    if (fields.registrationDeadline) more.value = true;
    return false;
  }
  if (
    useTemplate.value
      ? !chosen.value
      : !activityTypes.value.some(t => t.code === fields.activityTypeCode)
  ) {
    error.value = useTemplate.value
      ? "请重新选择可用的模板"
      : "请选择可用的活动类型";
    return false;
  }
  if (
    !organizations.value.some(o => o.organizationId === fields.organizationId)
  ) {
    error.value = "请重新选择可发起活动的组织";
    return false;
  }

  return true;
}
function command() {
  const defaults = settings.value;
  const instance = {
    ...(!useTemplate.value ? { capacity: fields.capacity ?? null } : {}),
    ...(fields.registrationDeadline
      ? {
          registrationDeadline: beijingIso(fields.registrationDeadline)
        }
      : {}),
    ...(fields.description ? { description: fields.description } : {}),
    ...(fields.registrationNotes
      ? { registrationNotes: fields.registrationNotes }
      : {}),
    ...(fields.content ? { content: asMarkdownContent(fields.content) } : {}),
    genderRequirementCode: defaults.genderRequirementCode,
    gradeCodes: defaults.gradeCodes,
    requiresInsurance: defaults.requiresInsurance,
    registrationModeCode: defaults.registrationModeCode,
    visibilityCode: defaults.visibilityCode,
    defaultLocationRequired: fields.isOnline
      ? false
      : defaults.defaultLocationRequired,
    defaultCheckInRadiusMeters:
      fields.isOnline || defaults.defaultLocationRequired === false
        ? undefined
        : defaults.defaultCheckInRadiusMeters
  };
  const record: PendingCreate = {
    body: {
      title: fields.title.trim(),
      organizationId: fields.organizationId,
      ...(useTemplate.value
        ? { templateVersionId: fields.templateVersionId }
        : { activityTypeCode: fields.activityTypeCode }),
      operationKey: key,
      startAt: beijingIso(fields.startAt),
      endAt: beijingIso(fields.endAt),
      location: fields.location.trim(),
      isOnline: fields.isOnline,
      defaultPlaceVisibilityCode: "public" as const,
      ...(Object.values(instance).some(value => value !== undefined)
        ? { instance }
        : {}),
      ...(!fields.isOnline && fields.coordinate
        ? {
            places: [
              {
                roleCode: "primary",
                visibilityCode: "public" as const,
                inline: {
                  name: fields.location.trim(),
                  addressText: fields.location.trim(),
                  instruction: fields.locationSupplement.trim() || undefined,
                  coordinate: fields.coordinate,
                  checkInEligible: defaults.defaultLocationRequired === true,
                  ...(defaults.defaultLocationRequired === true &&
                  typeof defaults.defaultCheckInRadiusMeters === "number"
                    ? { radiusMeters: defaults.defaultCheckInRadiusMeters }
                    : {})
                }
              }
            ]
          }
        : {})
    }
  };
  return record.body;
}

function releasePictures() {
  gallery.value.forEach(photo => URL.revokeObjectURL(photo.url));
  gallery.value = [];
  selectCover();
  canResumePictures.value = false;
}
async function savePictures(id: string, round: number) {
  const stillHere = () => current(round) && mode.value === "saved";
  const verifyPictures = async () => {
    canResumePictures.value = false;
    if (!stillHere()) throw Error();
    const { code, data } = await getManagedActivityReviewContext(id);
    if (
      code !== 0 ||
      data?.activity?.id !== id ||
      data.activity.statusCode !== "draft" ||
      data.initiator?.id !== memberId ||
      data.publishReview?.status === "pending" ||
      !(await checkCoverAccess())
    )
      throw Error();
    await access.verify(data.activity.organizationId);
    if (!stillHere()) throw Error();
    canResumePictures.value = true;
  };
  async function pictureFailure(
    reason: unknown,
    name: string,
    message: string
  ) {
    canResumePictures.value = false;
    if (!stillHere()) return false;
    const status = (reason as { response?: { status?: number } })?.response
      ?.status;
    if (status !== 401 && status !== 403 && status !== 404 && !bindingUnknown) {
      try {
        await verifyPictures();
        error.value = message;
        return false;
      } catch {
        // 未核实当前发起人及图片权限，不能把原图重新挂载到页面。
      }
    }
    if (stillHere())
      error.value =
        name + "保存未确认。请打开活动核对，未保存的图片需重新选择。";
    return false;
  }
  const upload = async (activity: string, file: File) => {
    await verifyPictures();
    return uploadAttachment("activity", activity, file);
  };
  if (gallery.value.length) {
    const owner = id;

    galleryCount.value = 0;
    try {
      await verifyPictures();
      const verifyEmpty = async () => {
        const { code, data } = await getActivity(owner);
        // An empty signed URL list alone is inconclusive when signing fails.
        return stillHere() &&
          !bindingUnknown &&
          owner === createdHere &&
          code === 0 &&
          data.id === owner &&
          data.statusCode === "draft" &&
          Array.isArray(data.galleryImageUrls) &&
          !data.galleryImageUrls.length &&
          Number.isFinite(Date.parse(data.createdAt)) &&
          data.updatedAt === data.createdAt
          ? data.updatedAt
          : undefined;
      };
      if (bindingUnknown || !(await verifyEmpty())) {
        canResumePictures.value = false;
        error.value =
          "相册状态无法确认。为避免覆盖，请先核对原草稿，不要重复创建。";
        return false;
      }
      await saveGallery(
        owner,
        gallery.value.map(item => item.file),
        upload,
        async (activity, ids) => {
          await verifyPictures();
          const expectedUpdatedAt = await verifyEmpty();
          if (!expectedUpdatedAt || !stillHere()) throw Error();
          bindingUnknown = true;
          const result = await setActivityGallery(
            activity,
            ids,
            expectedUpdatedAt
          );
          if (result.code !== 0 || result.data.id !== owner || !stillHere())
            throw Error();
          bindingUnknown = false;
          return result;
        },
        stillHere,
        count => {
          galleryCount.value = count;
        }
      );
      gallery.value.forEach(photo => URL.revokeObjectURL(photo.url));
      gallery.value = [];
    } catch (cause) {
      return pictureFailure(
        cause,
        "相册",
        `相册有 ${galleryCount.value} 张附件已确认，相册保存未确认。请核对后重试，不用重新创建。`
      );
    }
  }
  if (coverFile.value) {
    try {
      await cover.save(
        id,
        coverFile.value,
        upload,
        async (owner, attachment) => {
          await verifyPictures();
          return setActivityCover(owner, attachment);
        },
        stillHere
      );
      selectCover();
    } catch (cause) {
      return pictureFailure(
        cause,
        "封面",
        "封面未确认。可重试、更换图片，或移除选择后进入原草稿。"
      );
    }
  }

  return true;
}

async function enterSaved(id: string, round: number, photos: boolean) {
  if (!current(round)) return;
  mode.value = "saved";
  if (photos && hasPictures.value && !(await savePictures(id, round))) return;
  if (current(round)) emit("created", id);
}

async function write(round: number, retry: boolean) {
  const original = journal.read();
  if (original?.kind === "saved") {
    await access.verify();
    return enterSaved(original.activityId, round, canResumePictures.value);
  }
  if (retry ? original?.kind !== "pending" : original?.kind !== "input") {
    await open();
    return;
  }
  const body = original?.kind === "pending" ? original.body : command();
  try {
    await access.verify(body.organizationId);
  } catch (cause) {
    if (current(round)) failAccess(cause);
    return;
  }
  if (!current(round)) return;
  // 验权期间别的标签页可能已收到回执。不得重放已确认的操作。
  const latest = journal.read();
  if (latest?.kind !== original?.kind || latest?.key !== key) {
    await open();
    return;
  }
  if (body.instance && participationProblem(body.instance)) {
    error.value =
      "上次的可见范围与报名方式冲突，未重新提交。请先查看我的草稿。";
    return;
  }
  if (!retry) attemptedAt.value = journal.start(body);
  hasRecord.value = true;
  interrupted.value = true;
  localInput.value = false;
  mode.value = "pending";
  let result;
  try {
    result =
      "templateVersionId" in body
        ? await createSimpleActivity(body)
        : await createDirectActivity(body);
    if (result.code !== 0) throw Error();
    verifiedReceipt(result.data, key);
  } catch (cause) {
    if (!current(round)) return;
    const response = (
      cause as { response?: { status: number; data?: { code?: number } } }
    )?.response;
    if (definitelyRejected(response, retry)) {
      key = journal.rejected(key, snapshot());
      localInput.value = true;
      interrupted.value = false;
      try {
        await access.verify(body.organizationId);
        if (!current(round)) return;
        mode.value = "editing";
        dirty.value = true;
        error.value =
          "草稿未创建。输入已保留。" +
          bizErrorMessage(cause, "请修改后再创建。");
      } catch (verification) {
        if (current(round)) failAccess(verification);
      }
    } else if (response?.status === 403 || response?.status === 404) {
      try {
        await access.verify();
        if (!current(round)) return;
        mode.value = "failed";
        error.value = "暂时无法核实原操作的权限和创建结果。请先查看我的草稿。";
      } catch (verification) {
        if (current(round)) failAccess(verification);
      }
    } else if (response && response.status >= 400 && response.status < 500) {
      error.value =
        "本次请求未获确认，仍无法判断上次是否已建稿。请先核对我的草稿。";
    }
    return;
  }
  if (!current(round)) return;
  try {
    await access.verify(body.organizationId);
  } catch (cause) {
    if (current(round)) failAccess(cause);
    return;
  }
  if (!current(round)) return;
  const id = result.data.activityId;
  journal.saved(key, id);
  interrupted.value = false;
  rememberOrganization(organizationKey, body.organizationId);
  if (!result.data.replayed) createdHere = id;
  if (result.data.replayed && hasPictures.value) {
    mode.value = "saved";
    error.value =
      "已找到原创建记录。为避免覆盖已有图片，请打开当前活动核对后再添加。";
    return;
  }
  await enterSaved(id, round, true);
}

async function submit(retry = false) {
  if (busy.value || !canCreate.value || accountInvalid.value) return;
  if (
    retry
      ? mode.value !== "pending"
      : !["editing", "saved"].includes(mode.value)
  )
    return;
  if (
    mode.value === "saved" &&
    hasPictures.value &&
    !canResumePictures.value &&
    !(await allowPictureLoss())
  )
    return;
  const round = generation;
  busy.value = true;
  error.value = "";
  try {
    if (mode.value === "editing" && (!(await validate()) || !persist())) return;
    if (!current(round)) return;
    if (navigator.locks) {
      await navigator.locks.request(
        journal.lock,
        { ifAvailable: true },
        async lock => {
          if (!current(round)) return;
          if (lock) await write(round, retry);
          else error.value = "另一个窗口正在创建活动。请先核对我的草稿。";
        }
      );
    } else await write(round, retry);
  } catch (cause) {
    if (!current(round)) return;
    if (cause instanceof CreationAccessError) failAccess(cause);
    else if (mode.value === "editing") inputProblem.value = true;
    else error.value = "无法核对本标签页的创建记录。请先查看我的草稿。";
  } finally {
    finishAction(round);
  }
}
function finishAction(round: number) {
  busy.value = false;
  if (current(round)) void focusStatus();
  else if (
    active &&
    mode.value === "checking" &&
    !accountInvalid.value &&
    !document.hidden
  )
    void open();
}

let confirming = false;
// Element Plus 聚焦确认键。回车、Esc 和关闭按钮始终保留输入，不触发写入。
async function explicitlyChoose(
  title: string,
  detail: string,
  keep: string,
  proceed: string
) {
  if (confirming || busy.value) return false;
  const round = generation;
  confirming = true;
  try {
    await ElMessageBox.confirm(detail, title, {
      confirmButtonText: keep,
      cancelButtonText: proceed,
      distinguishCancelAndClose: true,
      closeOnClickModal: false
    });
    return false;
  } catch (action) {
    return action === "cancel" && current(round);
  } finally {
    confirming = false;
  }
}
async function confirmClose() {
  if (busy.value || confirming) return false;
  if (accountInvalid.value) return true;
  if (panel.value?.back()) return false;
  if (mode.value === "editing" && (dirty.value || hasPictures.value)) {
    if (
      !(await explicitlyChoose(
        "放弃本次填写？",
        inputProblem.value
          ? "本机暂存失败。放弃后将丢失当前输入和所选图片。"
          : "放弃后会清除本标签页的输入和已选图片。要保留文字和设置，请继续编辑后选择“稍后再填”。",
        "继续编辑",
        "确认放弃"
      ))
    )
      return false;
    try {
      journal.discardInput(key);
      dirty.value = false;
    } catch {
      inputProblem.value = true;
      return false;
    }
  } else if (hasPictures.value && !(await allowPictureLoss())) return false;
  return true;
}
function allowPictureLoss() {
  return explicitlyChoose(
    "离开后需要重新选图",
    "本次选择的图片只在当前窗口保留。离开不会取消已发出的创建请求。",
    "留在此页",
    "放弃选图并离开"
  );
}
async function later(drafts = false) {
  if (busy.value || confirming || (mode.value === "editing" && !persist()))
    return;
  if (hasPictures.value && !(await allowPictureLoss())) return;
  if (drafts) emit("drafts");
  else emit("later");
}
async function switchRecord(event: MouseEvent) {
  if (!alternate.value || confirming || !current(generation)) return;
  if (mode.value === "editing" && dirty.value && !persist()) return;
  if (hasPictures.value && !(await allowPictureLoss())) return;
  // 卸载当前表单后另开一份，始终在新实例内先读取当前账号、队员、权限和组织。
  if (alternate.value && current(generation)) emit("switchRecord", event);
}
async function endRecovery() {
  const expected = mode.value;
  const round = generation;
  if (!current(round) || busy.value || !mayRemoveCreation(expected)) return;
  busy.value = true;
  mode.value = "checking";
  try {
    // 确认期间可能已换绑或从另一窗口收到回执。旧确认不能清除新状态。
    const record = journal.read();
    if (record?.key !== key || record.kind !== expected) return await open();
    try {
      await access.verify(
        record.kind === "pending" ? record.body.organizationId : undefined
      );
    } catch (cause) {
      if (current(round)) failAccess(cause);
      return;
    }
    if (!current(round)) return;
    if (journal.finish(key, expected)) emit("later");
    else await open();
  } catch {
    if (!current(round)) return;
    mode.value = "invalid";
    error.value = "无法移除本机记录。请保留此标签页，先到我的草稿核对。";
  } finally {
    finishAction(round);
  }
}
function preventClose(e: BeforeUnloadEvent) {
  if (
    busy.value ||
    mode.value === "pending" ||
    dirty.value ||
    hasPictures.value
  ) {
    e.preventDefault();
    e.returnValue = "";
  }
}
function accountChanged(e: StorageEvent) {
  if (e.key === "user-info" || e.key === null) invalidate();
  else if (e.key === journal.marker && !busy.value) void open();
}
function visibility() {
  if (accountInvalid.value) return;
  if (document.hidden) {
    generation++;
    mode.value = "checking";
    canResumePictures.value = false;
  } else if (!busy.value) void open();
}
// 固定操作栏占用的高度会随提示和换行变化。只滚动本表单，避免键盘焦点落在栏后。
function keepFieldVisible({ target }: FocusEvent) {
  if (!(target instanceof HTMLElement)) return;
  const body = target.closest<HTMLElement>(
    ".srvf-form-dialog > .el-dialog__body"
  );
  const footer = body?.querySelector(".create-footer");
  if (!body || !footer || footer.contains(target)) return;
  requestAnimationFrame(() => {
    if (
      document.activeElement !== target ||
      !footer.isConnected ||
      !target.matches(":focus-visible")
    )
      return;
    const control =
      target.closest(
        ".el-radio, .el-radio-button, .el-checkbox, .el-switch, .el-input__wrapper, .el-select__wrapper"
      ) ?? target;
    const field = control.getBoundingClientRect();
    const top = body.getBoundingClientRect().top + 4;
    const bottom = footer.getBoundingClientRect().top - 8;
    if (field.height > bottom - top) return;
    if (field.bottom > bottom) body.scrollTop += field.bottom - bottom;
    else if (field.top < top) body.scrollTop -= top - field.top;
  });
}

async function focusStatus(opened = false) {
  await nextTick();
  if (!active || busy.value || !createRoot.value) return;
  // 弹窗的打开动画可能在资格核对之后才结束，不从已经选中的控件抢回焦点。
  if (opened && createRoot.value.contains(document.activeElement)) return;
  if (compact.value) void panel.value?.focus();
  else if (error.value || inputProblem.value) outcome.value?.focus();
  else if (hasOther.value) recordIntro.value?.focus();
  else
    createRoot.value
      .querySelector<HTMLInputElement>(".creation-method input:checked")
      ?.focus({ preventScroll: true });
}
watch(recentSessionEpoch, invalidate, { flush: "sync" });
watch(mode, () => {
  emit("layout", compact.value);
  if (compact.value) void focusStatus();
});
onMounted(() => {
  void open();
  window.addEventListener("beforeunload", preventClose);
  window.addEventListener("storage", accountChanged);
  document.addEventListener("visibilitychange", visibility);
});
onBeforeUnmount(() => {
  active = false;
  releasePictures();
  templateRequest++;
  window.removeEventListener("beforeunload", preventClose);
  window.removeEventListener("storage", accountChanged);
  document.removeEventListener("visibilitychange", visibility);
});
defineExpose({ busy, confirmClose, focusStatus });
const picturesVisible = computed(
  () =>
    (mode.value === "editing" && coverAllowed.value) ||
    (!busy.value &&
      mode.value === "saved" &&
      canResumePictures.value &&
      hasPictures.value)
);
</script>

<template>
  <div
    ref="createRoot"
    data-testid="simple-create"
    class="simple-create"
    @focusin="keepFieldVisible"
  >
    <RecoveryPanel
      v-if="mode !== 'editing'"
      ref="panel"
      :mode="mode"
      :busy="busy"
      :invalid="accountInvalid"
      :pictures="picturesVisible"
      :has-selection="hasPictures"
      :error="error"
      :interrupted="interrupted"
      :alternate="alternate"
      :record-name="recordName"
      :second="second"
      :local-input="localInput && checkedAccess"
      @switch-record="switchRecord"
      @retry="submit(true)"
      @open="submit()"
      @verify="open"
      @drafts="later(true)"
      @later="later()"
      @finish="endRecovery"
    />
    <div v-if="!compact && alternate" class="record-switch">
      <span ref="recordIntro" tabindex="-1">{{
        recordName ? recordName + " · 原记录已保留" : "这份填写会保留"
      }}</span>
      <el-button
        link
        type="primary"
        :disabled="inputProblem"
        @click="switchRecord"
        >{{ alternate }}</el-button
      >
    </div>
    <p v-if="!compact && picturesMissing" class="input-note">
      上次选择的图片未保存在本机，请重新选择。
    </p>
    <el-form
      v-if="!compact"
      ref="formRef"
      :model="fields"
      :rules="rules"
      label-position="top"
      :disabled="busy"
    >
      <section class="form-section">
        <el-row :gutter="16">
          <re-col :value="12" :xs="24">
            <el-form-item label="承办组织" prop="organizationId">
              <el-select
                v-model="fields.organizationId"
                class="w-full"
                placeholder="选择本人可发起的组织"
                @change="changeOrganization"
              >
                <el-option
                  v-for="org in organizations"
                  :key="org.organizationId"
                  :value="org.organizationId"
                  :label="org.pathLabel"
                />
              </el-select>
            </el-form-item>
          </re-col>
          <re-col :value="12" :xs="24">
            <el-form-item label="创建方式">
              <div class="creation-method">
                <el-radio-group
                  v-model="useTemplate"
                  aria-label="创建方式"
                  @change="changeCreationMethod"
                >
                  <el-radio-button :value="false">直接创建</el-radio-button>
                  <el-radio-button
                    :value="true"
                    :disabled="!fields.organizationId"
                    >使用模板</el-radio-button
                  >
                </el-radio-group>
                <el-button
                  v-if="hasPerms('activity-template.read.catalog')"
                  link
                  type="primary"
                  :disabled="busy"
                  @click="manageTemplates"
                  >管理常用模板</el-button
                >
              </div>
            </el-form-item>
          </re-col>
          <re-col v-if="!useTemplate" :value="8" :xs="24">
            <el-form-item label="活动类型" prop="activityTypeCode">
              <el-select
                v-model="fields.activityTypeCode"
                filterable
                placeholder="选择活动类型"
                :loading="loadingTypes"
                class="w-full"
              >
                <el-option
                  v-for="item in activityTypes"
                  :key="item.code"
                  :value="item.code"
                  :label="item.label"
                />
              </el-select>
              <div v-if="typeError" class="form-hint is-warning" role="alert">
                {{ typeError
                }}<el-button link type="primary" @click="loadTypes"
                  >重试</el-button
                >
              </div>
            </el-form-item>
          </re-col>
          <re-col
            v-else
            :value="12"
            :xs="24"
            class="template-field"
            role="group"
            aria-label="常用模板"
            tabindex="-1"
          >
            <el-form-item
              v-if="loadingTemplates || templateError || !templates.length"
              label="常用模板"
            >
              <span v-if="loadingTemplates" role="status"
                >正在查询常用模板…</span
              >
              <div
                v-else-if="templateError"
                class="template-error"
                role="alert"
              >
                <strong>{{ templateError }}</strong>
                <span>模板暂时读不到，可以直接创建。</span>
                <el-button
                  link
                  type="primary"
                  :disabled="busy"
                  @click="retryTemplates"
                  >重试模板加载</el-button
                >
              </div>
              <span v-else role="status" tabindex="-1"
                >还没有可用模板。可切换到直接创建。</span
              >
            </el-form-item>
            <el-form-item v-else label="常用模板" prop="templateVersionId">
              <el-select
                v-model="fields.templateVersionId"
                class="w-full"
                :loading="loadingTemplates"
                :disabled="!fields.organizationId || !!templateError"
                placeholder="选择适用于本次活动的模板版本"
                @change="resetTemplateSettings"
              >
                <el-option
                  v-for="t in templates"
                  :key="t.id"
                  :value="t.id"
                  :label="templateLabel(t, templates, (page - 1) * 20)"
                />
              </el-select>
              <el-pagination
                v-if="total > 20"
                class="mt-2"
                size="small"
                layout="prev, pager, next"
                :page-size="20"
                :total="total"
                :current-page="page"
                @current-change="loadTemplates"
              />
              <p v-if="chosen" class="form-hint">
                选用第
                {{ chosen.version }}
                版。建好草稿后可修改本次名额和安排，不会改动模板。
              </p>
            </el-form-item>
          </re-col>
          <re-col :value="useTemplate ? 12 : 16" :xs="24">
            <el-form-item label="活动标题" prop="title">
              <el-input
                v-model="fields.title"
                maxlength="100"
                show-word-limit
                placeholder="例如：周末急救技能培训"
              />
            </el-form-item>
          </re-col>
        </el-row>
        <el-row :gutter="16">
          <re-col :value="12" :xs="24">
            <el-form-item label="开始时间（北京时间）" prop="startAt">
              <el-date-picker
                v-model="fields.startAt"
                type="datetime"
                value-format="YYYY-MM-DDTHH:mm:ss.SSS"
                format="YYYY-MM-DD HH:mm"
                class="w-full!"
              />
            </el-form-item>
          </re-col>
          <re-col :value="12" :xs="24">
            <el-form-item label="结束时间（北京时间）" prop="endAt">
              <el-date-picker
                v-model="fields.endAt"
                type="datetime"
                value-format="YYYY-MM-DDTHH:mm:ss.SSS"
                format="YYYY-MM-DD HH:mm"
                class="w-full!"
              />
            </el-form-item>
          </re-col>
        </el-row>
        <el-row :gutter="16">
          <re-col :value="24">
            <el-form-item label="活动地点" prop="location">
              <ActivityLocationField
                :online="fields.isOnline"
                :disabled="busy"
                :address="fields.location"
                :supplement="fields.locationSupplement"
                :longitude="fields.coordinate?.longitude"
                :latitude="fields.coordinate?.latitude"
                :coordinate-system="fields.coordinate?.coordinateSystemCode"
                @mode="changeMode"
                @address="fields.location = $event"
                @select="selectLocation"
                @supplement="fields.locationSupplement = $event"
              />
            </el-form-item>
          </re-col>
        </el-row>
      </section>

      <el-form-item label="活动说明">
        <el-input
          v-model="fields.description"
          type="textarea"
          :autosize="{ minRows: 3, maxRows: 8 }"
          maxlength="2000"
          show-word-limit
          placeholder="一两句话说明活动内容与目的"
        />
      </el-form-item>
      <ActivityParticipation
        v-if="!useTemplate || chosen"
        v-model:registration-mode="settings.registrationModeCode"
        v-model:visibility="settings.visibilityCode"
        :organization="
          organizations.find(
            org => org.organizationId === fields.organizationId
          )?.pathLabel
        "
        :inheritable="useTemplate"
        :first-come="!useTemplate"
      />
      <el-button
        link
        type="primary"
        class="more-settings"
        :aria-expanded="more"
        aria-controls="activity-create-options"
        @click="more = !more"
      >
        {{ more ? "收起更多设置" : "更多设置（选填）" }}
      </el-button>
      <span
        v-if="!more && useTemplate && chosen"
        class="ml-2 text-sm text-(--el-text-color-secondary)"
      >
        {{ templateOverrides ? "本次另有设置，展开可核对" : "沿用模板设置" }}
      </span>
      <div v-show="more" id="activity-create-options">
        <el-row :gutter="16">
          <re-col v-if="!useTemplate" :value="12" :xs="24">
            <el-form-item label="名额">
              <el-input-number
                v-model="fields.capacity"
                :min="1"
                :max="2147483647"
                :precision="0"
                :controls="false"
                placeholder="留空不限人数"
                class="w-full!"
              />
            </el-form-item>
          </re-col>
          <re-col :value="12" :xs="24" :sm="24">
            <el-form-item label="报名截止（选填）">
              <el-date-picker
                v-model="fields.registrationDeadline"
                type="datetime"
                value-format="YYYY-MM-DDTHH:mm:ss.SSS"
                format="YYYY-MM-DD HH:mm"
                clearable
                placeholder="留空随活动结束"
                class="w-full!"
              />
            </el-form-item>
          </re-col>
        </el-row>
        <section class="form-section">
          <header class="form-section__head">
            <h3 class="srvf-subtitle">报名与签到</h3>
            <span v-if="useTemplate">没有填写的设置沿用模板</span>
          </header>
          <ActivityInstanceSettings
            v-model:gender="settings.genderRequirementCode"
            v-model:grades="settings.gradeCodes"
            v-model:insurance="settings.requiresInsurance"
            v-model:location-required="settings.defaultLocationRequired"
            v-model:radius="settings.defaultCheckInRadiusMeters"
            :online="fields.isOnline"
            class="lg:grid-cols-2"
            :inheritable="useTemplate"
          />
        </section>

        <el-form-item label="报名说明">
          <el-input
            v-model="fields.registrationNotes"
            type="textarea"
            :autosize="{ minRows: 3, maxRows: 8 }"
            maxlength="2000"
            show-word-limit
            placeholder="例如需携带的装备、着装要求"
          />
        </el-form-item>
        <el-form-item label="详情正文">
          <ActivityMarkdownEditor
            v-if="more"
            v-model="fields.content"
            :disabled="busy"
          />
        </el-form-item>
      </div>
    </el-form>
    <section v-if="picturesVisible" class="mb-4">
      <h3 class="srvf-subtitle">活动封面</h3>
      <p>可先选图预览。保存草稿后上传到该活动，图片只在当前窗口保留。</p>
      <img
        v-if="coverUrl"
        :src="coverUrl"
        alt="封面预览"
        class="my-2 max-h-44 max-w-full rounded"
      />
      <el-button :disabled="busy" @click="coverInput?.click()">{{
        coverFile ? "更换封面" : "选择活动封面"
      }}</el-button>
      <input
        ref="coverInput"
        class="hidden"
        type="file"
        aria-label="选择活动封面"
        :disabled="busy"
        accept="image/jpeg,image/png,image/gif,image/webp"
        @change="pickCover"
      />
      <el-button v-if="coverFile" link :disabled="busy" @click="selectCover()"
        >移除选择</el-button
      >
    </section>
    <section
      v-if="picturesVisible && (!compact || gallery.length)"
      class="mb-4"
    >
      <h3 class="srvf-subtitle">活动相册</h3>
      <p>按选择顺序展示，最多 20 张。创建草稿后再上传，不会插入正文。</p>
      <el-button
        :disabled="busy || gallery.length >= 20"
        @click="galleryInput?.click()"
        >选择相册图片</el-button
      >
      <input
        ref="galleryInput"
        class="hidden"
        type="file"
        multiple
        aria-label="选择相册图片"
        accept="image/jpeg,image/png,image/gif,image/webp"
        :disabled="busy || gallery.length >= 20"
        @change="selectPhotos($event)"
      />
      <div class="mt-2 flex flex-wrap gap-3">
        <div v-for="(item, index) in gallery" :key="item.url" class="w-44">
          <img
            :src="item.url"
            :alt="`相册预览 ${index + 1}`"
            class="h-28 w-full rounded object-cover"
          />
          <input
            :id="`gallery-${index}`"
            type="file"
            class="hidden"
            accept="image/jpeg,image/png,image/gif,image/webp"
            :disabled="busy"
            @change="selectPhotos($event, index)"
          />
          <el-button
            link
            type="primary"
            :disabled="busy"
            @click="pickReplacement(index)"
            >更换第 {{ index + 1 }} 张</el-button
          >
          <el-button link :disabled="busy" @click="removePhoto(index)"
            >移除</el-button
          >
        </div>
      </div>
      <p v-if="galleryError" role="alert">{{ galleryError }}</p>
    </section>
    <div v-if="!compact" class="srvf-dialog-actions create-footer">
      <div class="input-note">
        <p
          v-if="error || inputProblem"
          ref="outcome"
          tabindex="-1"
          role="alert"
          class="input-error"
        >
          {{
            inputProblem
              ? "本机暂存失败。请保留窗口，检查浏览器存储后再试。"
              : error
          }}
        </p>
        <p v-else-if="dirty" role="status">
          仅本机保存 · 可在当前标签页继续填写。{{
            hasPictures ? "关闭窗口后需重新选图。" : ""
          }}
        </p>
        <p v-else>
          保存后只有你能打开草稿。补齐信息后可提交审核，有发布权限时由你确认发布。
        </p>
        <el-button
          v-if="dirty"
          link
          class="discard"
          :disabled="busy"
          @click="emit('cancel')"
          >放弃填写</el-button
        >
      </div>
      <div class="create-controls">
        <el-button v-if="!dirty" :disabled="busy" @click="emit('cancel')"
          >取消</el-button
        >
        <el-button v-else-if="inputProblem" :disabled="busy" @click="persist"
          >重试本机暂存</el-button
        >
        <el-button v-else :disabled="busy" @click="later()">稍后再填</el-button>
        <el-button
          type="primary"
          :loading="busy"
          :disabled="
            !canCreate ||
            inputProblem ||
            (useTemplate &&
              (loadingTemplates || !!templateError || !templates.length))
          "
          @click="submit()"
          >创建草稿</el-button
        >
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.creation-method,
.template-error {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  align-items: center;
}

.template-error strong {
  font-weight: 500;
  color: var(--el-color-danger);
}

.record-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
  color: var(--el-text-color-regular);

  .el-button {
    min-height: 32px;
  }
}

.create-footer,
.create-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;

  .el-button {
    margin: 0;
  }
}

/* 收起时这是最后一个控件，给焦点框留出滚动到固定底栏上方的空间。 */
.simple-create .more-settings {
  min-height: 44px;
  margin-bottom: 12px;
}

.simple-create .create-footer {
  justify-content: space-between;

  /* 遮住滚动区底部 4px 的内边距，避免正文从固定操作栏下方露出。 */
  box-shadow:
    0 -1px 0 var(--el-border-color-lighter),
    0 4px 0 var(--el-dialog-bg-color);
}

.create-controls {
  margin-left: auto;
}

.input-note {
  display: flex;
  flex: 1 1 250px;
  flex-wrap: wrap;
  gap: 4px 12px;
  align-items: center;
  font-size: var(--el-font-size-small);
  line-height: 1.5;
  color: var(--el-text-color-regular);
}

.discard {
  min-height: 32px;
  font-size: var(--el-font-size-small);
  color: var(--el-text-color-regular);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.discard:hover,
.input-error {
  color: var(--el-color-danger);
}

@media (width <= 540px) {
  .record-switch {
    margin-bottom: 8px;
  }

  .form-section :deep(.el-form-item__label) {
    margin-bottom: 6px;
  }

  .discard,
  .create-controls .el-button {
    min-height: 44px;
    padding-inline: 10px;
  }

  .create-controls {
    width: 100%;

    .el-button {
      flex: auto;
    }
  }
}

.form-section {
  & + & {
    padding-top: 16px;
    margin-top: 4px;
    border-top: 1px dashed var(--el-border-color-lighter);
  }
}

.form-section__head {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  align-items: baseline;
  margin-bottom: 12px;

  span {
    font-size: var(--el-font-size-extra-small);
    color: var(--el-text-color-secondary);
  }
}

.form-hint {
  width: 100%;
  margin-top: 4px;
  font-size: var(--el-font-size-extra-small);
  line-height: 1.5;
  color: var(--el-text-color-secondary);

  &.is-warning {
    color: var(--el-color-warning-dark-2);
  }
}
</style>
