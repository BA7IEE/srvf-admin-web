import { optionLabel } from "@/srvf-kit/utils/option-label";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  displayTime,
  beijingIso
} from "@/views/srvf/activities-domain/activities/simple/state";
import { ref, computed, onMounted, onScopeDispose, watch } from "vue";
import dayjs, { type Dayjs } from "dayjs";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { fetchAllPages } from "@/srvf-kit";
import { getActivities, type ActivityItem } from "@/api/srvf-activity";
import { getMembers } from "@/api/srvf-member";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";

const TREND_WEEKS = 12;
/** 真实 activity_type 字典有 39 个细码，不是设计稿假设的 3 类——按本窗口内
 * 实际出现频次取前 N 类 + "其他" 汇总桶，不臆造语义分组（如"哪些码算行动/培训"）。 */
const TREND_TOP_TYPES = 4;
/** 单次分页上限，超出则继续翻页，避免活动量大时静默漏计 */
const FETCH_PAGE_SIZE = 100;
const FETCH_MAX_PAGES = 5;

function tokenColor(varName: string) {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(varName)
    .trim();
}

// 日历选择的是年月日。只有请求边界和服务端时间点才需要转换。
function beijingDay(instant: string) {
  return displayTime(instant, "").slice(0, 10);
}

function monthBounds(date: Dayjs) {
  return {
    dateFrom: beijingIso(
      date.startOf("month").format("YYYY-MM-DD") + "T00:00:00"
    ),
    dateTo: beijingIso(
      date.endOf("month").format("YYYY-MM-DD") + "T23:59:59.999"
    )
  };
}

/** 北京日期的周一起点（不依赖 dayjs 全局 locale/周起点配置，自算，避免隐式假设）。 */
function mondayOf(d: Dayjs) {
  const day = d.day(); // 0=周日..6=周六
  const diffToMonday = day === 0 ? 6 : day - 1;
  return d.subtract(diffToMonday, "day").startOf("day");
}

/** 拉全量活动（按需翻页，安全上限 FETCH_MAX_PAGES 页）。 */
async function fetchAllActivities(dateFrom: string, dateTo: string) {
  const { items } = await fetchAllPages(
    (page, pageSize) => getActivities({ dateFrom, dateTo, page, pageSize }),
    { pageSize: FETCH_PAGE_SIZE, maxPages: FETCH_MAX_PAGES }
  );
  return items;
}

/**
 * 工作台仪表盘补件：额外 KPI（在册队员/本月活动）+ 出勤趋势堆叠柱 + 活动日历。
 * 与既有 utils/hook.ts（审批横扫队列）职责分开，互不改动。
 */
