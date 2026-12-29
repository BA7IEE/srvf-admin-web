<script setup lang="ts">
import { bizErrorMessage } from "@/api/srvf-error";
import { SrvfPermEmpty } from "@/srvf-kit";
import { computed, nextTick, onMounted, reactive, ref, watch } from "vue";
import type { FormInstance, FormRules } from "element-plus";
import { message } from "@/utils/message";
import {
  hasPerms,
  isCurrentSessionEpoch,
  recentSessionEpoch
} from "@/utils/auth";
import { getAdminMe } from "@/api/user";
import { createPrincipalSearch } from "./utils/create-binding";
import {
  explainAuthz,
  explainAuthzBatch,
  AUTHZ_REASON_LABEL,
  RESOURCE_TYPE_LABEL,
  type ExplainAuthzResult,
  type ExplainBatchItem,
  type ExplainBatchResultItem,
  type ExplainResourceType
} from "@/api/srvf-authz";

defineOptions({
  name: "SrvfAuthzExplainDrawer"
});

/**
 * 权限诊断抽屉（自 7.11.0 fork 移植，改指向新 srvf-authz.ts + 加 reason 中文映射）。
 * 蓝图 §7：诊断是排查工具，不是常规业务流——用法是"这人为什么做不了 X"一键查，
 * 入口放本页（角色绑定）头部按钮。deny 是 200 数据，不是异常。
 */
const canExplain = hasPerms("authz.explain.decision");
const canReadUsers = hasPerms("user.read.account");
const loading = ref(false);
const epoch = recentSessionEpoch.value;
const users = createPrincipalSearch(
  () => canExplain && canReadUsers && isCurrentSessionEpoch(epoch)
);
const selectedUser = ref<{ id: string; label: string }>();
const result = ref<ExplainAuthzResult | null>(null);
const formRef = ref<FormInstance>();

const form = reactive<{
  userId: string;
  action: string;
  resourceType: "" | ExplainResourceType;
  resourceId: string;
}>({
  userId: "",
  action: "activity.publish.record",
  resourceType: "",
  resourceId: ""
});

const rules: FormRules = {
  userId: [
    { required: true, message: "请选择要查询的账号", trigger: "change" }
  ],
  action: [
    {
      required: true,
      message: "请选择要检查的操作",
      trigger: "blur"
    }
  ]
};

const resourceTypeOptions = Object.entries(RESOURCE_TYPE_LABEL).map(
  ([value, label]) => ({ value, label })
);

const currentUserId = ref("");
const actions = new Map([
  ["activity.update.record", "修改活动"],
  ["activity.publish.record", "发布活动"],
  ["activity.cancel.record", "取消活动"],
  ["activity.delete.record", "删除活动"],
  ["activity-registration.read.record", "查看活动报名"],
  ["activity-registration.create.record", "新增活动报名"],
  ["activity-registration.approve.record", "通过活动报名"],
  ["activity-registration.reject.record", "拒绝活动报名"],
  ["activity-registration.cancel.record", "取消活动报名"],
  ["attendance.read.sheet", "查看考勤表"]
]);

watch(
  () => form.userId,
  id => {
    selectedUser.value = users.state.options.find(user => user.id === id);
  },
  { flush: "sync" }
);

function accountName(id: string) {
  const user = users.state.options.find(item => item.id === id);
  if (user) return user.label;
  if (selectedUser.value?.id === id) return selectedUser.value.label;
  return id === currentUserId.value && id ? "当前登录账号" : "指定账号";
}

function operationName(code: string) {
  return actions.get(code) ?? "其他操作";
}

const decisionTagType = computed(() =>
  result.value?.decision.allow ? "success" : "danger"
);
const decisionText = computed(() =>
  result.value?.decision.allow ? "允许" : "拒绝"
);
const reasonLabel = computed(() => {
  const r = result.value?.decision.reason;
  return r ? (AUTHZ_REASON_LABEL[r] ?? "具体原因请查看诊断详情") : "—";
});

function applyInitial() {
  result.value = null;
}

async function fillCurrentUserIfNeeded() {
  if (form.userId) return;
  try {
    const { code, data } = await getAdminMe();
    if (code === 0 && isCurrentSessionEpoch(epoch)) {
      currentUserId.value = data.userId;
      if (!form.userId) form.userId = data.userId;
    }
  } catch {
    // 当前身份获取失败时保留手填，不阻塞抽屉使用
  }
}

function loadUserOptions(q = "") {
  return users.search("USER", q);
}

