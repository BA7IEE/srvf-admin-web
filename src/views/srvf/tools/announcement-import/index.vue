<script setup lang="ts">
import { computed } from "vue";
import {
  IMPORT_ROW_STATUS_LABEL,
  IMPORT_ROW_STATUS_TAG
} from "@/api/srvf-announcement-import";
import { SrvfStatusTag } from "@/srvf-kit";
import {
  useAnnouncementImport,
  ANNOUNCEMENT_IMPORT_PLACEHOLDER
} from "./utils/hook";

defineOptions({
  name: "SrvfAnnouncementImport"
});

const {
  canPreview,
  canExecute,
  rawText,
  parseError,
  previewing,
  executing,
  result,
  readyToExecute,
  runPreview,
  runExecute
} = useAnnouncementImport();

const executed = computed(() => result.value?.phase === "executed");
const statusLabels = computed(() =>
  executed.value
    ? { ...IMPORT_ROW_STATUS_LABEL, ok: "已创建" }
    : IMPORT_ROW_STATUS_LABEL
);
function issueText(reasons: { bizCode: number | null; message: string }[]) {
  if (!reasons.length) return "—";
  return reasons
    .map(r => (r.bizCode ? `${r.message}（${r.bizCode}）` : r.message))
    .join("；");
}
</script>

