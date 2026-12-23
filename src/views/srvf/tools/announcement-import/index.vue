<script setup lang="ts">
import { businessMessage } from "@/api/srvf-error";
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
    .map(r =>
      businessMessage(
        r.bizCode,
        r.message,
        "请核对这一行的组织、职务和队员信息"
      )
    )
    .join("；");
}
function organizationName(code?: string) {
  if (!code) return "未指定";
  return (
    result.value?.organizations.find(item => item.row.code === code)?.row
      .name || "请在导入内容中核对"
  );
}
</script>

<template>
  <div class="announcement-import-page">
    <h1 class="srvf-page-title mb-2!">公告导入（一次性工具）</h1>
    <el-alert
      type="warning"
      :closable="false"
      show-icon
      title="首次建立组织或批量换届时使用"
    >
      <p>
        日常变更请到「组织与人事」办理。导入时先填上级组织，再填下级组织。任职和分管信息可以选择同批导入的组织。
        任职请填写本人的队员编号，分管请填写分管人的队员编号。姓名仅供核对。
      </p>
      <p class="mt-2">
        <strong>预览不会保存数据。</strong
        >请核对每行结果。遇到受阻项请先检查队员归属、所属组织及上级组织。
        确认执行后，只会保存符合条件的记录，已存在的行会跳过。
      </p>
    </el-alert>

    <el-card class="mt-4" shadow="never">
      <template #header>
        <span>导入内容</span>
      </template>
      <p>请展开下方区域，按示例粘贴公告内容，再点击预览。</p>
      <details>
        <summary class="cursor-pointer">技术详情（仅排查用）</summary>
        <el-input
          v-model="rawText"
          type="textarea"
          :rows="16"
          class="json-input"
          aria-label="公告导入内容"
          :placeholder="ANNOUNCEMENT_IMPORT_PLACEHOLDER"
        />
      </details>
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
        <span>{{ executed ? "执行结果" : "预览结果（尚未保存）" }}</span>
      </template>
      <div class="summary-row">
        <span>总行数 {{ result.summary.total }}</span>
        <span>{{ statusLabels.ok }} {{ result.summary.ok }}</span>
        <span>已存在（跳过） {{ result.summary.alreadyExists }}</span>
        <span>受阻 {{ result.summary.blocked }}</span>
        <span>待人工确认 {{ result.summary.needsManual }}</span>
      </div>

      <template v-if="result.organizations.length">
        <h4 class="srvf-subtitle">组织（{{ result.organizations.length }}）</h4>
        <el-table :data="result.organizations" size="small" border>
          <el-table-column label="上级组织" min-width="140"
            ><template #default="{ row }">{{
              organizationName(row.row.parentCode)
            }}</template></el-table-column
          >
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
          <el-table-column label="排查信息" min-width="180">
            <template #default="{ row }"
              ><details>
                <summary class="cursor-pointer">技术详情（仅排查用）</summary>
                <p>
                  组织编号：{{ row.row.code }}，上级编号：{{
                    row.row.parentCode || "未指定"
                  }}
                </p>
                <p v-if="executed && row.organizationId">
                  结果编号：{{ row.organizationId }}
                </p>
              </details></template
            >
          </el-table-column>
          <el-table-column label="原因" min-width="220">
            <template #default="{ row }">{{ issueText(row.reasons) }}</template>
          </el-table-column>
        </el-table>
      </template>

      <template v-if="result.positions.length">
        <h4 class="srvf-subtitle mt-4!">
          任职（{{ result.positions.length }}）
        </h4>
        <el-table :data="result.positions" size="small" border>
          <el-table-column
            prop="row.memberNo"
            label="队员编号"
            min-width="110"
          />
          <el-table-column prop="row.realName" label="姓名" min-width="90" />
          <el-table-column label="所属组织" min-width="140"
            ><template #default="{ row }">{{
              organizationName(row.row.orgCode)
            }}</template></el-table-column
          >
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
            label="建议队员编号"
            min-width="130"
            prop="suggestedMemberNo"
          />
          <el-table-column label="排查信息" min-width="180">
            <template #default="{ row }"
              ><details>
                <summary class="cursor-pointer">技术详情（仅排查用）</summary>
                <p>
                  组织编号：{{ row.row.orgCode }}，职务编号：{{
                    row.row.positionCode
                  }}
                </p>
                <p v-if="executed && row.positionAssignmentId">
                  结果编号：{{ row.positionAssignmentId }}
                </p>
              </details></template
            >
          </el-table-column>
          <el-table-column label="原因" min-width="220">
            <template #default="{ row }">{{ issueText(row.reasons) }}</template>
          </el-table-column>
        </el-table>
      </template>

      <template v-if="result.supervisions.length">
        <h4 class="srvf-subtitle mt-4!">
          分管（{{ result.supervisions.length }}）
        </h4>
        <el-table :data="result.supervisions" size="small" border>
          <el-table-column
            prop="row.supervisorMemberNo"
            label="分管人队员编号"
            min-width="140"
          />
          <el-table-column prop="row.realName" label="姓名" min-width="90" />
          <el-table-column label="所属组织" min-width="140"
            ><template #default="{ row }">{{
              organizationName(row.row.orgCode)
            }}</template></el-table-column
          >
          <el-table-column label="分管范围" min-width="140"
            ><template #default="{ row }">{{
              row.row.scopeMode === "TREE"
                ? "本组织和下级组织"
                : row.row.scopeMode === "EXACT"
                  ? "仅本组织"
                  : "未指定"
            }}</template></el-table-column
          >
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
            label="建议队员编号"
            min-width="130"
            prop="suggestedMemberNo"
          />
          <el-table-column label="排查信息" min-width="180">
            <template #default="{ row }"
              ><details>
                <summary class="cursor-pointer">技术详情（仅排查用）</summary>
                <p>组织编号：{{ row.row.orgCode }}</p>
                <p v-if="executed && row.supervisionAssignmentId">
                  结果编号：{{ row.supervisionAssignmentId }}
                </p>
              </details></template
            >
          </el-table-column>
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
  font-size: var(--srvf-text-body);
  color: var(--el-text-color-regular);
}

h4 {
  margin: 0 0 8px;
}
</style>