function resetForm() {
  applyInitial();
  form.action = "activity.publish.record";
  form.resourceType = "";
  form.resourceId = "";
  nextTick(() => formRef.value?.clearValidate());
}

function submit() {
  if (!canExplain) return;
  formRef.value?.validate(async valid => {
    if (!valid) return;
    const hasResourceType = Boolean(form.resourceType);
    const hasResourceId = Boolean(form.resourceId.trim());
    if (hasResourceType !== hasResourceId) {
      message("记录类型和编号请同时填写，或同时留空。", {
        type: "warning"
      });
      return;
    }
    loading.value = true;
    result.value = null;
    try {
      const { code, data } = await explainAuthz({
        userId: form.userId.trim(),
        action: form.action.trim(),
        ...(hasResourceType && hasResourceId
          ? {
              resourceRef: {
                type: form.resourceType as ExplainResourceType,
                id: form.resourceId.trim()
              }
            }
          : {})
      });
      if (code === 0) result.value = data;
    } catch (error: any) {
      message(bizErrorMessage(error, "权限诊断失败"), {
        type: "error"
      });
    } finally {
      loading.value = false;
    }
  });
}

/* ============================================================================
 * 批量模式（explain-batch）
 * ==========================================================================
 * 排查「一批人为什么做不了同一件事」或「这个人对一串资源分别怎么判」时，
 * 逐条点单查太慢。批量一次问 ≤200 条，逐条独立判定、互不影响。
 *
 * 输入沿用本仓既有的「文本域逐行解析」范式（同批量标门槛），不引依赖：
 * 每行 `userId 空格或逗号 action [资源类型 资源ID]`，后两项可省。
 */
const BATCH_LIMIT = 200;

const batchRawText = ref("");
const batchLoading = ref(false);
const batchResults = ref<ExplainBatchResultItem[]>([]);
/** 解析时跳过的行（行号 + 原文），要显式回显——静默丢行是最难查的坑 */
const batchSkipped = ref<Array<{ line: number; raw: string }>>([]);

/** 逐行解析成请求项；空行与解析不出两段的行记入 skipped 回显。 */
function parseBatchInput(): ExplainBatchItem[] {
  const items: ExplainBatchItem[] = [];
  const skipped: Array<{ line: number; raw: string }> = [];
  batchRawText.value.split(/\r?\n/).forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) return;
    const parts = line.split(/[\s,，\t]+/).filter(Boolean);
    if (parts.length < 2) {
      skipped.push({ line: idx + 1, raw: line });
      return;
    }
    const [userId, action, resourceType, resourceId] = parts;
    items.push({
      userId,
      action,
      // 契约字段名是 type/id（不是 resourceType/resourceId）——已对 live 核实
      ...(resourceType && resourceId
        ? {
            resourceRef: {
              type: resourceType as ExplainResourceType,
              id: resourceId
            }
          }
        : {})
    });
  });
  batchSkipped.value = skipped;
  return items;
}

async function submitBatch() {
  const items = parseBatchInput();
  if (!items.length) {
    message("没有可查询的记录，请检查填写格式", { type: "warning" });
    return;
  }
  if (items.length > BATCH_LIMIT) {
    message(`一次最多诊断 ${BATCH_LIMIT} 条，当前 ${items.length} 条`, {
      type: "warning"
    });
    return;
  }
  batchLoading.value = true;
  batchResults.value = [];
  try {
    const { code, data } = await explainAuthzBatch(items);
    // deny 是 200 数据不是异常——整批成功即逐行展示各自结论
    if (code === 0) batchResults.value = data.items;
  } catch (error: any) {
    message(bizErrorMessage(error, "批量诊断失败"), { type: "error" });
  } finally {
    batchLoading.value = false;
  }
}

function resetBatch() {
  batchRawText.value = "";
  batchResults.value = [];
  batchSkipped.value = [];
}

/** 批量结果行的原因中文（未知项可在诊断详情核对） */
function batchReasonLabel(row: ExplainBatchResultItem) {
  return AUTHZ_REASON_LABEL[row.decision.reason] ?? "具体原因请查看诊断详情";
}

/** 当前模式：查一个账号 / 批量查询 */
const mode = ref<"single" | "batch">("single");

onMounted(async () => {
  applyInitial();
  await Promise.allSettled([fillCurrentUserIfNeeded(), loadUserOptions()]);
  nextTick(() => formRef.value?.clearValidate());
});
</script>

