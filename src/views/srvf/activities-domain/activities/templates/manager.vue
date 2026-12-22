<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { hasPerms } from "@/utils/auth";
import { getAdminMe } from "@/api/user";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  templatesApi,
  type TemplateOptions,
  type TemplateSummary,
  type TemplateDetails,
  type NewTemplate,
  type TemplateReceipt
} from "@/api/srvf-activity-templates";
import {
  registrationModeOptions,
  activityVisibilityOptions
} from "../components/participation-settings";
import {
  distinctOptions,
  templateNumber,
  starters,
  templateForm,
  templateDefinition,
  editableTemplate,
  validateTemplate,
  type TemplateForm
} from "./model";

const props = defineProps<{ userId: string }>();
const emit = defineEmits<{ changed: []; cancel: [] }>();
const canManage = computed(() => hasPerms("activity-template.manage.version"));
const options = ref<TemplateOptions>({ types: [], categories: [], roles: [] });
const categories = computed(() =>
  options.value.categories.filter(c => c.code !== "pending_classification")
);
type Status = TemplateSummary["statusCode"];
const labels: Record<Status, string> = {
  draft: "草稿",
  active: "已启用",
  retired: "已停用"
};
const filter = ref<Status | "">("");
const items = ref<TemplateSummary[]>([]);
const page = ref(1);
const size = 8;
const total = ref(0);
const busy = ref(false);
const error = ref("");
const failed = ref(false);
const form = ref<TemplateForm>();
const detail = ref<TemplateDetails>();
const version = ref(1);
const action = ref<"new" | "view" | "edit" | "version">("new");
const viewing = computed(() => action.value === "view");
const announce = ref("");
const identityError = ref(false);
function label(field: keyof TemplateOptions, code: string) {
  return (
    options.value[field].find(x => x.code === code)?.label ?? "未启用的选项"
  );
}
function back() {
  action.value = "new";
  detail.value = undefined;
  form.value = undefined;
  error.value = "";
}
async function load(target: number) {
  if (busy.value || identityError.value) return;
  busy.value = true;
  error.value = "";
  failed.value = false;
  try {
    const [catalog, list] = await Promise.all([
      templatesApi.options(),
      templatesApi.list({
        page: target,
        pageSize: size,
        statusCode: filter.value || undefined
      })
    ]);
    options.value = {
      types: distinctOptions(catalog.data.types),
      categories: distinctOptions(catalog.data.categories),
      roles: distinctOptions(catalog.data.roles)
    };
    items.value = list.data.items;
    page.value = target;
    total.value = list.data.total;
  } catch (e) {
    failed.value = true;
    error.value = bizErrorMessage(e, "暂时读不到常用模板");
    items.value = [];
    total.value = 0;
  } finally {
    busy.value = false;
  }
}
function create(starter?: (typeof starters)[number]) {
  if (!canManage.value || busy.value || failed.value || identityError.value)
    return;
  back();
  announce.value = "";
  form.value = templateForm(starter);
  if (!options.value.roles.some(r => r.code === form.value.role))
    form.value.role = "";
  version.value = 1;
}
async function inspect(row: TemplateSummary) {
  if (busy.value || identityError.value) return;
  busy.value = true;
  error.value = "";
  announce.value = "";
  try {
    detail.value = (await templatesApi.read(row.id)).data;
    form.value = editableTemplate(detail.value) ?? undefined;
    action.value = "view";
    version.value = detail.value.version;
  } catch (e) {
    error.value = bizErrorMessage(e, "读取模板失败");
  } finally {
    busy.value = false;
  }
}
async function newVersion() {
  const source = detail.value;
  if (!source || !form.value || !canManage.value || busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    let max = source.version;
    for (let n = 1; ; n++) {
      const { data } = await templatesApi.list({
        familyId: source.family.id,
        page: n,
        pageSize: 50
      });
      const rows: TemplateSummary[] = data.items;
      for (const row of rows) max = Math.max(max, row.version);
      if (n * data.pageSize >= data.total || !rows.length) break;
    }
    version.value = max + 1;
    action.value = "version";
  } catch (e) {
    error.value = bizErrorMessage(e, "读取已有版本失败");
  } finally {
    busy.value = false;
  }
}

