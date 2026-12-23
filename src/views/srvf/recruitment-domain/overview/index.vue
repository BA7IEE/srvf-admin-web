<script setup lang="ts">
import { bizErrorMessage } from "@/api/srvf-error";
import { ref, computed, nextTick, onMounted } from "vue";
import { useRouter } from "vue-router";
import type { ElButton } from "element-plus";
import {
  openRecruitmentCycle,
  recruitmentSourceAt
} from "../cycles/utils/navigation";
import { hasPerms } from "@/utils/auth";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import { SrvfPageIntro, SrvfPermEmpty } from "@/srvf-kit";
import {
  getRecruitmentCycles,
  getCycleStats,
  type RecruitmentCycle,
  type RecruitmentCycleStats
} from "@/api/srvf-recruitment";
import {
  getTeamJoinCycles,
  getTeamJoinApplications,
  TJ_APP_STATUS_LABEL,
  type TeamJoinCycle
} from "@/api/srvf-team-join";

defineOptions({
  name: "SrvfRecruitmentOverview"
});

/**
 * 招新总览（UX 升级蓝图 §4.5-C 流程四件套之「漏斗」）：把「两道门」连成一条可视链路——
 * 门一(招新):公开报名 → 核验/考核 → 评定 → 发放队员编号(成为志愿者);
 * 门二(入队):入队申请 → 考核与综合评定 → 一键入队(成为正式队员)。
 * 数据来源纪律:门一 = 后端专用聚合 `cycles/:id/stats`;门二 = 各状态列表分页 total
 * (后端 handoff 明示 team-join 计数「可用各列表分页 total 自拼」),不发明统计端点。
 */
const router = useRouter();
const source = recruitmentSourceAt(router);
const restoredCycleId = source?.kind === "overview" ? source.cycleId : "";
const recEntry = ref<InstanceType<typeof ElButton>>();

const canReadRecruitment = hasPerms("recruitment-application.read.record");
const canReadTeamJoin = hasPerms("team-join-application.read.record");

/* ----------------------------- 门一 · 招新 ----------------------------- */
const recCycles = ref<RecruitmentCycle[]>([]);
const recCycleId = ref("");
const recStats = ref<RecruitmentCycleStats | null>(null);
const recLoading = ref(true);
const recError = ref("");
let recRead = 0;

type FunnelBlock = {
  status: string;
  label: string;
  value: number;
  hint?: string;
};

const recFunnel = computed<FunnelBlock[]>(() => {
  const s = recStats.value;
  if (!s) return [];
  return [
    {
      label: "待人工处理",
      status: "manual",
      value: s.pending.manualTotal,
      hint: "报名后需人工核验的申请"
    },
    {
      label: "门槛追踪中",
      status: "tracking",
      value: s.threshold.tracking,
      hint: "考核项进行中"
    },
    {
      label: "待评定",
      status: "pending_evaluation",
      value: s.pending.pendingEvaluation
    },
    { label: "评定通过", status: "publicity", value: s.evaluation.passed },
    { label: "公示中", status: "publicity", value: s.issuance.inPublicity },
    {
      label: "已发编号",
      status: "promoted",
      value: s.issuance.promoted,
      hint: "已建立队员档案，成为志愿者"
    }
  ];
});

async function loadRecCycles() {
  recLoading.value = true;
  recError.value = "";
  try {
    const { code, data } = await getRecruitmentCycles({
      page: 1,
      pageSize: 50
    });
    if (code !== 0) {
      recError.value = "未能取得招新轮次";
      return;
    }
    recCycles.value = data.items;
    recCycleId.value = data.items.some(c => c.id === restoredCycleId)
      ? restoredCycleId
      : (data.items[0]?.id ?? "");
    if (recCycleId.value) {
      const stats = loadRecStats();
      if (recCycleId.value === restoredCycleId) {
        await nextTick();
        recEntry.value?.ref?.focus();
      }
      await stats;
    }
  } catch (error: unknown) {
    recError.value = bizErrorMessage(error, "未能取得招新轮次");
  } finally {
    recLoading.value = false;
  }
}

async function loadRecStats() {
  const id = recCycleId.value;
  const read = ++recRead;
  recStats.value = null;
  recError.value = "";
  if (!id) return;
  recLoading.value = true;
  try {
    const { code, data } = await getCycleStats(id);
    if (read !== recRead) return;
    if (code === 0 && data) recStats.value = data;
    else recError.value = "未能取得招新阶段人数";
  } catch (error: unknown) {
    if (read === recRead)
      recError.value = bizErrorMessage(error, "未能取得招新阶段人数");
  } finally {
    if (read === recRead) recLoading.value = false;
  }
}