export function useWorkbenchDashboard() {
  const today = dayjs(beijingDay(new Date().toISOString()));
  const calendarDate = ref(today.toDate());
  const canReadMembers = hasPerms("member.read.record");
  const dict = useSrvfDictStoreHook();

  /* -------------------- 额外 KPI：在册队员 / 本月活动 -------------------- */
  const memberTotal = ref<number | null>(null);
  const monthActivityTotal = ref<number | null>(null);

  async function loadExtraKpis() {
    const tasks: Promise<void>[] = [];
    if (canReadMembers) {
      tasks.push(
        getMembers({ status: "ACTIVE", pageSize: 1 })
          .then(({ code, data }) => {
            if (code === 0) memberTotal.value = data.total;
          })
          .catch(() => {
            // 静默：额外 KPI 取不到不影响页面其它部分
          })
      );
    }
    tasks.push(
      getActivities({ ...monthBounds(today), pageSize: 1 })
        .then(({ code, data }) => {
          if (code === 0) monthActivityTotal.value = data.total;
        })
        .catch(() => {})
    );
    await Promise.all(tasks);
  }

  /* -------------------- 出勤趋势·近12周（按活动类型堆叠，度量=行动数） -------------------- */
  const trendLoading = ref(false);
  const trendWeeks = ref<string[]>([]);
  const trendSeries = ref<{ name: string; data: number[]; color: string }[]>(
    []
  );

  async function loadTrend() {
    trendLoading.value = true;
    try {
      const mondays: Dayjs[] = [];
      for (let i = TREND_WEEKS - 1; i >= 0; i--) {
        mondays.push(mondayOf(today.subtract(i, "week")));
      }
      const from = beijingIso(mondays[0].format("YYYY-MM-DD") + "T00:00:00");
      const to = beijingIso(today.format("YYYY-MM-DD") + "T23:59:59.999");

      const [items] = await Promise.all([
        fetchAllActivities(from, to),
        dict.ensureTypes(["activity_type"])
      ]);

      const bucketIndex = new Map(
        mondays.map((m, i) => [m.format("YYYY-MM-DD"), i])
      );

      // 按真实 activityTypeCode 统计本窗口内出现频次，纯客观排序取 top-N，不臆造分组语义
      const freq = new Map<string, number>();
      for (const item of items) {
        freq.set(
          item.activityTypeCode,
          (freq.get(item.activityTypeCode) ?? 0) + 1
        );
      }
      const sortedTypes = [...freq.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([t]) => t);
      const topTypes = sortedTypes.slice(0, TREND_TOP_TYPES);
      const hasOther = sortedTypes.length > TREND_TOP_TYPES;

      const OTHER_KEY = "__other__";
      const seriesMap = new Map<string, number[]>();
      for (const t of topTypes)
        seriesMap.set(t, new Array(TREND_WEEKS).fill(0));
      if (hasOther) seriesMap.set(OTHER_KEY, new Array(TREND_WEEKS).fill(0));

      for (const item of items) {
        const key = mondayOf(dayjs(beijingDay(item.startAt))).format(
          "YYYY-MM-DD"
        );
        const idx = bucketIndex.get(key);
        if (idx === undefined) continue; // 防御：查询范围外的数据不计入
        const seriesKey = topTypes.includes(item.activityTypeCode)
          ? item.activityTypeCode
          : OTHER_KEY;
        const arr = seriesMap.get(seriesKey);
        if (arr) arr[idx] += 1;
      }

      const palette = [
        tokenColor("--srvf-red"),
        tokenColor("--srvf-navy"),
        tokenColor("--srvf-gold"),
        tokenColor("--srvf-navy-mid")
      ];

      trendWeeks.value = mondays.map(m => m.format("MM-DD"));
      trendSeries.value = [
        ...topTypes.map((t, i) => ({
          name: optionLabel(dict, "activity_type", t),
          data: seriesMap.get(t) ?? [],
          color: palette[i % palette.length]
        })),
        ...(hasOther
          ? [
              {
                name: "其他",
                data: seriesMap.get(OTHER_KEY) ?? [],
                color: tokenColor("--ink-300")
              }
            ]
          : [])
      ];
    } catch (error: any) {
      message(bizErrorMessage(error, "加载出勤趋势失败"), {
        type: "error"
      });
    } finally {
      trendLoading.value = false;
    }
  }

  /* -------------------- 活动日历（当前可见月份有活动的日期） -------------------- */
  const calendarActivities = ref<ActivityItem[]>([]);
  const calendarLoading = ref(false);

  // 组件接收的是日历上的年月日，不能直接把当前时间点交给设备时区解释。
  const calendarToday = ref(today.format("YYYY-MM-DD"));
  function selectToday() {
    calendarToday.value = beijingDay(new Date().toISOString());
    calendarDate.value = dayjs(calendarToday.value).toDate();
  }

  // 跨北京零点只更新当天标记，不改变手选日期或触发查询。
  let midnightTimer: number;
  function updateTodayMarker() {
    const now = new Date();
    calendarToday.value = beijingDay(now.toISOString());
    const tomorrow = dayjs(calendarToday.value)
      .add(1, "day")
      .format("YYYY-MM-DD");
    const midnight = Date.parse(beijingIso(tomorrow + "T00:00:00"));
    midnightTimer = window.setTimeout(
      updateTodayMarker,
      midnight - now.getTime()
    );
  }
  onScopeDispose(() => window.clearTimeout(midnightTimer));

  watch(
    () => dayjs(calendarDate.value).format("YYYY-MM"),
    () => loadCalendarMonth(calendarDate.value)
  );

  async function loadCalendarMonth(monthStart: Date) {
    calendarLoading.value = true;
    try {
      const { dateFrom, dateTo } = monthBounds(dayjs(monthStart));
      const items = await fetchAllActivities(dateFrom, dateTo);
      calendarActivities.value = items;
    } catch (error: any) {
      message(bizErrorMessage(error, "加载活动日历失败"), {
        type: "error"
      });
    } finally {
      calendarLoading.value = false;
    }
  }

  const activitiesByDate = computed(() => {
    const map = new Map<string, ActivityItem[]>();
    for (const item of calendarActivities.value) {
      const key = beijingDay(item.startAt);
      const arr = map.get(key) ?? [];
      arr.push(item);
      map.set(key, arr);
    }
    return map;
  });

  function activitiesOnDate(dateStr: string) {
    return activitiesByDate.value.get(dateStr) ?? [];
  }

  onMounted(() => {
    updateTodayMarker();
    loadExtraKpis();
    loadTrend();
    loadCalendarMonth(calendarDate.value);
  });

  return {
    canReadMembers,
    memberTotal,
    monthActivityTotal,
    trendLoading,
    trendWeeks,
    trendSeries,
    calendarDate,
    calendarLoading,
    activitiesOnDate,
    calendarToday,
    selectToday
  };
}
