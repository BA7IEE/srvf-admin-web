<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import dayjs from "dayjs";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  hasPerms,
  isCurrentSessionEpoch,
  recentSessionEpoch
} from "@/utils/auth";
import { SrvfPermEmpty } from "@/srvf-kit";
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

const epoch = recentSessionEpoch.value;
const canRead = computed(
  () =>
    recentSessionEpoch.value === epoch &&
    isCurrentSessionEpoch(epoch) &&
    hasPerms("attendance.read.sheet") &&
    hasPerms("activity-registration.read.record")
);
const canChoose = computed(() => canRead.value && hasPerms("org.read.node"));
const dict = useSrvfDictStoreHook();
const types = computed(() => dict.options("activity_type"));
const typeHint = ref("");
async function loadTypes() {
  if (!canRead.value) return;
  const state = await dict.ensureType("activity_type");
  typeHint.value =
    state === "failed"
      ? "活动类型加载失败"
      : state === "forbidden"
        ? "无权读取活动类型"
        : "";
}

function defaultDates(): [string, string] {
  const today = dayjs(beijingInput(new Date().toISOString()).slice(0, 10));
  return [
    today.subtract(11, "month").startOf("month").format("YYYY-MM-DD"),
    today.endOf("month").format("YYYY-MM-DD")
  ];
}
const dateRange = ref(defaultDates());
const typeCode = ref("");
const descendants = ref(true);
const selected = ref<OrgOptionItem>();
const keyword = ref("");
const candidates = ref<OrgOptionItem[]>([]);
const orgFailure = ref("");
const finding = ref(false);
const searched = ref(false);
const picker = ref<HTMLDetailsElement>();
const orgToggle = ref<HTMLElement>();
const orgInput = ref<{ focus(): void }>();
let orgVersion = 0;

function orgLabel(org: OrgOptionItem) {
  return [org.label, org.code, "编号 " + org.id].filter(Boolean).join(" · ");
}

function clearMatches() {
  orgVersion++;
  candidates.value = [];
  finding.value = false;
  searched.value = false;
  orgFailure.value = "";
}
watch(keyword, clearMatches, { flush: "sync" });

function forbidden(error: unknown) {
  const response = (
    error as { response?: { status?: number; data?: { code?: number } } }
  )?.response;
  return response?.status === 403 || response?.data?.code === 30100;
}

async function loadOrgs() {
  if (!canChoose.value || finding.value) return;
  clearMatches();
  const ticket = orgVersion;
  const q = keyword.value.trim();
  finding.value = true;
  try {
    const result = await getOrgOptions({
      status: "ACTIVE",
      limit: 100,
      ...(q ? { q } : {})
    });
    if (ticket !== orgVersion || !canChoose.value) return;
    if (result.code !== 0)
      throw Object.assign(new Error(), { response: { data: result } });
    candidates.value = result.data.items;
    searched.value = true;
  } catch (error) {
    if (ticket !== orgVersion || !canChoose.value) return;
    orgFailure.value = forbidden(error)
      ? "无权读取组织选项"
      : bizErrorMessage(error, "查找组织失败");
  } finally {
    if (ticket === orgVersion) finding.value = false;
  }
}

function onOrgEnter(event: KeyboardEvent) {
  if (
    event.key !== "Enter" ||
    event.repeat ||
    event.isComposing ||
    event.keyCode === 229 ||
    event.defaultPrevented
  )
    return;
  loadOrgs();
}

function openPicker() {
  if (!picker.value?.open) return;
  orgInput.value?.focus();
  if (!searched.value && !orgFailure.value) loadOrgs();
}

function choose(org?: OrgOptionItem) {
  selected.value = org;
  if (picker.value) picker.value.open = false;
  orgToggle.value?.focus();
}

const months = ref<ParticipationOverviewMonth[]>([]);
const activeMonth = ref("");
const current = computed(() =>
  months.value.find(m => m.month === activeMonth.value)
);
const records = ref<HTMLElement>();
const buttons = new Map<string, HTMLButtonElement>();
function register(month: string, node: unknown) {
  if (node instanceof HTMLButtonElement) buttons.set(month, node);
  else buttons.delete(month);
}
async function move(step: number) {
  const index = months.value.findIndex(m => m.month === activeMonth.value);
  const target = months.value[index + step];
  if (!target) return;
  activeMonth.value = target.month;
  await nextTick();
  buttons.get(target.month)?.focus();
}