function goRecCockpit(status?: string) {
  const cycle = recCycles.value.find(c => c.id === recCycleId.value);
  if (!cycle) return;
  useMultiTagsStoreHook().handleTags("push", {
    path: "/srvf/recruitment-domain/cycles/:id",
    name: "SrvfRecruitmentCycleCockpit",
    params: { id: cycle.id },
    meta: { title: `招新 · ${cycle.name}` }
  });
  openRecruitmentCycle(router, { kind: "overview", cycleId: cycle.id }, status);
}

/* ----------------------------- 门二 · 入队 ----------------------------- */
const tjCycles = ref<TeamJoinCycle[]>([]);
const tjCycleId = ref("");
const tjLoading = ref(true);
const tjError = ref("");
let tjRead = 0;
/** statusCode → 数量（各状态一次 pageSize=1 查询取 total 自拼,后端 handoff 背书） */
const tjCounts = ref<Record<string, number> | null>(null);

/** 门二漏斗阶段顺序（contract 闭集 TJ_APP_STATUS_LABEL 的业务推进序;rejected 单列尾注） */
const TJ_FUNNEL_ORDER = ["joining", "pending_evaluation", "approved", "joined"];

const tjFunnel = computed<FunnelBlock[]>(() => {
  const counts = tjCounts.value;
  if (!counts) return [];
  return TJ_FUNNEL_ORDER.map(code => ({
    label: TJ_APP_STATUS_LABEL[code] ?? "状态待核对",
    status: code,
    value: counts[code]
  }));
});

async function loadTjCycles() {
  tjLoading.value = true;
  tjError.value = "";
  try {
    const { code, data } = await getTeamJoinCycles({ page: 1, pageSize: 50 });
    if (code !== 0) {
      tjError.value = "未能取得入队轮次";
      return;
    }
    tjCycles.value = data.items;
    tjCycleId.value = data.items[0]?.id ?? "";
    if (tjCycleId.value) await loadTjCounts();
  } catch (error: unknown) {
    tjError.value = bizErrorMessage(error, "未能取得入队轮次");
  } finally {
    tjLoading.value = false;
  }
}

async function loadTjCounts() {
  const id = tjCycleId.value;
  const read = ++tjRead;
  tjCounts.value = null;
  tjError.value = "";
  if (!id) return;
  tjLoading.value = true;
  try {
    const codes = [...TJ_FUNNEL_ORDER, "rejected"];
    const results = await Promise.all(
      codes.map(async statusCode => {
        const res = await getTeamJoinApplications({
          cycleId: id,
          statusCode,
          page: 1,
          pageSize: 1
        });
        if (res.code !== 0 || !Number.isFinite(res.data?.total))
          throw new Error("未能取得入队阶段人数");
        return [statusCode, res.data.total] as const;
      })
    );
    if (read === tjRead) tjCounts.value = Object.fromEntries(results);
  } catch (error: unknown) {
    if (read === tjRead)
      tjError.value = bizErrorMessage(error, "未能取得入队阶段人数");
  } finally {
    if (read === tjRead) tjLoading.value = false;
  }
}

function goTjCockpit(status?: string) {
  const cycle = tjCycles.value.find(c => c.id === tjCycleId.value);
  if (!cycle) return;
  useMultiTagsStoreHook().handleTags("push", {
    path: "/srvf/recruitment-domain/team-join/:id",
    name: "SrvfTeamJoinCycleCockpit",
    params: { id: cycle.id },
    meta: { title: `入队 · ${cycle.name}` }
  });
  router.push({
    name: "SrvfTeamJoinCycleCockpit",
    params: { id: cycle.id },
    query: status ? { status } : {}
  });
}

onMounted(() => {
  if (canReadRecruitment) loadRecCycles();
  if (canReadTeamJoin) loadTjCycles();
});
</script>