<template>
  <template v-if="canExplain">
    <el-alert
      class="mb-3"
      type="info"
      show-icon
      :closable="false"
      title="诊断说明"
      description="查看某个账号能否执行指定操作，以及允许或拒绝的原因。"
    />

    <!--
      这条区分是实测踩出来的（2026-08-01）：同一个已取消的活动，问「能不能发布」
      这里答「允许」，而列表上的发布按钮是灰的。两者问的不是同一件事——
      不写清楚，排查的人会以为哪边出了 bug。
    -->
    <el-alert
      class="mb-3"
      type="warning"
      show-icon
      :closable="false"
      title="有权限时，操作按钮也可能暂时不能用"
      description="这里仅检查账号权限。活动已取消或审核已结束时，即使有权限，也可能无法继续操作。"
    />

    <el-tabs v-model="mode" class="mb-2">
      <el-tab-pane label="查一个账号" name="single" />
      <el-tab-pane label="批量查询" name="batch" />
    </el-tabs>

    <template v-if="mode === 'batch'">
      <details>
        <summary>诊断详情（批量填写）</summary>
        <el-alert
          class="mb-3"
          type="info"
          show-icon
          :closable="false"
          title="一次查一批"
          :description="`每行填写账号编号、操作标识，也可再填记录类型和编号。用逗号、空格或制表符分隔。一次最多 ${BATCH_LIMIT} 条。`"
        />
        <el-input
          v-model="batchRawText"
          type="textarea"
          :rows="8"
          placeholder="每行输入一条要核对的记录"
        />
        <div class="mt-2">
          <el-button
            type="primary"
            :loading="batchLoading"
            @click="submitBatch"
          >
            批量诊断
          </el-button>
          <el-button @click="resetBatch">清空</el-button>
        </div>

        <el-alert
          v-if="batchSkipped.length"
          class="mt-3"
          type="warning"
          show-icon
          :closable="false"
          :title="`有 ${batchSkipped.length} 行没能解析，已跳过`"
        >
          <div class="text-xs">
            <div v-for="sk in batchSkipped" :key="sk.line">
              第 {{ sk.line }} 行：{{ sk.raw }}
            </div>
            <div class="mt-1">每行至少要写账号编号和操作标识。</div>
          </div>
        </el-alert>
      </details>
      <el-table
        v-if="batchResults.length"
        :data="batchResults"
        border
        size="small"
        class="mt-3"
        max-height="420"
      >
        <el-table-column type="index" label="序号" width="64" />
        <el-table-column label="账号" min-width="160">
          <template #default="{ row }">{{ accountName(row.userId) }}</template>
        </el-table-column>
        <el-table-column label="操作" min-width="160">
          <template #default="{ row }">{{
            operationName(row.action)
          }}</template>
        </el-table-column>
        <el-table-column label="结论" min-width="90">
          <template #default="{ row }">
            <el-tag
              :type="row.decision.allow ? 'success' : 'danger'"
              size="small"
            >
              {{ row.decision.allow ? "允许" : "拒绝" }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="原因" min-width="200">
          <template #default="{ row }">{{ batchReasonLabel(row) }}</template>
        </el-table-column>
        <el-table-column label="排查" min-width="160">
          <template #default="{ row }">
            <details>
              <summary>诊断详情</summary>
              <p>{{ row.userId }} · {{ row.action }}</p>
              <p>{{ row.decision.reason }}</p>
            </details>
          </template>
        </el-table-column>
      </el-table>
    </template>

    <el-form
      v-show="mode === 'single'"
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="96px"
    >
      <el-form-item label="查询账号" prop="userId">
        <el-select
          v-model="form.userId"
          filterable
          remote
          clearable
          value-on-clear=""
          :remote-method="loadUserOptions"
          :loading="users.state.loading"
          :no-data-text="
            users.state.failed ? '读取失败，请重新搜索' : '没有匹配的账号'
          "
          :placeholder="
            canReadUsers
              ? '搜索用户名、昵称、邮箱或手机号'
              : '可在诊断详情中填写账号编号'
          "
          class="w-full"
        >
          <template #label>{{ accountName(form.userId) }}</template>
          <el-option
            v-for="user in users.state.options"
            :key="user.id"
            :label="user.label"
            :value="user.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="检查操作" prop="action">
        <el-select
          v-model="form.action"
          filterable
          clearable
          placeholder="请选择要检查的操作"
          class="w-full"
        >
          <el-option
            v-if="form.action && !actions.has(form.action)"
            label="其他操作"
            :value="form.action"
          />
          <el-option
            v-for="[value, label] in actions"
            :key="value"
            :label="label"
            :value="value"
          />
        </el-select>
      </el-form-item>
      <details class="mb-3">
        <summary>诊断详情（手动填写或指定记录）</summary>
        <el-form-item label="账号编号">
          <el-input
            v-model="form.userId"
            clearable
            placeholder="可直接填写账号编号"
          />
        </el-form-item>
        <el-form-item label="操作标识">
          <el-input
            v-model="form.action"
            clearable
            placeholder="可直接填写其他操作标识"
          />
        </el-form-item>
        <el-form-item label="记录类型">
          <el-select
            v-model="form.resourceType"
            clearable
            filterable
            placeholder="留空时检查全队范围的权限"
            class="w-full"
          >
            <el-option
              v-for="item in resourceTypeOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="记录编号">
          <el-input
            v-model="form.resourceId"
            clearable
            placeholder="选择记录类型后填写对应编号"
          />
        </el-form-item>
      </details>
      <el-form-item>
        <el-button type="primary" :loading="loading" @click="submit">
          开始诊断
        </el-button>
        <el-button @click="resetForm">重置</el-button>
      </el-form-item>
    </el-form>

    <el-card v-if="result && mode === 'single'" shadow="never" class="mt-4">
      <template #header>
        <div class="authz-result-header">
          <span>诊断结果</span>
          <el-tag :type="decisionTagType">{{ decisionText }}</el-tag>
        </div>
      </template>

      <el-descriptions :column="1" border>
        <el-descriptions-item label="目标用户">
          {{ result.targetUser.username }}
        </el-descriptions-item>
        <el-descriptions-item label="判定原因">
          <el-tag :type="decisionTagType">{{ reasonLabel }}</el-tag>
        </el-descriptions-item>
      </el-descriptions>
      <details class="mt-3">
        <summary>诊断详情</summary>
        <el-descriptions :column="1" border>
          <el-descriptions-item label="账号编号">{{
            result.targetUser.id
          }}</el-descriptions-item>
          <el-descriptions-item label="角色与状态"
            >{{ result.targetUser.role }} /
            {{ result.targetUser.status }}</el-descriptions-item
          >
          <el-descriptions-item label="判定依据">
            {{ result.decision.reason }}
          </el-descriptions-item>
          <el-descriptions-item label="命中来源">
            <template v-if="result.decision.matchedGrant">
              <div>source：{{ result.decision.matchedGrant.source }}</div>
              <div v-if="result.decision.matchedGrant.roleCode">
                roleCode：{{ result.decision.matchedGrant.roleCode }}
              </div>
              <div>scopeType：{{ result.decision.matchedGrant.scopeType }}</div>
              <div v-if="result.decision.matchedGrant.scopeId">
                scopeId：{{ result.decision.matchedGrant.scopeId }}
              </div>
              <div v-if="result.decision.matchedGrant.bindingId">
                bindingId：{{ result.decision.matchedGrant.bindingId }}
              </div>
              <div v-if="result.decision.matchedGrant.positionAssignmentId">
                positionAssignmentId：{{
                  result.decision.matchedGrant.positionAssignmentId
                }}
              </div>
              <div v-if="result.decision.matchedGrant.supervisionAssignmentId">
                supervisionAssignmentId：{{
                  result.decision.matchedGrant.supervisionAssignmentId
                }}
              </div>
            </template>
            <span v-else>—</span>
          </el-descriptions-item>
          <el-descriptions-item label="资源解析">
            <template v-if="result.decision.resource">
              <div>
                resource：{{ result.decision.resource.resourceType }} /
                {{ result.decision.resource.resourceId }}
              </div>
              <div>
                organizationId：{{
                  result.decision.resource.organizationId ?? "—"
                }}
              </div>
              <div>
                activityId：{{ result.decision.resource.activityId ?? "—" }}
              </div>
              <div>
                ownerMemberId：{{
                  result.decision.resource.ownerMemberId ?? "—"
                }}
              </div>
              <div>
                ownerUserId：{{ result.decision.resource.ownerUserId ?? "—" }}
              </div>
              <div>
                statusCode：{{ result.decision.resource.statusCode ?? "—" }}
              </div>
            </template>
            <span v-else>—</span>
          </el-descriptions-item>
        </el-descriptions>
      </details>
    </el-card>
  </template>

  <SrvfPermEmpty v-else action="使用权限诊断" code="authz.explain.decision" />
</template>

<style scoped lang="scss">
.authz-result-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.reason-raw {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
