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
  onMounted,
  onBeforeUnmount,
  reactive,
  ref,
  watch
} from "vue";
import type { FormInstance, FormRules } from "element-plus";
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
import { hasPerms } from "@/utils/auth";
import { getAdminMe } from "@/api/user";
import { bizErrorMessage, friendlyText } from "@/api/srvf-error";
import {
  createSimpleActivity,
  getSimpleOrganizations,
  getSimpleTemplates,
  type AdminSimpleOrganizationOptionDto,
  type AdminSimpleTemplateVersionOptionDto
} from "@/api/srvf-simple-activity";
import {
  asMarkdownContent,
  templateSettings,
  templateHasOverrides,
  beijingInput,
  beijingIso,
  recoveryStore,
  timeProblem,
  type PendingCreate
} from "./state";

const props = defineProps<{ userId: string }>();
const ownerId = props.userId;
const organizationKey = `srvf:activity-org:${ownerId}`;
const emit = defineEmits<{ created: [id: string]; cancel: [] }>();
const store = recoveryStore(
  localStorage,
  sessionStorage,
  location.origin,
  ownerId
);
const formRef = ref<FormInstance>();
const busy = ref(false);
const loadingOrganizations = ref(false);
const loadingTemplates = ref(false);
const organizations = ref<AdminSimpleOrganizationOptionDto[]>([]);
const templates = ref<AdminSimpleTemplateVersionOptionDto[]>([]);
const organizationError = ref("");
const templateError = ref("");
const error = ref("");
const blocked = ref(false);
const accountInvalid = ref(false);
const pending = ref<PendingCreate | null>(null);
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
    if (!accountInvalid.value && !pending.value && fields.organizationId)
      void loadTemplates(1);
  });
}
function changeOrganization() {
  useTemplate.value = false;
  void loadTemplates(1);
}
function selectLocation(value: LocationSelection) {
  if (fields.isOnline || pending.value) return;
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
  if (!pending.value)
    Object.assign(fields, templateSettings(chosen.value?.visibilityCode));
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

async function loadOrganizations() {
  loadingOrganizations.value = true;
  organizationError.value = "";
  try {
    organizations.value = (await getSimpleOrganizations()).data;
    if (!pending.value && !blocked.value) {
      const id = resolveOrganization(
        organizations.value,
        fields.organizationId,
        lastOrganization(organizationKey)
      );
      if (id !== fields.organizationId) {
        fields.organizationId = id;
        await loadTemplates(1);
      }
    }
  } catch (e) {
    const status = (e as { response?: { status?: number } })?.response?.status;
    // 403 是后端的既定行为：这个接口只返回「本人可发起」的组织，要求正式成员身份 + 对应组织的发起资格，
    // 纯后台管理员账号没有这份资格。把原因写出来，免得只看到一个空下拉框。
    organizationError.value =
      status === 403
        ? "当前账号不能发起活动：需要正式成员身份和对应组织的发起资格。请联系管理员核实。"
        : bizErrorMessage(e, "无法读取本人可发起的组织");
  } finally {
    loadingOrganizations.value = false;
  }
}

let templateRequest = 0;
async function loadTemplates(nextPage = 1) {
  const request = ++templateRequest;
  templates.value = [];
  fields.templateVersionId = "";
  resetTemplateSettings();
  total.value = 0;
  page.value = nextPage;
  templateError.value = "";
  loadingTemplates.value = false;
  if (!fields.organizationId) return;
  loadingTemplates.value = true;
  try {
    const { data } = await getSimpleTemplates(fields.organizationId, nextPage);
    if (request !== templateRequest) return;
    templates.value = data.items;
    total.value = data.total;
    if (!data.items.length && nextPage > 1) return loadTemplates(1);
    if (!data.items.length) useTemplate.value = false;
  } catch (e) {
    if (request === templateRequest) {
      useTemplate.value = false;
      templateError.value = bizErrorMessage(
        e,
        "暂时无法读取模板，仍可直接创建活动"
      );
    }
  } finally {
    if (request === templateRequest) loadingTemplates.value = false;
  }
}

function restore() {
  try {
    pending.value = store.pending();
    if (pending.value) {
      const b = pending.value.body;
      useTemplate.value = "templateVersionId" in b;
      const primary = b.places?.find(p => p.roleCode === "primary")?.inline;
      Object.assign(fields, {
        ...b,
        ...b.instance,
        isOnline: b.isOnline ?? false,
        locationSupplement: primary?.instruction ?? "",
        coordinate: primary?.coordinate,
        registrationDeadline: beijingInput(
          b.instance?.registrationDeadline ?? null
        ),
        content: b.instance?.content?.body ?? "",
        startAt: beijingInput(b.startAt),
        endAt: beijingInput(b.endAt)
      });
      if (!useTemplate.value) Object.assign(directSettings, b.instance);
      more.value = true;
    }
  } catch (e) {
    blocked.value = true;
    error.value = friendlyText(
      e instanceof Error ? e.message : undefined,
      "无法恢复创建记录"
    );
  }
}

async function submit() {
  if (busy.value || blocked.value || !canCreate.value) return;
  busy.value = true;
  error.value = "";
  if (!pending.value) {
    if (!(await formRef.value?.validate().catch(() => false))) {
      busy.value = false;
      return;
    }
    const problem = timeProblem(
      fields.startAt,
      fields.endAt,
      fields.registrationDeadline
    );
    if (problem) {
      error.value = problem;
      if (fields.registrationDeadline) more.value = true;
      busy.value = false;
      return;
    }
    if (
      useTemplate.value
        ? !chosen.value
        : !activityTypes.value.some(t => t.code === fields.activityTypeCode)
    ) {
      error.value = useTemplate.value
        ? "请重新选择可用的模板"
        : "请选择可用的活动类型";
      busy.value = false;
      return;
    }
    if (
      !organizations.value.some(o => o.organizationId === fields.organizationId)
    ) {
      error.value = "请重新选择可发起活动的组织";
      busy.value = false;
      return;
    }
  }
  const recovering = !!pending.value;
  let sent = false;
  try {
    if ((await getAdminMe()).data.userId !== ownerId || accountInvalid.value) {
      accountInvalid.value = true;
      blocked.value = true;
      error.value = "登录账号已改变，请关闭窗口并刷新页面";
      return;
    }
    if (!pending.value) {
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
        ...(fields.content
          ? { content: asMarkdownContent(fields.content) }
          : {}),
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
          operationKey: Array.from(
            crypto.getRandomValues(new Uint8Array(16)),
            byte => byte.toString(16).padStart(2, "0")
          ).join(""),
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
                      instruction:
                        fields.locationSupplement.trim() || undefined,
                      coordinate: fields.coordinate,
                      checkInEligible:
                        defaults.defaultLocationRequired === true,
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
      // Persist before dispatch. If storage fails, no creation request is made.
      store.putPending(record);
      pending.value = record;
    }
    let id = pending.value.activityId;
    if (!id) {
      sent = true;
      const body = pending.value.body;
      const { data } =
        "templateVersionId" in body
          ? await createSimpleActivity(body)
          : await createDirectActivity(body);
      id = data.activityId;
      if (data.createdStatusCode === "draft" && data.replayed === false)
        createdHere = id;
      pending.value = { ...pending.value, activityId: id };
      store.putPending(pending.value);
    }
    // 已确认活动 ID 后，任何图片错误都不能触发创建失败的清理分支。
    sent = false;
    if (gallery.value.length) {
      const owner = id;
      const current = () =>
        active && !accountInvalid.value && pending.value?.activityId === owner;
      galleryCount.value = 0;
      try {
        if (!current() || !(await checkCoverAccess())) throw Error();
        const verifyEmpty = async () => {
          const { code, data } = await getActivity(owner);
          // An empty signed URL list alone is inconclusive when signing fails.
          return current() &&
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
          error.value =
            "相册状态无法确认。为避免覆盖，请先核对原草稿，不要重复创建。";
          return;
        }
        await saveGallery(
          owner,
          gallery.value.map(item => item.file),
          (activity, file) => uploadAttachment("activity", activity, file),
          async (activity, ids) => {
            const expectedUpdatedAt = await verifyEmpty();
            if (!expectedUpdatedAt || !current()) throw Error();
            bindingUnknown = true;
            const result = await setActivityGallery(
              activity,
              ids,
              expectedUpdatedAt
            );
            if (result.code !== 0 || result.data.id !== owner || !current())
              throw Error();
            bindingUnknown = false;
            return result;
          },
          current,
          count => {
            galleryCount.value = count;
          }
        );
        gallery.value.forEach(photo => URL.revokeObjectURL(photo.url));
        gallery.value = [];
      } catch {
        error.value = bindingUnknown
          ? "保存结果未知，请先核对原草稿。为避免覆盖，已停止重复保存相册。"
          : `草稿已保存。相册有 ${galleryCount.value} 张附件已确认，相册保存未确认。请核对后重试，不用重新创建。`;
        return;
      }
    }
    if (coverFile.value) {
      try {
        if (!(await checkCoverAccess())) throw Error();
        await cover.save(
          id,
          coverFile.value,
          (owner, file) => uploadAttachment("activity", owner, file),
          setActivityCover,
          () =>
            active && !accountInvalid.value && pending.value?.activityId === id
        );
        selectCover();
      } catch {
        error.value =
          "草稿已保存，封面未确认。可重试、更换图片，或移除选择后进入原草稿。";
        return;
      }
    }
    rememberOrganization(organizationKey, pending.value.body.organizationId);
    store.remember(id);
    store.clearPending();
    if (!accountInvalid.value) emit("created", id);
  } catch (e) {
    const response = (
      e as { response?: { status: number; data?: { code?: number } } }
    )?.response;
    if (
      sent &&
      !recovering &&
      response &&
      response.status >= 400 &&
      response.status < 500 &&
      response.status !== 408 &&
      response.data?.code !== 20162
    ) {
      // A definite rejection can be corrected; an uncertain result retains its exact command.
      try {
        store.clearPending();
        pending.value = null;
      } catch {
        blocked.value = true;
      }
    }
    error.value =
      e instanceof DOMException
        ? "浏览器无法保存恢复记录，请保留此窗口并检查浏览器存储设置"
        : bizErrorMessage(e, "创建未能确认");
  } finally {
    busy.value = false;
  }
}

const dirty = ref(false);
const baseline = JSON.stringify(
  [fields, directSettings, useTemplate.value],
  (key, value) => (key === "organizationId" ? undefined : value)
);
watch(
  [fields, directSettings, useTemplate],
  () => {
    dirty.value =
      JSON.stringify(
        [fields, directSettings, useTemplate.value],
        (key, value) => (key === "organizationId" ? undefined : value)
      ) !== baseline;
  },
  { deep: true }
);
let confirming = false;
async function confirmClose() {
  if (busy.value || confirming) return false;
  if (
    (!dirty.value && !coverFile.value && !gallery.value.length) ||
    accountInvalid.value
  )
    return true;
  confirming = true;
  try {
    await ElMessageBox.confirm(
      pending.value
        ? "已提交的记录会保留。离开后未保存的修改将丢失。"
        : "离开后，本次未保存的内容将丢失。",
      "放弃未保存的修改？",
      {
        confirmButtonText: "放弃修改",
        cancelButtonText: "继续编辑",
        type: "warning"
      }
    );
    return !busy.value;
  } catch {
    return false;
  } finally {
    confirming = false;
  }
}
function preventClose(e: BeforeUnloadEvent) {
  if (
    busy.value ||
    pending.value ||
    dirty.value ||
    coverFile.value ||
    gallery.value.length
  ) {
    e.preventDefault();
    e.returnValue = "";
  }
}
function accountChanged(e: StorageEvent) {
  if (e.key === "user-info" || e.key === null) {
    blocked.value = true;
    accountInvalid.value = true;
    error.value =
      "登录信息已改变，请关闭窗口并刷新。已发出的创建记录仍按原账号保留。";
  }
}
watch(fields, () => {
  if (!pending.value && !blocked.value) error.value = "";
});
onMounted(() => {
  restore();
  void checkCoverAccess().then(allowed => {
    coverAllowed.value = allowed;
  });
  loadOrganizations();
  if (!pending.value) void loadTypes();
  window.addEventListener("beforeunload", preventClose);
  window.addEventListener("storage", accountChanged);
});
onBeforeUnmount(() => {
  active = false;
  gallery.value.forEach(photo => URL.revokeObjectURL(photo.url));
  selectCover();
  templateRequest++;
  window.removeEventListener("beforeunload", preventClose);
  window.removeEventListener("storage", accountChanged);
});
defineExpose({ busy, confirmClose });
</script>

<template>
  <div data-testid="simple-create" class="simple-create">
    <el-alert
      v-if="pending && !pending.activityId"
      class="mb-4"
      type="warning"
      :closable="false"
      show-icon
      title="有一笔创建需要继续确认"
    >
      请保持本标签页打开。继续确认会复用原来的内容，不会另建一场活动；关闭窗口后可从活动入口恢复，关闭标签页或清除浏览器数据可能丢失恢复记录。
    </el-alert>
    <el-alert
      v-if="error"
      class="mb-4"
      type="error"
      :closable="false"
      show-icon
      :title="error"
      role="alert"
    />
    <el-alert
      v-if="!canCreate"
      class="mb-4"
      type="warning"
      :closable="false"
      show-icon
      title="当前账号没有创建活动权限，请联系管理员。"
    />
    <el-alert
      v-if="organizationError"
      class="mb-4"
      type="error"
      :closable="false"
      show-icon
      :title="organizationError"
    >
      <el-button link type="primary" :disabled="busy" @click="loadOrganizations"
        >重试组织加载</el-button
      >
    </el-alert>
    <el-alert
      v-if="templateError"
      class="mb-4"
      type="error"
      :closable="false"
      show-icon
      :title="templateError"
    >
      <el-button
        link
        type="primary"
        :disabled="busy"
        @click="loadTemplates(page)"
        >重试模板加载</el-button
      >
    </el-alert>
    <el-form
      v-if="!accountInvalid"
      ref="formRef"
      :model="fields"
      :rules="rules"
      label-position="top"
      :disabled="busy || !!pending || blocked"
    >
      <section class="form-section">
        <header class="form-section__head">
          <h3 class="srvf-subtitle">承办组织</h3>
          <el-button
            v-if="hasPerms('activity-template.read.catalog')"
            link
            type="primary"
            :disabled="busy || !!pending"
            @click="manageTemplates"
            >管理常用模板</el-button
          >
        </header>
        <el-row :gutter="16">
          <re-col :value="12" :xs="24">
            <el-form-item label="承办组织" prop="organizationId">
              <el-select
                v-model="fields.organizationId"
                class="w-full"
                :loading="loadingOrganizations"
                placeholder="选择本人可发起的组织"
                @change="changeOrganization"
              >
                <el-option
                  v-if="
                    pending &&
                    !organizations.some(
                      o => o.organizationId === fields.organizationId
                    )
                  "
                  :value="fields.organizationId"
                  label="原已选承办组织（继续确认原请求）"
                />
                <el-option
                  v-for="org in organizations"
                  :key="org.organizationId"
                  :value="org.organizationId"
                  :label="org.pathLabel"
                />
              </el-select>
              <p
                v-if="
                  !loadingOrganizations &&
                  !organizationError &&
                  !organizations.length
                "
                class="form-hint is-warning"
              >
                当前没有可发起的组织。需要有效正式成员身份及对应组织的发起资格，请联系管理员核实。
              </p>
            </el-form-item>
          </re-col>
          <re-col :value="12" :xs="24">
            <el-form-item label="创建方式">
              <el-radio-group v-model="useTemplate" aria-label="创建方式">
                <el-radio-button :value="false">直接创建</el-radio-button>
                <el-radio-button
                  :value="true"
                  :disabled="
                    !pending &&
                    (!fields.organizationId ||
                      loadingTemplates ||
                      !!templateError ||
                      !templates.length)
                  "
                  >使用模板</el-radio-button
                >
              </el-radio-group>
              <template v-if="!pending && fields.organizationId">
                <el-empty
                  v-if="
                    !loadingTemplates && !templateError && !templates.length
                  "
                  class="srvf-empty-compact w-full"
                  role="status"
                  description="还没有可用模板。选好活动类型就能继续。"
                />
                <p v-else class="form-hint" role="status">
                  {{
                    loadingTemplates
                      ? "正在查询常用模板…"
                      : templateError
                        ? "模板暂时读不到，可以直接创建。"
                        : "选模板可带入常用设置，只改这次活动也可以。"
                  }}
                </p>
              </template>
            </el-form-item>
          </re-col>
          <re-col v-if="!useTemplate" :value="12" :xs="24">
            <el-form-item label="活动类型" prop="activityTypeCode">
              <el-select
                v-model="fields.activityTypeCode"
                filterable
                placeholder="选择活动类型"
                :loading="loadingTypes"
                class="w-full"
              >
                <el-option
                  v-if="pending"
                  :value="fields.activityTypeCode"
                  label="原已选活动类型（继续确认原请求）"
                />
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
          <re-col v-else :value="24">
            <el-form-item label="常用模板" prop="templateVersionId">
              <el-select
                v-model="fields.templateVersionId"
                class="w-full"
                :loading="loadingTemplates"
                :disabled="!fields.organizationId || !!templateError"
                placeholder="选择适用于本次活动的模板版本"
                @change="resetTemplateSettings"
              >
                <el-option
                  v-if="pending"
                  :value="fields.templateVersionId"
                  label="沿用上次选择的模板版本"
                />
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
        </el-row>
      </section>

      <section class="form-section">
        <header class="form-section__head">
          <h3 class="srvf-subtitle">基本信息</h3>
          <span>时间均按北京时间填写</span>
        </header>
        <el-form-item label="活动标题" prop="title">
          <el-input
            v-model="fields.title"
            maxlength="100"
            show-word-limit
            placeholder="例如：周末急救技能培训"
          />
        </el-form-item>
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
                :disabled="busy || !!pending || blocked"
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
      <el-button
        link
        type="primary"
        class="mb-4"
        :aria-expanded="more"
        aria-controls="activity-create-options"
        @click="more = !more"
      >
        {{ more ? "收起更多设置" : "更多设置（选填）" }}
      </el-button>
      <span v-if="!more" class="ml-2 text-sm text-(--el-text-color-secondary)">
        {{
          useTemplate
            ? templateOverrides
              ? "本次另有设置，展开可核对"
              : "沿用模板设置"
            : "录取方式：先到先得，满额可候补"
        }}
      </span>
      <p
        v-if="!useTemplate"
        class="my-2 text-sm text-(--el-text-color-secondary)"
      >
        发布审核决定活动能否公开。符合报名资格后，本场有名额可直接录取，满额可能候补。请以报名结果为准。
      </p>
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
                placeholder="不填则不限"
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
            v-model:registration-mode="settings.registrationModeCode"
            v-model:visibility="settings.visibilityCode"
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
    <section v-if="coverAllowed && !accountInvalid && !blocked" class="mb-4">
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
      v-if="
        coverAllowed &&
        !accountInvalid &&
        !blocked &&
        (!pending || gallery.length)
      "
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
    <p v-if="!pending" class="mb-2 text-sm text-(--el-text-color-secondary)">
      保存后只有你能打开草稿。补齐信息后可提交审核，有发布权限时由你确认发布。
    </p>
    <div class="srvf-dialog-actions flex flex-wrap justify-end gap-2">
      <el-button :disabled="busy" @click="emit('cancel')">{{
        pending ? "暂时关闭，稍后确认" : "取消"
      }}</el-button>
      <el-button
        type="primary"
        :loading="busy"
        :disabled="blocked || !canCreate"
        @click="submit"
        >{{
          pending?.activityId
            ? gallery.length
              ? "保存图片并进入草稿"
              : coverFile
                ? "保存封面并进入草稿"
                : "进入已保存的草稿"
            : pending
              ? "继续确认创建结果"
              : "创建草稿"
        }}</el-button
      >
    </div>
  </div>
</template>

<style scoped lang="scss">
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
