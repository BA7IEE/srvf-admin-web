<script setup lang="ts">
import ApplicationActions, {
  type ApplicationAction
} from "../application-actions.vue";
import { bizErrorMessage } from "@/api/srvf-error";
import { computed, h, ref, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { PureTableBar } from "@/components/RePureTableBar";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { SrvfDetailShell, SrvfPermEmpty, SrvfStatusTag } from "@/srvf-kit";
import {
  getRecruitmentCycle,
  updateRecruitmentCycle,
  getPublicityList,
  CYCLE_STATUS_LABEL,
  APP_STATUS_LABEL,
  APP_STATUS_TAG,
  type RecruitmentCycle,
  type RecruitmentApplication,
  type PublicityList
} from "@/api/srvf-recruitment";
import CycleForm, { type CycleFormModel } from "./form.vue";
import { useRecruitmentApplications } from "../applications/utils/hook";
import ApplicationDetail from "../applications/detail.vue";
import { useRecruitmentTools } from "./utils/tools-hook";
import { recruitmentReturnSource } from "./utils/navigation";

import EditPen from "~icons/ep/edit-pen";
import DownloadLine from "~icons/ri/download-2-line";
import CheckboxMultiple from "~icons/ri/checkbox-multiple-line";

defineOptions({
  name: "SrvfRecruitmentCycleCockpit"
});

const route = useRoute();
const router = useRouter();
const cycleId = route.params.id as string;
const returnSource = computed(() => recruitmentReturnSource(router));

function returnFromCockpit() {
  if (returnSource.value) router.back();
  else router.replace({ name: "SrvfRecruitmentCycles" });
}

/* ----------------------------- 头部：轮次信息 + 动作 ----------------------------- */
const cycle = ref<RecruitmentCycle | null>(null);
const cycleLoading = ref(false);
const formRef = ref();

const canUpdate = hasPerms("recruitment-cycle.update.record");
const canPromote = hasPerms("recruitment-application.promote.member");
const canReadApp = hasPerms("recruitment-application.read.record");

function cycleStatusText(code?: string) {
  return (code && CYCLE_STATUS_LABEL[code]) ?? "状态待核对";
}

async function fetchCycle() {
  cycleLoading.value = true;
  try {
    const { code, data } = await getRecruitmentCycle(cycleId);
    if (code === 0) cycle.value = data;
  } catch (error: any) {
    message(bizErrorMessage(error, "加载招新轮次失败"), {
      type: "error"
    });
  } finally {
    cycleLoading.value = false;
  }
}

/** 开启 / 关闭本轮（PATCH statusCode；开 open 要求当前无其它 open 轮,后端裁决） */
function handleToggleStatus() {
  if (!cycle.value) return;
  const next = cycle.value.statusCode === "open" ? "closed" : "open";
  const action = next === "open" ? "开启" : "关闭";
  ElMessageBox.confirm(
    `确定${next === "open" ? "开放" : "关闭"}「${cycle.value.year} · ${cycle.value.name}」的报名入口吗？`,
    next === "open" ? "开放报名" : "关闭报名",
    { confirmButtonText: "确定", cancelButtonText: "取消", type: "warning" }
  )
    .then(async () => {
      try {
        await updateRecruitmentCycle(cycleId, { statusCode: next });
        message(`${action}成功`, { type: "success" });
        fetchCycle();
      } catch (error: any) {
        message(bizErrorMessage(error, `${action}失败`), {
          type: "error"
        });
      }
    })
    .catch(() => {});
}

/** 编辑轮次设置（容量/见面会/QQ 群）；复用 CycleForm 编辑态 */
function openEditDialog() {
  if (!cycle.value) return;
  const c = cycle.value;
  addDialog({
    title: "编辑招新轮次",
    width: "600px",
    draggable: true,
    fullscreen: deviceDetection(),
    fullscreenIcon: true,
    closeOnClickModal: false,
    sureBtnLoading: true,
    props: {
      formInline: {
        isEdit: true,
        year: c.year,
        name: c.name,
        capacity: c.capacity ?? undefined,
        meetingInfo: c.meetingInfo ?? "",
        qqGroup: c.qqGroup ?? ""
      } as CycleFormModel
    },
    contentRenderer: () => h(CycleForm, { ref: formRef }),
    beforeSure: (done, { options, closeLoading }) => {
      const curData = options.props.formInline as CycleFormModel;
      formRef.value.getRef().validate(async (valid: boolean) => {
        if (!valid) {
          closeLoading();
          return;
        }
        try {
          await updateRecruitmentCycle(cycleId, {
            ...(curData.capacity != null ? { capacity: curData.capacity } : {}),
            meetingInfo: curData.meetingInfo,
            qqGroup: curData.qqGroup
          });
          message("修改成功", { type: "success" });
          done();
          fetchCycle();
        } catch (error: any) {
          message(bizErrorMessage(error, "保存失败"), {
            type: "error"
          });
          closeLoading();
        }
      });
    }
  });
}

/** 招新工作台补件：stats + 发号预检(替代原简单确认框) + 批量标门槛 + 导出 */
const {
  canReadStats: toolsCanReadStats,
  canMarkThreshold: toolsCanMarkThreshold,
  canExport: toolsCanExport,
  stats,
  statsLoading,
  loadStats,
  precheckVisible,
  precheckLoading,
  precheckData,
  openPrecheck,
  skipReasonLabel,
  confirmPromote,
  batchMarkVisible,
  batchMarkSubmitting,
  batchMarkResult,
  batchMarkThresholdCode,
  batchMarkCompleted,
  batchMarkRawText,
  MANUAL_THRESHOLD_CODES,
  THRESHOLD_LABEL: toolsThresholdLabel,
  openBatchMark,
  submitBatchMark,
  exportLoading,
  exportFilterOptions,
  handleExport
} = useRecruitmentTools(cycleId, () => {
  void appOnSearch();
  void loadStats();
});

/** 发号预检确认后才真正调用 promote,并刷新轮次 + 报名列表 + stats */
function handlePromoteConfirmed() {
  confirmPromote(() => {
    fetchCycle();
    appOnSearch();
    loadStats();
  });
}

/* ----------------------------- 公示名单 drawer ----------------------------- */
const publicityVisible = ref(false);
const publicityLoading = ref(false);
const publicityData = ref<PublicityList | null>(null);

async function openPublicity() {
  publicityVisible.value = true;
  publicityLoading.value = true;
  publicityData.value = null;
  try {
    const { code, data } = await getPublicityList(cycleId);
    if (code === 0) publicityData.value = data;
  } catch (error: any) {
    message(bizErrorMessage(error, "加载公示名单失败"), {
      type: "error"
    });
  } finally {
    publicityLoading.value = false;
  }
}

const {
  canRead: appCanRead,
  loading: appLoading,
  statusFilter: appStatusFilter,
  statusOptions: appStatusOptions,
  riskFilter: appRiskFilter,
  riskOptions: appRiskOptions,
  reasonFilter: appReasonFilter,
  reasonOptions: appReasonOptions,
  riskMeta: appRiskMeta,
  onRiskChange: appOnRiskChange,
  promotingId: appPromotingId,
  columns: appColumns,
  dataList: appDataList,
  pagination: appPagination,
  detailVisible: appDetailVisible,
  detailLoading: appDetailLoading,
  detailData: appDetailData,
  refreshAfterCertificateChange: appRefreshAfterCertificateChange,
  canMarkThreshold: appCanMarkThreshold,
  onSearch: appOnSearch,
  loadFailed: appLoadFailed,
  retryFailedLoad: appRetryFailedLoad,
  onFilterChange: appOnFilterChange,
  canDoEvaluate: appCanDoEvaluate,
  canDoResolve: appCanDoResolve,
  canDoUpdate: appCanDoUpdate,
  canDoPromoteSingle: appCanDoPromoteSingle,
  canUpdate: appCanUpdate,
  canPromoteSingle: appCanPromoteSingle,
  canReadSensitive: appCanReadSensitive,
  openProfileForm: appOpenProfileForm,
  handlePromoteSingle: appHandlePromoteSingle,
  openDetail: appOpenDetail,
  handleMarkThreshold: appHandleMarkThreshold,
  handleEvaluate: appHandleEvaluate,
  handleResolve: appHandleResolve,
  openIdCardImage: appOpenIdCardImage,
  goMember: appGoMember,
  handleSizeChange: appHandleSizeChange,
  handleCurrentChange: appHandleCurrentChange
} = useRecruitmentApplications(cycleId, issued => {
  if (issued) void fetchCycle();
  void loadStats();
});

function actionsFor(row: RecruitmentApplication): ApplicationAction[] {
  const actions: ApplicationAction[] = [];
  if (appCanDoEvaluate(row)) {
    actions.push(
      {
        label: "评定通过",
        type: "primary",
        run: () => appHandleEvaluate(row, true)
      },
      {
        label: "淘汰",
        type: "danger",
        run: () => appHandleEvaluate(row, false)
      }
    );
  }
  if (appCanDoResolve(row)) {
    if (row.statusCode !== "mismatch")
      actions.push({
        label: "人工通过",
        type: "primary",
        run: () => appHandleResolve(row, true)
      });
    actions.push({
      label: "人工驳回",
      type: "danger",
      run: () => appHandleResolve(row, false)
    });
  }
  if (appCanDoPromoteSingle(row))
    actions.push({
      label: "单人建档",
      type: "primary",
      disabled: Boolean(appPromotingId.value),
      run: () =>
        appHandlePromoteSingle(
          row.id,
          row.realName ?? row.tempNo ?? "报名人姓名暂不可用"
        )
    });
  if (appCanDoUpdate(row))
    actions.push({ label: "修改资料", run: () => appOpenProfileForm(row.id) });
  if (row.hasIdCardImage && appCanReadSensitive)
    actions.push({ label: "证件照", run: () => appOpenIdCardImage(row) });
  if (row.promotedMemberId && hasPerms("member.read.record"))
    actions.push({ label: "查看队员", run: () => appGoMember(row) });
  return actions;
}

const applicationList = ref<HTMLElement>();
function filterApplications(status: string) {
  appRiskFilter.value = "";
  appReasonFilter.value = "";
  appStatusFilter.value = status;
  appOnFilterChange();
  applicationList.value?.scrollIntoView({ block: "start" });
}

onMounted(() => {
  const status = route.query.status;
  if (
    typeof status === "string" &&
    appStatusOptions.value.some(o => o.value === status)
  )
    appStatusFilter.value = status;
  fetchCycle();
  appOnSearch();
  loadStats();
});
const matchDescriptions = new Map([
  ["no-match", "没有找到报名记录"],
  ["ambiguous", "找到多人，请补充信息"],
  ["insufficient-key", "请补充姓名、手机号或临时编号"],
  ["tempNo", "按临时编号找到"],
  ["name+phone", "按姓名和手机号找到"],
  ["phone", "按手机号找到"]
]);
</script>

<template>
  <div class="main">
    <!-- 头部：轮次信息 + 动作 -->
    <SrvfDetailShell
      :loading="cycleLoading"
      :found="!!cycle"
      not-found-text="未找到该轮次或无权查看"
      :back-text="
        returnSource?.kind === 'overview' ? '返回招新总览' : '返回招新轮次列表'
      "
      wrap
      @back="returnFromCockpit"
    >
      <template #title>
        <h1 class="srvf-page-title">{{ cycle.year }} · {{ cycle.name }}</h1>
        <el-tag :type="cycle.statusCode === 'open' ? 'success' : 'info'">
          {{ cycleStatusText(cycle.statusCode) }}
        </el-tag>
      </template>
      <template #actions>
        <el-button
          v-if="canUpdate"
          :icon="useRenderIcon(EditPen)"
          @click="openEditDialog"
        >
          编辑
        </el-button>
        <el-button v-if="canUpdate" @click="handleToggleStatus">
          {{ cycle.statusCode === "open" ? "关闭报名" : "开放报名" }}
        </el-button>
        <el-button v-if="canReadApp" @click="openPublicity">
          公示名单
        </el-button>
        <el-button
          v-if="canPromote"
          :type="stats?.issuance.oneClickIssuable ? 'primary' : 'default'"
          @click="openPrecheck"
        >
          发号预检
        </el-button>
      </template>
      <template #overview>
        <details class="round-disclosure">
          <summary>查看轮次资料</summary>
          <el-descriptions :column="2" border class="mt-2">
            <el-descriptions-item label="容量">
              {{ cycle.capacity ?? "不限" }}
            </el-descriptions-item>
            <el-descriptions-item label="已发号">
              {{ cycle.issuedCount }}
            </el-descriptions-item>
            <el-descriptions-item label="QQ 群">
              {{ cycle.qqGroup || "—" }}
            </el-descriptions-item>
            <el-descriptions-item label="见面会" :span="2">
              {{ cycle.meetingInfo || "—" }}
            </el-descriptions-item>
          </el-descriptions>
        </details>
      </template>

      <!-- 工作台聚合 stats（今日/待处理/门槛/评定/发号 五组,纯读零写,同源业务态计数） -->
      <el-card
        v-if="toolsCanReadStats"
        v-loading="statsLoading"
        shadow="never"
        class="mb-2"
      >
        <template v-if="stats">
          <div class="pending-summary" aria-label="待办报名">
            <el-button
              v-if="stats.pending.manualTotal"
              link
              type="primary"
              :disabled="!appCanRead"
              @click="filterApplications('manual')"
              >待人工 {{ stats.pending.manualTotal }} 人</el-button
            >
            <el-button
              v-if="stats.pending.pendingEvaluation"
              link
              type="primary"
              :disabled="!appCanRead"
              @click="filterApplications('pending_evaluation')"
              >待评定 {{ stats.pending.pendingEvaluation }} 人</el-button
            >
            <el-button
              v-if="stats.pending.pendingIssuance"
              link
              type="primary"
              :disabled="!appCanRead"
              @click="filterApplications('publicity')"
              >待发号 {{ stats.pending.pendingIssuance }} 人</el-button
            >
            <span
              v-if="
                !stats.pending.manualTotal &&
                !stats.pending.pendingEvaluation &&
                !stats.pending.pendingIssuance
              "
            >
              暂无待处理报名
            </span>
          </div>
          <details class="round-disclosure">
            <summary>查看轮次统计</summary>
            <div class="stats-grid mt-2">
              <div class="stats-group">
                <div class="stats-group__title">今日</div>
                <div class="stats-group__row">
                  新报名 {{ stats.today.newApplications }} · 发临时号
                  {{ stats.today.tempNoIssued }} · 人工处理
                  {{ stats.today.manualProcessed }}
                </div>
              </div>
              <div class="stats-group">
                <div class="stats-group__title">待处理</div>
                <div class="stats-group__row">
                  待人工 {{ stats.pending.manualTotal }}（普通
                  {{ stats.pending.manualNormal }} / 高风险
                  {{ stats.pending.manualHigh }} / 系统异常
                  {{ stats.pending.manualSystem }}）
                </div>
                <div class="stats-group__row">
                  待评定 {{ stats.pending.pendingEvaluation }} · 待发号
                  {{ stats.pending.pendingIssuance }}
                </div>
              </div>
              <div class="stats-group">
                <div class="stats-group__title">
                  门槛跟踪中 {{ stats.threshold.tracking }} 人
                </div>
                <div class="stats-group__row">
                  <span
                    v-for="item in stats.threshold.byThreshold"
                    :key="item.code"
                    class="stats-group__pill"
                  >
                    {{ item.name }} {{ item.completedCount }}
                  </span>
                </div>
              </div>
              <div class="stats-group">
                <div class="stats-group__title">综合评定</div>
                <div class="stats-group__row">
                  待评定 {{ stats.evaluation.pending }} · 已通过
                  {{ stats.evaluation.passed }} · 淘汰
                  {{ stats.evaluation.eliminated }}
                </div>
              </div>
              <div class="stats-group">
                <div class="stats-group__title">公示发号</div>
                <div class="stats-group__row">
                  公示中 {{ stats.issuance.inPublicity }} · 可直接发编号
                  {{ stats.issuance.oneClickIssuable }} · 暂不能批量发号
                  {{ stats.issuance.needManualBuild }} · 已发号
                  {{ stats.issuance.promoted }}
                </div>
              </div>
            </div>
          </details>
        </template>
        <el-empty
          v-else-if="!statsLoading"
          class="srvf-empty-compact"
          description="暂未取得轮次统计"
        >
          <el-button link type="primary" @click="loadStats"
            >重新读取统计</el-button
          >
        </el-empty>
      </el-card>

      <template v-if="appCanRead">
        <div ref="applicationList" style="scroll-margin-top: 112px" />
        <PureTableBar
          title="报名审核"
          :columns="appColumns"
          @refresh="appOnSearch"
        >
          <template #buttons>
            <!-- 人工队列三栏：分诊用的内部标签，不对申请人暴露 -->
            <el-radio-group
              v-model="appRiskFilter"
              class="mr-2!"
              @change="appOnRiskChange"
            >
              <el-radio-button
                v-for="opt in appRiskOptions"
                :key="opt.value"
                :value="opt.value"
              >
                {{ opt.label }}
              </el-radio-button>
            </el-radio-group>
            <el-select
              v-model="appReasonFilter"
              class="w-44! mr-2!"
              placeholder="按人工原因过滤"
              @change="appOnFilterChange"
            >
              <el-option
                v-for="opt in appReasonOptions"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
            <el-select
              v-model="appStatusFilter"
              class="w-40! mr-2!"
              placeholder="按状态过滤"
              @change="appOnFilterChange"
            >
              <el-option
                v-for="opt in appStatusOptions"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
            <el-button
              v-if="toolsCanMarkThreshold"
              :icon="useRenderIcon(CheckboxMultiple)"
              @click="openBatchMark"
            >
              批量标门槛
            </el-button>
            <el-dropdown
              v-if="toolsCanExport"
              class="ml-2"
              @command="handleExport"
            >
              <el-button
                :icon="useRenderIcon(DownloadLine)"
                :loading="exportLoading"
              >
                导出
              </el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item
                    v-for="opt in exportFilterOptions"
                    :key="opt.value"
                    :command="opt.value"
                  >
                    {{ opt.label }}
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </template>
          <template v-slot="{ size, dynamicColumns }">
            <el-alert
              v-if="appLoadFailed"
              type="error"
              :closable="false"
              show-icon
            >
              <template #title
                >报名列表读取失败
                <el-button link type="primary" @click="appRetryFailedLoad"
                  >重新读取报名</el-button
                ></template
              >
            </el-alert>
            <pure-table
              v-else
              row-key="id"
              adaptive
              class="srvf-adaptive-table"
              :adaptiveConfig="{ offsetBottom: 108 }"
              align-whole="center"
              table-layout="auto"
              :loading="appLoading"
              :size="size"
              :data="appDataList"
              :columns="dynamicColumns"
              :pagination="appPagination"
              :paginationSmall="size === 'small' ? true : false"
              :header-cell-style="{
                background: 'var(--el-fill-color-light)',
                color: 'var(--el-text-color-primary)'
              }"
              @page-size-change="appHandleSizeChange"
              @page-current-change="appHandleCurrentChange"
            >
              <template #statusCode="{ row }">
                <SrvfStatusTag
                  :value="row.statusCode"
                  :label-dict="APP_STATUS_LABEL"
                  :tag-dict="APP_STATUS_TAG"
                />
              </template>
              <template #riskLevel="{ row }">
                <el-tag
                  v-if="appRiskMeta(row.riskLevel)"
                  :type="appRiskMeta(row.riskLevel).type"
                  effect="plain"
                  size="small"
                >
                  {{ appRiskMeta(row.riskLevel).text }}
                </el-tag>
                <span v-else>—</span>
              </template>
              <template #operation="{ row }">
                <el-button
                  class="reset-margin"
                  link
                  type="primary"
                  :size="size"
                  @click="appOpenDetail(row)"
                  >详情</el-button
                >
                <ApplicationActions :actions="actionsFor(row)" />
              </template>
            </pure-table>
          </template>
        </PureTableBar>
      </template>
      <SrvfPermEmpty
        v-else
        action="查看招新报名"
        code="recruitment-application.read.record"
      />
    </SrvfDetailShell>

    <!-- 报名详情 drawer（全 PII + 门槛开关；标门槛回调到 hook） -->
    <el-drawer
      v-model="appDetailVisible"
      title="报名详情"
      size="min(850px, 100%)"
      destroy-on-close
    >
      <div v-loading="appDetailLoading">
        <ApplicationDetail
          :app="appDetailData"
          :can-mark="appCanMarkThreshold"
          show-certificate-claims
          @mark="appHandleMarkThreshold"
          @certificate-changed="appRefreshAfterCertificateChange"
        />
      </div>
      <template #footer>
        <ApplicationActions
          v-if="appDetailData && !appDetailLoading"
          inline
          :actions="actionsFor(appDetailData)"
        />
      </template>
    </el-drawer>

    <!-- 公示名单 drawer（姓名 + 拟发编号,拼音序,零敏感） -->
    <el-drawer
      v-model="publicityVisible"
      title="公示名单"
      size="50%"
      destroy-on-close
    >
      <div v-loading="publicityLoading">
        <template v-if="publicityData">
          <div class="publicity-summary">
            {{ publicityData.cycleYear }} 年度 · 可发号
            {{ publicityData.promotableCount }} 人 · 暂不能批量发号
            {{ publicityData.manualBuildCount }} 人
          </div>
          <el-table
            :data="publicityData.items"
            border
            size="small"
            row-key="applicationId"
          >
            <el-table-column label="姓名" min-width="120">
              <template #default="{ row }">{{ row.realName ?? "—" }}</template>
            </el-table-column>
            <el-table-column label="拟发编号" min-width="120">
              <template #default="{ row }">
                {{ row.proposedMemberNo ?? "—" }}
              </template>
            </el-table-column>
            <el-table-column label="非大陆证件" min-width="110">
              <template #default="{ row }">
                {{ row.isNonMainlandDocument ? "是" : "否" }}
              </template>
            </el-table-column>
            <el-table-column label="暂不能批量发号" min-width="115">
              <template #default="{ row }">
                <el-tag
                  :type="row.needsManualBuild ? 'warning' : 'info'"
                  size="small"
                >
                  {{ row.needsManualBuild ? "是" : "否" }}
                </el-tag>
              </template>
            </el-table-column>
            <!-- 需手动建档的行直接给出路：改资料补录 → 单人建档 -->
            <el-table-column
              v-if="appCanPromoteSingle || appCanUpdate"
              label="操作"
              min-width="170"
              fixed="right"
            >
              <template #default="{ row }">
                <template v-if="row.needsManualBuild">
                  <el-button
                    v-if="appCanUpdate"
                    link
                    size="small"
                    @click="appOpenProfileForm(row.applicationId)"
                  >
                    修改资料
                  </el-button>
                  <el-button
                    v-if="appCanPromoteSingle"
                    link
                    type="warning"
                    size="small"
                    :loading="appPromotingId === row.applicationId"
                    @click="
                      appHandlePromoteSingle(
                        row.applicationId,
                        row.realName ?? '报名人姓名暂不可用',
                        openPublicity
                      )
                    "
                  >
                    单人建档
                  </el-button>
                </template>
                <span v-else>—</span>
              </template>
            </el-table-column>
          </el-table>
        </template>
        <el-empty v-else-if="!publicityLoading" description="暂无公示名单" />
      </div>
    </el-drawer>

    <!-- 一键发号预检 dialog（纯读,与实发结构性同源;确认后才真正调用 promote） -->
    <el-dialog
      v-model="precheckVisible"
      title="发放编号预检（将为通过者建立队员档案）"
      width="960px"
      destroy-on-close
    >
      <div v-loading="precheckLoading">
        <template v-if="precheckData">
          <el-alert
            class="mb-3"
            type="info"
            show-icon
            :closable="false"
            :title="`公示总数 ${precheckData.total} · 可直接发编号 ${precheckData.promotableCount} · 暂不能批量发号 ${precheckData.skipCount}`"
          />
          <el-table
            :data="precheckData.rows"
            border
            size="small"
            row-key="applicationId"
            max-height="420"
          >
            <el-table-column label="姓名" min-width="110">
              <template #default="{ row }">{{ row.realName ?? "—" }}</template>
            </el-table-column>
            <el-table-column label="是否可发号" min-width="100">
              <template #default="{ row }">
                <el-tag
                  :type="row.willIssue ? 'success' : 'warning'"
                  size="small"
                >
                  {{ row.willIssue ? "可发号" : "需跳过" }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="拟发编号" min-width="110">
              <template #default="{ row }">
                {{ row.proposedMemberNo ?? "—" }}
              </template>
            </el-table-column>
            <el-table-column label="跳过原因" min-width="180">
              <template #default="{ row }">
                {{ skipReasonLabel(row.skipReason) }}
              </template>
            </el-table-column>
            <el-table-column label="风险标记" min-width="200">
              <template #default="{ row }">
                <el-tag
                  v-if="row.duplicateOpenidInBatch"
                  type="danger"
                  size="small"
                  class="mr-1"
                >
                  微信号本批重复
                </el-tag>
                <el-tag
                  v-if="row.openidAlreadyBound"
                  type="danger"
                  size="small"
                  class="mr-1"
                >
                  已绑定其他队员
                </el-tag>
                <el-tag
                  v-if="row.missingOpenid"
                  type="warning"
                  size="small"
                  class="mr-1"
                >
                  未绑定微信
                </el-tag>
                <el-tag
                  v-if="row.missingPhone"
                  type="warning"
                  size="small"
                  class="mr-1"
                >
                  缺手机
                </el-tag>
                <el-tag
                  v-if="row.missingBirthDate"
                  type="warning"
                  size="small"
                  class="mr-1"
                >
                  缺生日
                </el-tag>
                <el-tag
                  v-if="row.missingGender"
                  type="warning"
                  size="small"
                  class="mr-1"
                >
                  缺性别
                </el-tag>
                <el-tag
                  v-if="row.isNonMainlandDocument"
                  type="info"
                  size="small"
                >
                  非大陆证件
                </el-tag>
              </template>
            </el-table-column>
            <!--
              被跳过的行可以按权限更正资料。发号日不符合年龄条件时不提供「单人建档」。
            -->
            <el-table-column
              v-if="appCanPromoteSingle || appCanUpdate"
              label="操作"
              min-width="170"
              fixed="right"
            >
              <template #default="{ row }">
                <template v-if="!row.willIssue">
                  <el-button
                    v-if="appCanUpdate"
                    link
                    size="small"
                    @click="appOpenProfileForm(row.applicationId)"
                  >
                    修改资料
                  </el-button>
                  <el-button
                    v-if="
                      appCanPromoteSingle &&
                      row.skipReason !== 'age-out-of-range'
                    "
                    link
                    type="warning"
                    size="small"
                    :loading="appPromotingId === row.applicationId"
                    @click="
                      appHandlePromoteSingle(
                        row.applicationId,
                        row.realName ?? '报名人姓名暂不可用',
                        () => {
                          openPrecheck();
                        }
                      )
                    "
                  >
                    单人建档
                  </el-button>
                </template>
                <span v-else>—</span>
              </template>
            </el-table-column>
          </el-table>
        </template>
        <el-empty v-else-if="!precheckLoading" description="暂无预检数据" />
      </div>
      <template #footer>
        <el-button @click="precheckVisible = false">取消</el-button>
        <el-button
          type="primary"
          :disabled="!precheckData || precheckData.promotableCount === 0"
          @click="handlePromoteConfirmed"
        >
          确定发号（{{ precheckData?.promotableCount ?? 0 }} 人）
        </el-button>
      </template>
    </el-dialog>

    <!-- 批量标门槛 dialog（前端解析文本域为 matches 数组,不引入 xlsx 依赖） -->
    <el-dialog
      v-model="batchMarkVisible"
      title="批量标门槛"
      width="800px"
      destroy-on-close
    >
      <el-form label-width="96px">
        <p class="mb-3 text-sm">
          急救资质和 BSAFE 由报名详情的证书材料审核更新。
        </p>
        <el-form-item label="门槛">
          <el-select v-model="batchMarkThresholdCode" class="w-full">
            <el-option
              v-for="code in MANUAL_THRESHOLD_CODES"
              :key="code"
              :label="toolsThresholdLabel[code]"
              :value="code"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="操作">
          <el-radio-group v-model="batchMarkCompleted">
            <el-radio :value="true">标记完成</el-radio>
            <el-radio :value="false">清除标记</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="匹配数据">
          <el-input
            v-model="batchMarkRawText"
            type="textarea"
            :rows="8"
            placeholder="每行一条：临时编号（如 T2601001），或「手机,姓名」（如 13800001111,张三）。可直接从签到表粘贴。"
          />
        </el-form-item>
      </el-form>
      <template v-if="batchMarkResult">
        <el-alert
          class="mb-2"
          :type="
            batchMarkResult.failed || batchMarkResult.unmatched
              ? 'warning'
              : 'success'
          "
          show-icon
          :closable="false"
          :title="`共 ${batchMarkResult.total} 条 · 已标记 ${batchMarkResult.marked} · 不匹配 ${batchMarkResult.unmatched} · 失败 ${batchMarkResult.failed} · 自动推进 ${batchMarkResult.autoAdvanced}`"
        />
        <el-table
          :data="batchMarkResult.results"
          border
          size="small"
          max-height="240"
        >
          <el-table-column label="#" prop="index" min-width="50" />
          <el-table-column label="结果" min-width="90">
            <template #default="{ row }">
              <el-tag
                :type="
                  row.status === 'marked'
                    ? 'success'
                    : row.status === 'unmatched'
                      ? 'info'
                      : 'danger'
                "
                size="small"
              >
                {{
                  row.status === "marked"
                    ? "已标记"
                    : row.status === "unmatched"
                      ? "不匹配"
                      : "失败"
                }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="详情" min-width="160">
            <template #default="{ row }">
              {{
                matchDescriptions.get(row.unmatchedReason ?? row.matchedBy) ??
                (row.errorCode ? "未能处理，请核对报名资料" : "—")
              }}
            </template>
          </el-table-column>
        </el-table>
      </template>
      <template #footer>
        <el-button @click="batchMarkVisible = false">关闭</el-button>
        <el-button
          type="primary"
          :loading="batchMarkSubmitting"
          @click="submitBatchMark"
        >
          提交
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped lang="scss">
.main {
  margin: 24px 24px 0 !important;
}

.publicity-summary {
  margin-bottom: 12px;
  font-size: var(--srvf-text-body);
  color: var(--el-text-color-secondary);
}

.round-disclosure {
  margin-top: 6px;

  summary {
    width: fit-content;
    padding: 4px 0;
    color: var(--el-text-color-regular);
    cursor: pointer;
  }
}

.pending-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  font-weight: 500;
  color: var(--el-text-color-primary);
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
  gap: 12px;
}

.stats-group {
  padding: 10px 12px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;

  &__title {
    margin-bottom: 6px;
    font-size: var(--srvf-text-body);
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__row {
    font-size: 12px;
    line-height: 1.6;
    color: var(--el-text-color-secondary);
  }

  &__pill {
    display: inline-block;
    margin: 2px 6px 2px 0;
  }
}
</style>
