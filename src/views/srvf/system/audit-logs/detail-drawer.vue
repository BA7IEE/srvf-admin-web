<script lang="ts">
// A reopened drawer waits for the old read to settle, but never reuses its payload.
const pendingReads = new Map<string, Promise<void>>();
</script>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import {
  auditActorLabel,
  auditEvents,
  auditResources,
  formatAuditTime
} from "./utils/business";
import {
  getAuditLogDetail,
  auditLogErrorMessage,
  type AuditLogDetail
} from "@/api/srvf-audit-log";

defineOptions({
  name: "SrvfAuditLogDetailDrawer"
});

const props = defineProps<{ id: string; canRead: () => boolean }>();

const loading = ref(false);
const failure = ref("");
const detail = ref<AuditLogDetail | null>(null);
const retryable = ref(false);
const fallback = "查看审计记录详情失败";
let generation = 0;

function summaryLabel(
  code: string | null | undefined,
  label: (code: string) => string | undefined,
  unknown: string
) {
  return code?.trim() ? (label(code) ?? unknown) : "未记录";
}

function summaryTime(timestamp: string | null | undefined) {
  if (!timestamp?.trim()) return "未记录";
  if (Number.isNaN(Date.parse(timestamp))) return "未知时间";
  return formatAuditTime(timestamp);
}

function summaryRole(role: string | null | undefined) {
  if (!role?.trim()) return "未记录";
  const label = auditActorLabel(role);
  return label === "未识别角色" ? "未知角色" : label;
}

/** 打码后的 before/after 快照与 extra 元数据都是任意结构，统一走 JSON 缩进展示，不臆造字段级 diff。 */
function pretty(obj: Record<string, unknown> | null | undefined) {
  if (!obj) return null;
  return JSON.stringify(obj, null, 2);
}

function showReadFailure(error: unknown) {
  const response = (
    error as { response?: { status?: number; data?: { code?: unknown } } }
  )?.response;
  const code = Number(response?.data?.code);
  if (code === 14001 || code === 14101) {
    failure.value = auditLogErrorMessage(error, fallback);
  } else if (response?.status === 404) {
    failure.value = "这条审计记录不存在，可能列表已过期，请刷新后重试";
  } else if (response?.status === 403) {
    failure.value = "无权查看这条审计记录";
  } else {
    failure.value = auditLogErrorMessage(error, fallback);
    retryable.value = true;
  }
}

async function load() {
  const id = props.id;
  if (!id || !props.canRead() || loading.value) return;
  const request = ++generation;
  const isCurrent = () =>
    request === generation && id === props.id && props.canRead();

  loading.value = true;
  detail.value = null;
  failure.value = "";
  retryable.value = false;
  try {
    while (pendingReads.has(id)) {
      await pendingReads.get(id);
      if (!isCurrent()) return;
    }
    const read = getAuditLogDetail(id);
    const clearPending = () => {
      pendingReads.delete(id);
    };
    pendingReads.set(id, read.then(clearPending, clearPending));
    const response = await read;
    if (!isCurrent()) return;
    if (response.code === 0 && response.data?.id === id) {
      detail.value = response.data;
    } else {
      showReadFailure({ response: { data: { code: response.code } } });
    }
  } catch (error) {
    if (!isCurrent()) return;
    showReadFailure(error);
  } finally {
    if (request === generation) loading.value = false;
  }
}

watch(
  [() => props.id, props.canRead],
  () => {
    generation++;
    detail.value = null;
    failure.value = "";
    retryable.value = false;
    loading.value = false;
    void load();
  },
  { immediate: true, flush: "sync" }
);
onBeforeUnmount(() => {
  generation++;
});
</script>

<template>
  <div v-if="canRead()" v-loading="loading">
    <template v-if="detail">
      <el-descriptions :column="1" border>
        <el-descriptions-item label="事件">
          {{
            summaryLabel(
              detail.event,
              code => auditEvents.get(code),
              "未知事件"
            )
          }}
        </el-descriptions-item>
        <el-descriptions-item label="时间（北京时间）">
          {{ summaryTime(detail.createdAt) }}
        </el-descriptions-item>
        <el-descriptions-item label="结果">
          <el-tag
            v-if="typeof detail.success === 'boolean'"
            :type="detail.success ? 'success' : 'danger'"
          >
            {{ detail.success ? "成功" : "失败" }}
          </el-tag>
          <template v-else>
            {{ detail.success == null ? "未记录" : "未知结果" }}
          </template>
        </el-descriptions-item>
        <el-descriptions-item label="资源种类">
          {{
            summaryLabel(
              detail.resourceType,
              code => auditResources.get(code),
              "未知资源"
            )
          }}
        </el-descriptions-item>
        <el-descriptions-item label="操作角色">
          {{ summaryRole(detail.actorRoleSnap) }}
        </el-descriptions-item>
      </el-descriptions>

      <details class="audit-diagnostics">
        <summary>排查信息</summary>
        <el-descriptions :column="1" border>
          <el-descriptions-item label="事件原码">
            <code>{{ detail.event || "—" }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="资源原码">
            <code>{{ detail.resourceType || "—" }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="角色原码">
            <code>{{ detail.actorRoleSnap || "—" }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="资源 ID">
            {{ detail.resourceId ?? "—" }}
          </el-descriptions-item>
          <el-descriptions-item label="请求号">
            {{ detail.context.requestId }}
          </el-descriptions-item>
          <el-descriptions-item label="来源 IP">
            {{ detail.context.ip ?? "—" }}
          </el-descriptions-item>
          <el-descriptions-item label="客户端">
            {{ detail.context.ua ?? "—" }}
          </el-descriptions-item>
        </el-descriptions>

        <template v-if="pretty(detail.context.before)">
          <div class="section-title">操作前快照（打码后）</div>
          <pre class="json-block">{{ pretty(detail.context.before) }}</pre>
        </template>
        <template v-if="pretty(detail.context.after)">
          <div class="section-title">操作后快照（打码后）</div>
          <pre class="json-block">{{ pretty(detail.context.after) }}</pre>
        </template>
        <template v-if="pretty(detail.context.extra)">
          <div class="section-title">附加元数据</div>
          <pre class="json-block">{{ pretty(detail.context.extra) }}</pre>
        </template>
      </details>
    </template>
    <div v-else-if="failure">
      <p role="alert">{{ failure }}</p>
      <el-button v-if="retryable" :disabled="loading" @click="load">
        重试
      </el-button>
    </div>
  </div>
</template>

<style scoped lang="scss">
.audit-diagnostics {
  margin-top: 16px;
  overflow-wrap: anywhere;

  summary {
    padding: 8px 0;
    cursor: pointer;
  }

  summary:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: 2px;
  }
}

.section-title {
  margin: 16px 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.json-block {
  max-height: 240px;
  padding: 12px;
  overflow: auto;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}
</style>