<template>
  <div class="announcement-import-page">
    <h1 class="srvf-page-title mb-2!">公告导入（一次性工具）</h1>
    <el-alert
      type="warning"
      :closable="false"
      show-icon
      title="适用于初始化或批量换届"
    >
      <p>
        日常变更请到「组织与人事」办理。导入公告时，先填父组织再填子组织，任职和分管可引用同批次的组织。
        任职填写队员编号 <code>memberNo</code>，分管填写
        <code>supervisorMemberNo</code>，姓名仅供核对。
      </p>
      <p class="mt-2">
        <strong>预览不会保存数据。</strong
        >请核对每行结果。遇到受阻项请先检查队员归属、组织代码及上级组织。
        确认执行后，只有符合条件的行会写入，已存在的行会跳过。
      </p>
    </el-alert>

    <el-card class="mt-4" shadow="never">
      <template #header>
        <span>结构化 JSON</span>
      </template>
      <el-input
        v-model="rawText"
        type="textarea"
        :rows="16"
        class="json-input"
        aria-label="结构化 JSON"
        :placeholder="ANNOUNCEMENT_IMPORT_PLACEHOLDER"
      />
      <el-alert
        v-if="parseError"
        class="mt-2"
        type="error"
        :closable="false"
        :title="parseError"
      />
      <div class="mt-3 action-bar">
        <el-button
          type="primary"
          :loading="previewing"
          :disabled="!canPreview || executing"
          @click="runPreview"
        >
          预览
        </el-button>
        <el-button
          type="danger"
          :loading="executing"
          :disabled="!readyToExecute"
          @click="runExecute"
        >
          确认执行
        </el-button>
        <span v-if="!executing && readyToExecute" class="action-hint"
          >预览完成，请核对逐行结果后再执行。</span
        >
        <span
          v-if="
            !readyToExecute &&
            canExecute &&
            !executing &&
            !previewing &&
            !executed
          "
          class="action-hint"
        >
          执行前请先预览，修改内容后需重新预览。
        </span>
      </div>
    </el-card>

    <el-card v-if="result" class="mt-4" shadow="never">
      <template #header>
        <span>{{ executed ? "执行结果" : "预览结果（尚未写入）" }}</span>
      </template>
      <div class="summary-row">
        <span>总行数 {{ result.summary.total }}</span>
        <span>{{ statusLabels.ok }} {{ result.summary.ok }}</span>
        <span>已存在（跳过） {{ result.summary.alreadyExists }}</span>
        <span>受阻 {{ result.summary.blocked }}</span>
        <span>待人工确认 {{ result.summary.needsManual }}</span>
      </div>

      <template v-if="result.organizations.length">
        <h4>组织节点（{{ result.organizations.length }}）</h4>
        <el-table :data="result.organizations" size="small" border>
          <el-table-column prop="row.code" label="code" min-width="140" />
          <el-table-column
            prop="row.parentCode"
            label="parentCode"
            min-width="140"
          />
          <el-table-column prop="row.name" label="组名" min-width="120" />
          <el-table-column label="状态" width="110">
            <template #default="{ row }">
              <SrvfStatusTag
                :value="row.status"
                :label-dict="statusLabels"
                :tag-dict="IMPORT_ROW_STATUS_TAG"
                size="small"
              />
            </template>
          </el-table-column>
          <el-table-column
            v-if="executed"
            label="结果 ID"
            min-width="160"
            prop="organizationId"
          />
          <el-table-column label="原因" min-width="220">
            <template #default="{ row }">{{ issueText(row.reasons) }}</template>
          </el-table-column>
        </el-table>
      </template>

      <template v-if="result.positions.length">
        <h4 class="mt-4">任职（{{ result.positions.length }}）</h4>
        <el-table :data="result.positions" size="small" border>
          <el-table-column
            prop="row.memberNo"
            label="memberNo"
            min-width="110"
          />
          <el-table-column prop="row.realName" label="姓名" min-width="90" />
          <el-table-column prop="row.orgCode" label="orgCode" min-width="140" />
          <el-table-column
            prop="row.positionCode"
            label="positionCode"
            min-width="120"
          />
          <el-table-column label="状态" width="110">
            <template #default="{ row }">
              <SrvfStatusTag
                :value="row.status"
                :label-dict="statusLabels"
                :tag-dict="IMPORT_ROW_STATUS_TAG"
                size="small"
              />
            </template>
          </el-table-column>
          <el-table-column
            label="建议 memberNo"
            min-width="130"
            prop="suggestedMemberNo"
          />
          <el-table-column
            v-if="executed"
            label="结果 ID"
            min-width="160"
            prop="positionAssignmentId"
          />
          <el-table-column label="原因" min-width="220">
            <template #default="{ row }">{{ issueText(row.reasons) }}</template>
          </el-table-column>
        </el-table>
      </template>

      <template v-if="result.supervisions.length">
        <h4 class="mt-4">分管（{{ result.supervisions.length }}）</h4>
        <el-table :data="result.supervisions" size="small" border>
          <el-table-column
            prop="row.supervisorMemberNo"
            label="supervisorMemberNo"
            min-width="140"
          />
          <el-table-column prop="row.realName" label="姓名" min-width="90" />
          <el-table-column prop="row.orgCode" label="orgCode" min-width="140" />
          <el-table-column
            prop="row.scopeMode"
            label="scopeMode"
            min-width="90"
          />
          <el-table-column label="状态" width="110">
            <template #default="{ row }">
              <SrvfStatusTag
                :value="row.status"
                :label-dict="statusLabels"
                :tag-dict="IMPORT_ROW_STATUS_TAG"
                size="small"
              />
            </template>
          </el-table-column>
          <el-table-column
            label="建议 memberNo"
            min-width="130"
            prop="suggestedMemberNo"
          />
          <el-table-column
            v-if="executed"
            label="结果 ID"
            min-width="160"
            prop="supervisionAssignmentId"
          />
          <el-table-column label="原因" min-width="220">
            <template #default="{ row }">{{ issueText(row.reasons) }}</template>
          </el-table-column>
        </el-table>
      </template>
    </el-card>
  </div>
</template>

<style lang="scss" scoped>
.announcement-import-page {
  padding: 16px;

  p {
    margin: 0;
    line-height: 1.7;
  }
}

.json-input :deep(textarea) {
  font-family:
    ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  font-size: 12px;
}

.action-bar {
  display: flex;
  gap: 12px;
  align-items: center;
}

.action-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.summary-row {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin-bottom: 16px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}

h4 {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
}
</style>