type Change = () => Promise<{ data: TemplateReceipt }>;
let retry: Change | undefined;
const uncertain = ref(false);
const actionTitle = ref("");
async function write(send: Change, title: string) {
  if (!canManage.value || busy.value || identityError.value) return;
  busy.value = true;
  error.value = "";
  let started = false;
  let saved = false;
  try {
    if ((await getAdminMe()).data.userId !== props.userId) {
      identityError.value = true;
      error.value = "登录账号变了，请关闭窗口并刷新页面。";
      return;
    }
    started = true;
    const { data } = await send();
    retry = undefined;
    uncertain.value = false;
    announce.value =
      title +
      "成功，第 " +
      data.version +
      " 版" +
      labels[data.statusCode] +
      (data.statusCode === "draft" ? "。启用后各部门才能选用。" : "。");
    ElMessage.success(announce.value);
    emit("changed");
    saved = true;
  } catch (e) {
    const status = (e as { response?: { status?: number } })?.response?.status;
    if (started && (!status || status >= 500 || status === 408)) {
      retry = send;
      actionTitle.value = title;
      uncertain.value = true;
      error.value =
        "还没收到" + title + "的结果。请点重试，系统会核对同一次操作。";
    } else {
      error.value = bizErrorMessage(e, title + "失败，请返回列表核对最新版本");
    }
  } finally {
    busy.value = false;
  }
  if (saved) {
    back();
    filter.value = "";
    await load(1);
  }
}
function resend() {
  if (retry) void write(retry, actionTitle.value);
}
function save() {
  const data = form.value;
  const source = detail.value;
  if (!data || viewing.value || uncertain.value) return;
  error.value = validateTemplate(data, options.value);
  if (error.value) return;
  const operationKey = crypto.randomUUID();
  const definition = templateDefinition(data);
  if (action.value === "edit" && source?.statusCode === "draft") {
    const input = {
      operationKey,
      definition,
      expectedDefinitionHash: source.definitionHash
    };
    void write(() => templatesApi.save(source.id, input), "保存草稿");
  } else if (action.value === "new" || (action.value === "version" && source)) {
    const input: NewTemplate = {
      operationKey,
      definition,
      version: version.value,
      activityTypeCode: data.type,
      effectiveFrom: new Date().toISOString(),
      ...(source
        ? { familyId: source.family.id }
        : {
            code: "shared_" + operationKey.replaceAll("-", ""),
            name: data.name.trim(),
            categoryCode: data.category
          })
    };
    void write(() => templatesApi.create(input), "保存草稿");
  }
}
async function changeStatus() {
  const source = detail.value;
  if (
    !source ||
    !form.value ||
    !viewing.value ||
    source.statusCode === "retired" ||
    !canManage.value ||
    busy.value ||
    uncertain.value
  )
    return;
  const activate = source.statusCode === "draft";
  const title = activate ? "启用模板" : "停用模板";
  const message = activate
    ? "各部门有活动创建权限和发起资格的队员都能选用这一版。其他已启用版本会继续保留。"
    : "停用后不能重新启用这一版。各部门用它创建的未发布草稿将无法继续编辑或送审，请先处理完这些草稿。已发布的活动保留原配置。";
  try {
    await ElMessageBox.confirm(
      message,
      title +
        " · " +
        source.name +
        " 第 " +
        source.version +
        " 版 · " +
        templateNumber(source),
      { confirmButtonText: title, cancelButtonText: "取消", type: "warning" }
    );
  } catch {
    return;
  }
  const input = {
    operationKey: crypto.randomUUID(),
    expectedDefinitionHash: source.definitionHash
  };
  const send = activate ? templatesApi.activate : templatesApi.retire;
  await write(() => send(source.id, input), title);
}
onMounted(() => load(1));
async function canClose() {
  if (busy.value) return false;
  if (!uncertain.value) return true;
  try {
    await ElMessageBox.confirm(
      "建议先重试上次操作。关闭后请先在列表核对结果，避免重复新建。",
      "操作结果还未确认",
      {
        confirmButtonText: "仍要关闭",
        cancelButtonText: "返回核对",
        type: "warning"
      }
    );
    return true;
  } catch {
    return false;
  }
}
defineExpose({ canClose });
</script>

