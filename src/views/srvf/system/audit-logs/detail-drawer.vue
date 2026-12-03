<script setup lang="ts">
import { ref, onMounted } from "vue";
import {
  auditActorLabel,
  auditResourceLabel,
  eventLabel,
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

/** 打码后的 before/after 快照与 extra 元数据都是任意结构，统一走 JSON 缩进展示，不臆造字段级 diff。 */
function pretty(obj: Record<string, unknown> | null | undefined) {
  if (!obj) return null;
  return JSON.stringify(obj, null, 2);
}

async function load() {
  if (!props.id || !props.canRead()) return;
  loading.value = true;
  detail.value = null;
  failure.value = "";
  try {
    const { code, data } = await getAuditLogDetail(props.id);
    if (code === 0) detail.value = data;
    else failure.value = "查看审计记录详情失败";
  } catch (error) {
    failure.value = auditLogErrorMessage(error, "查看审计记录详情失败");
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-if="canRead()" v-loading="loading">
    <template v-if="detail">
      <el-descriptions :column="1" border>
        <el-descriptions-item label="时间（北京时间）">
          {{ formatAuditTime(detail.createdAt) }}
        </el-descriptions-item>
        <el-descriptions-item label="事件">
          {{ eventLabel(detail.event) }} · <code>{{ detail.event }}</code>
        </el-descriptions-item>
        <el-descriptions-item label="资源类型">
          {{ auditResourceLabel(detail.resourceType) }}
          <code
            v-if="
              auditResourceLabel(detail.resourceType) !== detail.resourceType
            "
          >
            {{ detail.resourceType }}
          </code>
        </el-descriptions-item>
        <el-descriptions-item label="资源 ID">
          {{ detail.resourceId ?? "—" }}
        </el-descriptions-item>
        <el-descriptions-item label="操作时角色">
          {{ auditActorLabel(detail.actorRoleSnap) }}
          <code v-if="detail.actorRoleSnap">{{ detail.actorRoleSnap }}</code>
        </el-descriptions-item>
        <el-descriptions-item label="结果">
          <el-tag :type="detail.success ? 'success' : 'danger'">
            {{ detail.success ? "成功" : "失败" }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="requestId">
          {{ detail.context.requestId }}
        </el-descriptions-item>
        <el-descriptions-item label="来源 IP">
          {{ detail.context.ip ?? "—" }}
        </el-descriptions-item>
        <el-descriptions-item label="User-Agent">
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
    </template>
    <p v-else-if="failure" role="alert">{{ failure }}</p>
  </div>
</template>

<style scoped lang="scss">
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