<template>
  <div class="main">
    <h1 class="srvf-page-title mb-2!">招新总览</h1>
    <SrvfPageIntro
      class="mb-2"
      title="两道门总览：第一道门「招新」把报名者变成持编号的志愿者，第二道门「入队」把志愿者变成正式队员。选择轮次后，点击各阶段人数可查看对应名单。"
    />

    <!-- 门一 · 招新 -->
    <el-card shadow="never" class="mb-3">
      <template #header>
        <div class="gate-header">
          <span class="gate-title">门一 · 招新（报名 → 发放队员编号）</span>
          <div class="gate-actions">
            <el-select
              v-model="recCycleId"
              :disabled="recLoading"
              placeholder="选择招新轮次"
              aria-label="选择招新轮次"
              size="small"
              style="width: 200px"
              @change="loadRecStats"
            >
              <el-option
                v-for="c in recCycles"
                :key="c.id"
                :label="`${c.year} · ${c.name}`"
                :value="c.id"
              />
            </el-select>
            <el-button
              ref="recEntry"
              size="small"
              :disabled="!recCycleId"
              @click="goRecCockpit()"
            >
              查看招新轮次
            </el-button>
          </div>
        </div>
      </template>
      <template v-if="canReadRecruitment">
        <el-skeleton v-if="recLoading" animated :rows="2" />
        <el-alert
          v-else-if="recError"
          :title="recError"
          type="error"
          show-icon
          :closable="false"
        >
          <el-button
            size="small"
            @click="recCycleId ? loadRecStats() : loadRecCycles()"
            >重试读取招新数据</el-button
          >
        </el-alert>
        <div v-else-if="recFunnel.length" class="funnel">
          <template v-for="(block, i) in recFunnel" :key="block.label">
            <div v-if="i" class="funnel-arrow">→</div>
            <button
              type="button"
              class="funnel-block"
              :title="block.hint"
              @click="goRecCockpit(block.status)"
            >
              <span class="funnel-value">{{ block.value }}</span>
              <span class="funnel-label">{{ block.label }}</span>
            </button>
          </template>
        </div>
        <el-empty
          v-else-if="!recLoading"
          description="暂无招新轮次，先到「招新轮次」页新建"
        />
      </template>
      <SrvfPermEmpty
        v-else
        action="查看招新申请"
        code="recruitment-application.read.record"
      />
    </el-card>

    <!-- 门二 · 入队 -->
    <el-card shadow="never">
      <template #header>
        <div class="gate-header">
          <span class="gate-title">门二 · 入队（志愿者 → 正式队员）</span>
          <div class="gate-actions">
            <el-select
              v-model="tjCycleId"
              :disabled="tjLoading"
              placeholder="选择入队轮次"
              aria-label="选择入队轮次"
              size="small"
              style="width: 200px"
              @change="loadTjCounts"
            >
              <el-option
                v-for="c in tjCycles"
                :key="c.id"
                :label="`${c.year} · ${c.name}`"
                :value="c.id"
              />
            </el-select>
            <el-button
              size="small"
              :disabled="!tjCycleId"
              @click="goTjCockpit()"
            >
              查看入队轮次
            </el-button>
          </div>
        </div>
      </template>
      <template v-if="canReadTeamJoin">
        <el-skeleton v-if="tjLoading" animated :rows="2" />
        <el-alert
          v-else-if="tjError"
          :title="tjError"
          type="error"
          show-icon
          :closable="false"
        >
          <el-button
            size="small"
            @click="tjCycleId ? loadTjCounts() : loadTjCycles()"
            >重试读取入队数据</el-button
          >
        </el-alert>
        <template v-else-if="tjCounts">
          <div class="funnel">
            <template v-for="(block, i) in tjFunnel" :key="block.label">
              <div v-if="i" class="funnel-arrow">→</div>
              <button
                type="button"
                class="funnel-block"
                @click="goTjCockpit(block.status)"
              >
                <span class="funnel-value">{{ block.value }}</span>
                <span class="funnel-label">{{ block.label }}</span>
              </button>
            </template>
          </div>
          <div class="funnel-footnote">
            <el-button link type="primary" @click="goTjCockpit('rejected')"
              >已拒 {{ tjCounts.rejected }} 人</el-button
            >（不计入推进链）
          </div>
        </template>
        <el-empty v-else description="暂无入队轮次，先到「入队轮次」页新建" />
      </template>
      <SrvfPermEmpty
        v-else
        action="查看入队申请"
        code="team-join-application.read.record"
      />
    </el-card>
  </div>
</template>

<style scoped lang="scss">
.main {
  margin: 24px 24px 0 !important;
}

.gate-header {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  justify-content: space-between;
}

.gate-title {
  font-size: var(--srvf-text-section);
  font-weight: 600;
}

.gate-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  max-width: 100%;

  > .el-select {
    max-width: 100%;
  }
}

.funnel {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: stretch;
}

.funnel-block {
  flex: 1 1 96px;
  min-width: 96px;
  padding: 12px 8px;
  color: var(--el-color-primary);
  text-align: center;
  cursor: pointer;
  background: var(--el-fill-color-light);
  border: 1px solid transparent;
  border-radius: 6px;

  &:hover,
  &:focus-visible {
    background: var(--el-color-primary-light-9);
    border-color: var(--el-color-primary);
  }

  span {
    display: block;
  }
}

.funnel-value {
  font-size: var(--srvf-text-page);
  font-weight: 700;
  line-height: 1.2;
}

.funnel-label {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.funnel-arrow {
  align-self: center;
  color: var(--el-text-color-placeholder);
}

.funnel-footnote {
  margin-top: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
