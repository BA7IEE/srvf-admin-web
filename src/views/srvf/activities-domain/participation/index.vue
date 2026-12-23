<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import dayjs from "dayjs";
import { message } from "@/utils/message";
import { bizErrorMessage } from "@/api/srvf-error";
import { hasPerms } from "@/utils/auth";
import { SrvfFilterBar, SrvfPermEmpty, SrvfRemoteSelect } from "@/srvf-kit";
import { getOrgOptions, type OrgOptionItem } from "@/api/srvf-organization";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import {
  getParticipationOverview,
  DURATION_BUCKETS,
  type ParticipationOverviewMonth
} from "@/api/srvf-meta";
import MonthlyChart from "./monthly-chart.vue";
import { beijingInput, beijingIso } from "../activities/simple/state";

defineOptions({ name: "SrvfParticipationOverview" });

/**
 * 参与月报（隐藏叶页，从工作台入口进）。
 *
 * 端点本身只要登录，但**数据范围是两项读权限可见组织范围的交集**
 * （`attendance.read.sheet` ∩ `activity-registration.read.record`）。
 * 交集为空时后端返空数组而不是报错——所以入口与本页都按两码同时持有显隐，
 * 否则无权的人会看到一张空表，误以为「这几个月没人参加活动」。
 */
const canRead =
  hasPerms("attendance.read.sheet") &&
  hasPerms("activity-registration.read.record");

const dict = useSrvfDictStoreHook();
dict.ensureType("activity_type");

const loading = ref(false);
const months = ref<ParticipationOverviewMonth[]>([]);

/** 默认看最近 12 个自然月 */
function defaultDateRange(): [string, string] {
  const today = dayjs(beijingInput(new Date().toISOString()).slice(0, 10));
  return [
    today.subtract(11, "month").startOf("month").format("YYYY-MM-DD"),
    today.endOf("month").format("YYYY-MM-DD")
  ];
}
const dateRange = ref(defaultDateRange());
const organizationId = ref("");
const includeDescendants = ref(true);
const activityTypeCode = ref("");

const orgOptions = ref<OrgOptionItem[]>([]);
async function loadOrgs(q?: string) {
  try {
    const { code, data } = await getOrgOptions({
      status: "ACTIVE",
      limit: 100,
      ...(q ? { q } : {})
    });
    if (code === 0) orgOptions.value = data.items;
  } catch {
    // 组织下拉拉不到不影响主表，静默降级为「不按组织筛」
  }
}

const orgSelectOptions = computed(() =>
  orgOptions.value.map(o => ({ label: o.label, value: o.id }))
);

const activityTypeOptions = computed(() => [
  { value: "", label: "全部活动类型" },
  ...dict.options("activity_type")
]);

async function onSearch() {
  if (!canRead) return;
  loading.value = true;
  try {
    const [start, end] = dateRange.value ?? [];
    const { code, data } = await getParticipationOverview({
      dateFrom: start ? beijingIso(`${start}T00:00:00.000`) : undefined,
      dateTo: end ? beijingIso(`${end}T23:59:59.999`) : undefined,
      ...(organizationId.value
        ? {
            organizationId: organizationId.value,
            includeDescendants: includeDescendants.value
          }
        : {}),
      ...(activityTypeCode.value
        ? { activityTypeCode: activityTypeCode.value }
        : {})
    });
    if (code === 0) months.value = data.months;
  } catch (error: any) {
    message(bizErrorMessage(error, "加载参与月报失败"), { type: "error" });
  } finally {
    loading.value = false;
  }
}

function onReset() {
  dateRange.value = defaultDateRange();
  organizationId.value = "";
  includeDescendants.value = true;
  activityTypeCode.value = "";
  onSearch();
}

/* ------------------------------- 图表数据投影 ------------------------------- */
const chartMonths = computed(() => months.value.map(m => m.month));
const chartActivityCounts = computed(() =>
  months.value.map(m => m.activityCount)
);
const chartParticipationCounts = computed(() =>
  months.value.map(m => m.participationCount)
);
const chartAttendanceRates = computed(() =>
  months.value.map(m => m.averageAttendanceRate)
);