const query = computed(() => {
  const [start, end] = dateRange.value;
  return {
    dateFrom: beijingIso(start + "T00:00:00.000"),
    dateTo: beijingIso(end + "T23:59:59.999"),
    ...(selected.value
      ? {
          organizationId: selected.value.id,
          includeDescendants: descendants.value
        }
      : {}),
    ...(typeCode.value ? { activityTypeCode: typeCode.value } : {})
  };
});
const scope = computed(() =>
  [
    dateRange.value.join(" 至 "),
    selected.value
      ? orgLabel(selected.value) +
        (descendants.value ? "（含下级）" : "（仅本级）")
      : "全部可见组织",
    types.value.find(t => t.value === typeCode.value)?.label ||
      typeCode.value ||
      "全部活动类型"
  ].join(" / ")
);
const applied = ref("");
const submitted = ref<typeof query.value>();
const dirty = computed(
  () => JSON.stringify(query.value) !== JSON.stringify(submitted.value)
);
const loading = ref(false);
const failure = ref("");
const denied = ref(false);
let reportVersion = 0;

async function search() {
  if (!canRead.value || (loading.value && !dirty.value)) return;
  if (picker.value) picker.value.open = false;
  const ticket = ++reportVersion;
  const params = query.value;
  submitted.value = params;
  applied.value = scope.value;
  loading.value = true;
  failure.value = "";
  denied.value = false;
  months.value = [];
  try {
    const result = await getParticipationOverview(params);
    if (ticket !== reportVersion || !canRead.value) return;
    if (result.code !== 0)
      throw Object.assign(new Error(), { response: { data: result } });
    months.value = result.data.months;
    if (!current.value) activeMonth.value = months.value[0]?.month ?? "";
    loading.value = false;
    await nextTick();
    const button = buttons.get(activeMonth.value);
    if (ticket === reportVersion && records.value && button) {
      const box = records.value.getBoundingClientRect();
      const row = button.getBoundingClientRect();
      if (row.bottom > box.bottom)
        records.value.scrollTop += row.bottom - box.bottom + 8;
    }
  } catch (error) {
    if (ticket !== reportVersion || !canRead.value) return;
    denied.value = forbidden(error);
    failure.value = bizErrorMessage(error, "查询参与月报失败");
  } finally {
    if (ticket === reportVersion) loading.value = false;
  }
}

function reset() {
  dateRange.value = defaultDates();
  typeCode.value = "";
  selected.value = undefined;
  descendants.value = true;
  keyword.value = "";
  clearMatches();
  return search();
}

function discard() {
  reportVersion++;
  clearMatches();
  keyword.value = "";
  selected.value = undefined;
  activeMonth.value = "";
  months.value = [];
  applied.value = "";
  submitted.value = undefined;
  loading.value = false;
  failure.value = "";
  denied.value = false;
}
watch(
  canRead,
  allowed => {
    discard();
    if (allowed) {
      loadTypes();
      reset();
    }
  },
  { immediate: true, flush: "sync" }
);
watch(
  canChoose,
  allowed => {
    if (!allowed) {
      clearMatches();
      keyword.value = "";
      if (selected.value || submitted.value?.organizationId) {
        discard();
        failure.value = "组织权限已变化，请核对范围后重新查询";
      }
    }
  },
  { flush: "sync" }
);

onBeforeUnmount(discard);

function pct(value: number) {
  return (value * 100).toFixed(2) + "%";
}
</script>