<template>
  <section v-loading="busy" class="template-manager">
    <template v-if="!form && !detail">
      <p>
        模板启用后，各部门有活动创建权限和发起资格的队员都能选用。手机套用模板还需全局活动创建权限，普通队员可使用快速创建。
      </p>
      <div v-if="canManage && !failed && !identityError" class="template-block">
        <h3>新建常用模板</h3>
        <p class="hint">
          点一个常用类型带入初始值，核对后保存。这里只设置单场次、单岗位、先到先得的活动。
        </p>
        <div class="actions">
          <el-button
            v-for="starter in starters"
            :key="starter.type"
            :disabled="
              !options.types.some(t => t.code === starter.type) ||
              !categories.some(c => c.code === starter.category)
            "
            @click="create(starter)"
            >{{ starter.name }}</el-button
          >
          <el-button type="primary" plain @click="create()"
            >自定义模板</el-button
          >
        </div>
      </div>
      <el-alert
        v-if="announce"
        :title="announce"
        :closable="false"
        type="success"
      />
      <div class="list-heading">
        <h3>共用模板</h3>
        <el-select
          v-model="filter"
          aria-label="按状态筛选模板"
          placeholder="全部状态"
          :empty-values="[null, undefined]"
          :disabled="busy || identityError"
          @change="load(1)"
        >
          <el-option value="" label="全部状态" />
          <el-option
            v-for="(status, code) in labels"
            :key="code"
            :value="code"
            :label="status"
          />
        </el-select>
      </div>
      <p v-if="!items.length && !failed && !busy" class="hint">
        这里还没有符合条件的模板。发起活动时可以直接创建。
      </p>
      <article v-for="row in items" :key="row.id" class="template-row">
        <div>
          <strong>{{ row.name }}</strong> · 第 {{ row.version }} 版 ·
          {{ templateNumber(row) }}
          <p class="hint">
            {{ label("categories", row.family.categoryCode) }} /
            {{ label("types", row.activityTypeCode) }}
          </p>
        </div>
        <el-tag :type="row.statusCode === 'active' ? 'success' : 'info'">{{
          labels[row.statusCode]
        }}</el-tag>
        <el-button
          type="primary"
          link
          :disabled="identityError"
          @click="inspect(row)"
          >{{ canManage ? "查看与维护" : "查看" }}</el-button
        >
      </article>
      <el-pagination
        v-if="total > size"
        :total="total"
        :current-page="page"
        :page-size="size"
        :disabled="busy || identityError"
        layout="prev, pager, next"
        :pager-count="5"
        @current-change="load"
      />
      <el-button v-if="failed" @click="load(1)">重新加载</el-button>
    </template>
    <template v-else>
      <h3>
        {{ action === "new" ? "新建模板" : detail?.name }} · 第 {{ version }} 版
        <small v-if="detail"> · {{ templateNumber(detail) }}</small>
        <el-tag v-if="detail && viewing">{{
          labels[detail.statusCode]
        }}</el-tag>
      </h3>
      <template v-if="viewing && detail">
        <p>
          {{ label("categories", detail.family.categoryCode) }} /
          {{ label("types", detail.activityTypeCode) }}
        </p>
        <template v-if="form">
          <p>
            {{ form.duration }} 分钟 · {{ form.position }}（{{
              label("roles", form.role)
            }}） ·
            {{ form.capacity == null ? "不限人数" : form.capacity + " 人" }}
          </p>
          <p>
            {{
              registrationModeOptions.find(o => o.value === form.registration)
                ?.label
            }}
            ·
            {{
              activityVisibilityOptions.find(o => o.value === form.visibility)
                ?.label
            }}
            · {{ form.insurance ? "要求保险" : "不要求保险" }}
          </p>
          <p v-if="form.description">活动简介　{{ form.description }}</p>
          <p v-if="form.notes">报名须知　{{ form.notes }}</p>
        </template>
        <el-alert
          v-else
          title="此版本另有专门设置。这里仅显示基本信息，以免改掉原有配置。"
          :closable="false"
          type="info"
        />
      </template>
      <el-form
        v-else-if="form"
        label-position="top"
        :disabled="busy || uncertain || identityError"
        class="editor"
        @submit.prevent
      >
        <p class="hint full-row">
          模板名称和分类保存后不能修改。分类只用来整理模板，活动按所选的活动类型统计。创建单场次活动时，时间以发起人填写的起止时间为准。
        </p>
        <el-form-item label="模板名称" required
          ><el-input
            v-model="form.name"
            maxlength="100"
            :disabled="!!detail"
            placeholder="例如周末训练"
        /></el-form-item>
        <el-form-item label="模板分类" required>
          <el-select v-model="form.category" :disabled="!!detail" filterable>
            <el-option
              v-for="opt in categories"
              :key="opt.code"
              :value="opt.code"
              :label="opt.label"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="活动类型" required>
          <el-select
            v-model="form.type"
            :disabled="action === 'edit'"
            filterable
          >
            <el-option
              v-for="opt in options.types"
              :key="opt.code"
              :value="opt.code"
              :label="opt.label"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="默认时长（分钟）" required>
          <el-input-number
            v-model="form.duration"
            :min="1"
            :max="1440"
            :precision="0"
          />
        </el-form-item>
        <el-form-item label="岗位名称" required
          ><el-input v-model="form.position" maxlength="200"
        /></el-form-item>
        <el-form-item label="考勤角色" required>
          <el-select v-model="form.role" filterable>
            <el-option
              v-for="opt in options.roles"
              :key="opt.code"
              :value="opt.code"
              :label="opt.label"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="名额（留空不限）"
          ><el-input-number
            v-model="form.capacity"
            :min="1"
            :max="2147483647"
            :precision="0"
            :controls="false"
            placeholder="不限人数"
        /></el-form-item>
        <el-form-item label="是否要求保险"
          ><el-switch
            v-model="form.insurance"
            active-text="要求"
            inactive-text="不要求"
        /></el-form-item>
        <el-form-item label="报名方式">
          <el-select v-model="form.registration"
            ><el-option
              v-for="o in registrationModeOptions"
              :key="o.value"
              v-bind="o"
          /></el-select>
        </el-form-item>
        <el-form-item label="活动可见范围">
          <el-select v-model="form.visibility"
            ><el-option
              v-for="o in activityVisibilityOptions"
              :key="o.value"
              v-bind="o"
          /></el-select>
        </el-form-item>
        <el-form-item label="活动简介"
          ><el-input
            v-model="form.description"
            type="textarea"
            maxlength="500"
            show-word-limit
        /></el-form-item>
        <el-form-item label="报名须知"
          ><el-input
            v-model="form.notes"
            type="textarea"
            maxlength="500"
            show-word-limit
        /></el-form-item>
      </el-form>
    </template>
    <el-alert
      v-if="error"
      :title="error"
      role="alert"
      type="error"
      :closable="false"
    />
    <div class="actions footer">
      <el-button
        v-if="uncertain"
        type="primary"
        :disabled="busy || identityError"
        @click="resend"
        >重试上次操作</el-button
      >
      <el-button
        v-if="(!detail && !form) || identityError || uncertain"
        :disabled="busy"
        @click="emit('cancel')"
        >关闭</el-button
      >
      <template v-else>
        <el-button :disabled="busy" @click="back">返回列表</el-button>
        <template v-if="canManage && form && !busy">
          <el-button v-if="!viewing" type="primary" @click="save"
            >保存草稿</el-button
          >
          <template v-else-if="detail">
            <el-button
              v-if="detail.statusCode === 'draft'"
              @click="action = 'edit'"
              >编辑草稿</el-button
            >
            <el-button v-else @click="newVersion">新建版本</el-button>
            <el-button
              v-if="detail.statusCode !== 'retired'"
              :type="detail.statusCode === 'draft' ? 'primary' : 'danger'"
              @click="changeStatus"
            >
              {{ detail.statusCode === "draft" ? "启用模板" : "停用模板" }}
            </el-button>
          </template>
        </template>
      </template>
    </div>
  </section>
</template>
<style scoped>
.template-manager {
  display: grid;
  gap: 16px;
  overflow-wrap: anywhere;
}

h3 {
  font-size: 16px;
  font-weight: 600;
}

.hint {
  font-size: 14px;
  color: var(--el-text-color-regular);
}

.template-block {
  padding: 14px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
}

.template-block .hint {
  margin: 6px 0 12px;
}

.list-heading,
.actions,
.template-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
}

.list-heading {
  justify-content: space-between;
}

.list-heading .el-select {
  width: 140px;
}

.template-row {
  padding: 10px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.template-row > div {
  flex: 1 1 220px;
}

.actions :deep(.el-button) {
  margin: 0;
}

.full-row {
  grid-column: 1/-1;
  margin-bottom: 14px;
}

.editor {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 20px;
}

.editor :deep(.el-input-number) {
  width: 100%;
}

.footer {
  justify-content: flex-end;
}

@media (width <= 600px) {
  .editor {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
