<script setup lang="ts">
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
import { SrvfFlowSteps } from "@/srvf-kit";
import type { AdminSimplePlaceCoordinateDto } from "@/api/srvf-simple-activity";
import type {
  ActivityRegistrationMode,
  ActivityVisibility
} from "@/api/srvf-activity";
import { hasPerms } from "@/utils/auth";
import { getAdminMe } from "@/api/user";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  createSimpleActivity,
  getSimpleOrganizations,
  getSimpleTemplates,
  type AdminSimpleOrganizationOptionDto,
  type AdminSimpleTemplateVersionOptionDto,
  type AdminCreateSimpleActivityDto
} from "@/api/srvf-simple-activity";
import {
  asMarkdownContent,
  beijingInput,
  beijingIso,
  recoveryStore,
  timeProblem,
  visibilityOptions,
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
  genderRequirementCode: undefined as string | null | undefined,
  requiresInsurance: undefined as boolean | undefined,
  registrationModeCode: undefined as ActivityRegistrationMode | undefined,
  visibilityCode: undefined as ActivityVisibility | undefined,
  defaultLocationRequired: undefined as boolean | undefined,
  defaultCheckInRadiusMeters: undefined as number | null | undefined,
  visibility: "" as
    | ""
    | AdminCreateSimpleActivityDto["defaultPlaceVisibilityCode"]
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
const flowSteps = [
  { title: "创建草稿" },
  { title: "核对名额和场次" },
  { title: "完善后准备审核" }
];
const chosen = computed(() =>
  templates.value.find(t => t.id === fields.templateVersionId)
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
  ],
  visibility: required("请明确地点对谁可见")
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
        ? "当前账号不能发起活动：需要正式成员身份和对应组织的发起资格（接口返回 403）。请联系管理员核实。"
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
        endAt: beijingInput(b.endAt),
        visibility: b.defaultPlaceVisibilityCode
      });
      if (!useTemplate.value) Object.assign(directSettings, b.instance);
    }
  } catch (e) {
    blocked.value = true;
    error.value = e instanceof Error ? e.message : "无法恢复创建记录";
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
      busy.value = false;
      return;
    }
    if (
      (useTemplate.value
        ? !chosen.value
        : !activityTypes.value.some(t => t.code === fields.activityTypeCode)) ||
      !fields.visibility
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
          defaultPlaceVisibilityCode:
            fields.visibility as AdminCreateSimpleActivityDto["defaultPlaceVisibilityCode"],
          ...(Object.values(instance).some(value => value !== undefined)
            ? { instance }
            : {}),
          ...(!fields.isOnline && fields.coordinate
            ? {
                places: [
                  {
                    roleCode: "primary",
                    visibilityCode:
                      fields.visibility as AdminCreateSimpleActivityDto["defaultPlaceVisibilityCode"],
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
      pending.value = { ...pending.value, activityId: id };
      store.putPending(pending.value);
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

function preventClose(e: BeforeUnloadEvent) {
  if (busy.value || pending.value) {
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
  loadOrganizations();
  if (!pending.value) void loadTypes();
  window.addEventListener("beforeunload", preventClose);
  window.addEventListener("storage", accountChanged);
});
onBeforeUnmount(() => {
  templateRequest++;
  window.removeEventListener("beforeunload", preventClose);
  window.removeEventListener("storage", accountChanged);
});
defineExpose({ busy });
</script>

<template>
  <div data-testid="simple-create" class="simple-create">
    <div class="simple-create__intro">
      <SrvfFlowSteps :steps="flowSteps" :active="0" />
      <p class="form-hint text-center">
        一个场次、一个岗位。符合条件的队员先到先得，满额后可候补。
      </p>
    </div>
    <el-alert
      v-if="pending"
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
          <h3>承办组织与创建方式</h3>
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
              <p
                v-if="!pending && fields.organizationId"
                class="form-hint"
                role="status"
              >
                {{
                  loadingTemplates
                    ? "正在查询常用模板…"
                    : templateError
                      ? "模板暂时读不到，可以直接创建。"
                      : templates.length
                        ? "选模板可带入常用设置，只改这次活动也可以。"
                        : "还没有可用模板。选好活动类型就能继续。"
                }}
              </p>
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
          <re-col v-if="!useTemplate" :value="12" :xs="24">
            <el-form-item label="人数上限">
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
          <re-col v-else :value="24">
            <el-form-item label="常用模板" prop="templateVersionId">
              <el-select
                v-model="fields.templateVersionId"
                class="w-full"
                :loading="loadingTemplates"
                :disabled="!fields.organizationId || !!templateError"
                placeholder="选择适用于本次活动的模板版本"
              >
                <el-option
                  v-if="pending"
                  :value="fields.templateVersionId"
                  label="原已选模板版本（继续确认原请求）"
                />
                <el-option
                  v-for="t in templates"
                  :key="t.id"
                  :value="t.id"
                  :label="templateLabel(t)"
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
          <h3>时间与地点</h3>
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
          <re-col :value="8" :xs="24" :sm="12">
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
          <re-col :value="8" :xs="24" :sm="12">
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
          <re-col :value="8" :xs="24" :sm="24">
            <el-form-item label="报名截止（北京时间，可空）">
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
        <el-row :gutter="16">
          <re-col :value="16" :xs="24">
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
          <re-col :value="8" :xs="24">
            <el-form-item label="地点对谁可见" prop="visibility">
              <el-select
                v-model="fields.visibility"
                class="w-full"
                placeholder="请选择可见范围"
              >
                <el-option
                  v-for="option in visibilityOptions"
                  :key="option.value"
                  :value="option.value"
                  :label="option.label"
                />
              </el-select>
            </el-form-item>
          </re-col>
        </el-row>
      </section>

      <section class="form-section">
        <header class="form-section__head">
          <h3>报名与签到</h3>
          <span v-if="useTemplate">没有填写的设置沿用模板</span>
        </header>
        <ActivityInstanceSettings
          v-model:gender="settings.genderRequirementCode"
          v-model:insurance="settings.requiresInsurance"
          v-model:registration-mode="settings.registrationModeCode"
          v-model:visibility="settings.visibilityCode"
          v-model:location-required="settings.defaultLocationRequired"
          v-model:radius="settings.defaultCheckInRadiusMeters"
          :online="fields.isOnline"
          class="lg:grid-cols-3"
          :inheritable="useTemplate"
        />
      </section>

      <section class="form-section">
        <header class="form-section__head">
          <h3>活动介绍</h3>
          <span>均可留空，创建后仍可修改</span>
        </header>
        <el-row :gutter="16">
          <re-col :value="12" :xs="24">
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
          </re-col>
          <re-col :value="12" :xs="24">
            <el-form-item label="参与准备">
              <el-input
                v-model="fields.registrationNotes"
                type="textarea"
                :autosize="{ minRows: 3, maxRows: 8 }"
                maxlength="2000"
                show-word-limit
                placeholder="例如需携带的装备、着装要求"
              />
            </el-form-item>
          </re-col>
        </el-row>
        <el-form-item label="详情正文（Markdown）">
          <ActivityMarkdownEditor v-model="fields.content" :disabled="busy" />
        </el-form-item>
      </section>
    </el-form>
    <div class="srvf-dialog-actions flex flex-wrap justify-end gap-2">
      <el-button :disabled="busy" @click="emit('cancel')">{{
        pending ? "暂时关闭，稍后确认" : "取消"
      }}</el-button>
      <el-button
        type="primary"
        :loading="busy"
        :disabled="blocked || !canCreate"
        @click="submit"
        >{{ pending ? "继续确认创建结果" : "创建草稿并核对场次" }}</el-button
      >
    </div>
  </div>
</template>

<style scoped lang="scss">
.simple-create__intro {
  padding: 4px 16px 12px;
  margin-bottom: 20px;
  background: var(--el-fill-color-lighter);
  border-radius: var(--el-border-radius-base);

  :deep(.el-step__title) {
    font-size: var(--el-font-size-base);
    line-height: 32px;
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

  h3 {
    margin: 0;
    font-size: var(--el-font-size-base);
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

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