function pct(v: number) {
  return `${(v * 100).toFixed(2)}%`;
}

onMounted(() => {
  if (!canRead) return;
  loadOrgs();
  onSearch();
});
</script>

<template>
  <div class="main monthly-report">
    <header class="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h1 class="srvf-page-title">参与月报</h1>
      <el-text type="info" size="small">
        按月查看活动、参与和服务时长。单场活动的考勤明细可在活动详情的「参与核对」查看。
      </el-text>
    </header>

    <SrvfPermEmpty
      v-if="!canRead"
      action="查看参与月报"
      code="attendance.read.sheet + activity-registration.read.record"
    />

    <template v-else>
      <SrvfFilterBar
        :secondary-active="!!(organizationId || activityTypeCode)"
        :loading="loading"
        @apply="onSearch"
        @reset="onReset"
      >
        <el-form-item label="活动日期">
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            start-placeholder="开始"
            end-placeholder="结束"
            :clearable="false"
          />
        </el-form-item>
        <template #secondary>
          <el-form-item label="组织" for="report-organization">
            <SrvfRemoteSelect
              id="report-organization"
              v-model="organizationId"
              :options="orgSelectOptions"
              placeholder="全部组织"
            />
          </el-form-item>
          <el-form-item>
            <el-checkbox
              v-model="includeDescendants"
              :disabled="!organizationId"
            >
              含下级组织
            </el-checkbox>
          </el-form-item>
          <el-form-item label="活动类型">
            <el-select v-model="activityTypeCode" placeholder="全部活动类型">
              <el-option
                v-for="o in activityTypeOptions"
                :key="o.value"
                :label="o.label"
                :value="o.value"
              />
            </el-select>
          </el-form-item>
        </template>
      </SrvfFilterBar>

      <el-card v-if="months.length" shadow="never" class="srvf-panel mb-3">
        <template #header>
          <h2 class="srvf-section-title">趋势</h2>
        </template>
        <MonthlyChart
          :months="chartMonths"
          :activity-counts="chartActivityCounts"
          :participation-counts="chartParticipationCounts"
          :attendance-rates="chartAttendanceRates"
          :loading="loading"
        />
      </el-card>

      <el-card shadow="never" class="srvf-panel">
        <template #header>
          <h2 class="srvf-section-title">按月明细</h2>
        </template>
        <el-table v-loading="loading" :data="months" border row-key="month">
          <el-table-column label="月份" prop="month" min-width="90" fixed />
          <el-table-column
            align="right"
            label="活动数"
            prop="activityCount"
            min-width="80"
          />
          <el-table-column
            align="right"
            label="已完结"
            prop="completedActivityCount"
            min-width="80"
          />
          <el-table-column
            align="right"
            label="参与人次"
            prop="participationCount"
            min-width="90"
          />
          <el-table-column align="right" label="服务时长" min-width="100">
            <template #default="{ row }"
              >{{ row.totalServiceHours }} h</template
            >
          </el-table-column>
          <el-table-column align="right" label="到场率" min-width="90">
            <template #default="{ row }">
              {{ pct(row.averageAttendanceRate) }}
            </template>
          </el-table-column>
          <el-table-column align="right" label="缺席率" min-width="90">
            <template #default="{ row }">{{ pct(row.noShowRate) }}</template>
          </el-table-column>
          <el-table-column
            v-for="b in DURATION_BUCKETS"
            :key="b.key"
            align="right"
            :label="b.label"
            min-width="90"
          >
            <template #default="{ row }">
              {{ row.durationHistogram[b.key] }}
            </template>
          </el-table-column>
          <template #empty>
            <el-empty :image-size="72" description="这段时间没有命中的活动" />
          </template>
        </el-table>
        <div class="table-note">
          到场率与缺席率只统计已完结的活动。同一个人参加两场活动，计两人次。
        </div>
      </el-card>
    </template>
  </div>
</template>

<style scoped>
.monthly-report.main-content {
  margin: 24px 24px 0 !important;
}

@media (width <= 760px) {
  .monthly-report.main-content {
    margin: 12px 12px 0 !important;
  }
}

.table-note {
  margin-top: 10px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}
</style>