<template>
  <div class="main monthly-report">
    <header class="line">
      <h1 class="srvf-page-title">参与月报</h1>
      <span>按活动开始日期统计，仅显示报名和考勤都可见的范围。</span>
    </header>
    <SrvfPermEmpty v-if="!canRead" action="查看参与月报" />
    <template v-else>
      <section class="srvf-panel filters" aria-label="月报筛选">
        <div class="line">
          <label for="report-from">活动日期</label>
          <el-date-picker
            :id="['report-from', 'report-to']"
            v-model="dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            range-separator="至"
            start-placeholder="开始"
            end-placeholder="结束"
            :clearable="false"
          />
          <el-select
            v-model="typeCode"
            aria-label="活动类型"
            class="types"
            placeholder="全部活动类型"
            clearable
            :value-on-clear="''"
          >
            <el-option
              v-for="t in types"
              :key="t.value"
              :value="t.value"
              :label="t.label"
            />
          </el-select>
          <span v-if="typeHint" role="status">
            {{ typeHint }}
            <el-button
              v-if="typeHint === '活动类型加载失败'"
              link
              type="primary"
              @click="loadTypes"
            >
              重试
            </el-button>
          </span>
        </div>
        <details v-if="canChoose" ref="picker" @toggle="openPicker">
          <summary ref="orgToggle">
            选择组织 · {{ selected ? orgLabel(selected) : "全部可见组织" }}
          </summary>
          <div class="lookup">
            <div class="line">
              <el-input
                ref="orgInput"
                v-model="keyword"
                clearable
                aria-label="组织名称或编码"
                placeholder="输入组织名称或编码"
                @keydown.enter="onOrgEnter"
              />
              <el-button :loading="finding" @click="loadOrgs"
                >查找组织</el-button
              >
              <el-button link @click="choose()">全部可见组织</el-button>
            </div>
            <p v-if="orgFailure" role="alert">{{ orgFailure }}，可重新查找。</p>
            <p v-else-if="searched" role="status">
              {{
                candidates.length
                  ? "找到 " + candidates.length + " 个组织"
                  : "没有匹配的组织，请换个关键词"
              }}
              {{
                candidates.length === 100
                  ? "（仅显示前 100 个，请缩小范围）"
                  : ""
              }}
            </p>
            <div class="matches">
              <button
                v-for="o in candidates"
                :key="o.id"
                type="button"
                :aria-pressed="selected?.id === o.id"
                @click="choose(o)"
              >
                {{ orgLabel(o) }}
              </button>
            </div>
          </div>
        </details>
        <div class="line">
          <el-checkbox v-if="selected" v-model="descendants"
            >含下级组织</el-checkbox
          >
          <el-button
            type="primary"
            :loading="loading && !dirty"
            @click="search"
          >
            {{ dirty ? "查询月报" : "刷新月报" }}
          </el-button>
          <el-button @click="reset">重置为近 12 个月</el-button>
          <span v-if="dirty" role="status">筛选已更改，查询后生效</span>
        </div>
      </section>

      <section
        class="srvf-panel results"
        aria-labelledby="report-heading"
        :aria-busy="loading"
      >
        <h2 id="report-heading" class="srvf-section-title">按月明细</h2>
        <p v-if="applied" class="scope">本次查询 · {{ applied }}</p>
        <p v-if="loading" role="status">正在查询月报…</p>
        <SrvfPermEmpty v-else-if="denied" action="查看所选范围的月报" />
        <div v-else-if="failure" role="alert">
          {{ failure }}
          <el-button link type="primary" @click="search">
            {{ dirty ? "按新条件查询" : "重试" }}
          </el-button>
        </div>
        <el-empty
          v-else-if="!months.length"
          :image-size="72"
          description="当前条件下没有可见的活动，请调整筛选或核对可见范围"
        />
        <template v-else>
          <div class="line">
            <span>选择月份查看时长分布，也可用 ↑ ↓ 切换。</span>
            <el-button
              :disabled="activeMonth === months[0]?.month"
              @click="move(-1)"
              >上一条</el-button
            >
            <el-button
              :disabled="activeMonth === months[months.length - 1]?.month"
              @click="move(1)"
              >下一条</el-button
            >
          </div>
          <div class="compare">
            <div ref="records" class="records">
              <table>
                <thead>
                  <tr>
                    <th>月份</th>
                    <th>活动数</th>
                    <th>已完结</th>
                    <th>参与人次</th>
                    <th>服务时长<br />（小时）</th>
                    <th>到场率</th>
                    <th>缺席率</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="m in months"
                    :key="m.month"
                    :class="{ active: activeMonth === m.month }"
                  >
                    <th scope="row">
                      <button
                        :ref="node => register(m.month, node)"
                        type="button"
                        :aria-pressed="activeMonth === m.month"
                        :tabindex="activeMonth === m.month ? 0 : -1"
                        @click="activeMonth = m.month"
                        @keydown.down.prevent="move(1)"
                        @keydown.up.prevent="move(-1)"
                        @focus="activeMonth = m.month"
                      >
                        {{ m.month }}
                      </button>
                    </th>
                    <td>{{ m.activityCount }}</td>
                    <td>{{ m.completedActivityCount }}</td>
                    <td>{{ m.participationCount }}</td>
                    <td>{{ m.totalServiceHours }}</td>
                    <td>{{ pct(m.averageAttendanceRate) }}</td>
                    <td>{{ pct(m.noShowRate) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <aside v-if="current" aria-live="polite" aria-atomic="true">
              <h3>{{ current.month }} · 服务时长分布</h3>
              <dl>
                <div v-for="b in DURATION_BUCKETS" :key="b.key">
                  <dt>{{ b.label }}</dt>
                  <dd>{{ current.durationHistogram[b.key] }}</dd>
                </div>
              </dl>
            </aside>
          </div>
          <p class="note">
            到场率和缺席率只统计已完结的活动。同一人参加两场活动计两人次。单场考勤请到活动详情查看「参与核对」。
          </p>
        </template>
      </section>
      <section v-if="months.length" class="srvf-panel">
        <h2 class="srvf-section-title">趋势</h2>
        <MonthlyChart
          :months="months.map(m => m.month)"
          :activity-counts="months.map(m => m.activityCount)"
          :participation-counts="months.map(m => m.participationCount)"
          :attendance-rates="months.map(m => m.averageAttendanceRate)"
          :loading="loading"
        />
      </section>
    </template>
  </div>
</template>

<style scoped>
.monthly-report {
  container-type: inline-size;
  font-size: 14px;
  color: var(--el-text-color-regular);
}

.monthly-report.main-content {
  margin: 24px 24px 0 !important;
}

.srvf-panel {
  padding: 16px;
  margin-top: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base);
}

.line {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
}

.line .el-button + .el-button {
  margin-left: 0;
}

.line :deep(.el-date-editor),
.lookup .el-input {
  flex: 1 1 260px;
  width: auto;
  min-width: 0;
  max-width: 340px;
}

.types {
  width: min(100%, 220px);
}

.filters > * + *,
.compare,
.note,
.scope {
  margin-top: 12px;
}

summary,
button {
  cursor: pointer;
}

summary,
.scope,
.matches button {
  overflow-wrap: anywhere;
}

summary {
  padding-block: 6px;
  color: var(--el-color-primary);
}

.lookup,
aside {
  padding: 12px;
  background: var(--el-fill-color-light);
  border-radius: var(--el-border-radius-base);
}

.matches,
.records {
  overflow: auto;
  overscroll-behavior: contain;
}

.matches {
  max-height: 220px;
}

.matches button {
  display: block;
  width: 100%;
  padding: 8px;
  text-align: left;
  white-space: normal;
}

.matches button:hover,
.matches [aria-pressed="true"],
.active {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

button:focus-visible,
summary:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}

.scope {
  margin-bottom: 12px;
  font-weight: 500;
}

.compare {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 240px;
  gap: 16px;
  align-items: start;
}

.records {
  max-height: 360px;
  scroll-padding-top: 56px;
}

table {
  width: 100%;
  font-variant-numeric: tabular-nums;
  text-align: right;
  border-spacing: 0;
}

th,
td {
  padding: 6px;
  white-space: nowrap;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

th:first-child {
  text-align: left;
}

thead th {
  position: sticky;
  top: 0;
  background: var(--el-fill-color-light);
}

tbody button {
  padding: 6px;
  color: var(--el-color-primary);
}

dl {
  display: grid;
  gap: 12px;
  margin-top: 12px;
}

dl div {
  display: flex;
  justify-content: space-between;
}

dd {
  font-weight: 600;
}

.note {
  font-size: 12px;
}

@container (width < 940px) {
  .compare {
    grid-template-columns: minmax(0, 1fr);
  }

  aside {
    grid-row: 1;
  }

  dl {
    grid-template-columns: repeat(auto-fit, minmax(118px, 1fr));
  }

  .records {
    max-height: 280px;
  }

  th,
  td {
    padding-inline: 4px;
  }
}

@media (width <= 760px) {
  .monthly-report.main-content {
    margin: 12px 12px 0 !important;
  }
}
</style>
