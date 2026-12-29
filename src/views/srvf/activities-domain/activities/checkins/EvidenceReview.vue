<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import dayjs from "dayjs";
import { getActivityCheckIns } from "@/api/srvf-activity-checkin";
import { getMyGlobalPermissions } from "@/api/srvf-authz";
import { recentSessionEpoch } from "@/utils/auth";
import { readEvidence } from "./review";
const props = defineProps<{ activityId: string }>();
const result = shallowRef<Awaited<ReturnType<typeof readEvidence>>>();
const busy = ref(false);
const notice = ref("");
const filter = ref("all");
const page = ref(1);
const rows = computed(
  () =>
    result.value?.flagged.filter(row =>
      filter.value === "missing"
        ? row.checkOutAt === null
        : filter.value === "geo"
          ? row.outOfRange || !row.geoVerified
          : true
    ) ?? []
);
let generation = 0;
function clear() {
  generation++;
  busy.value = false;
  result.value = undefined;
  notice.value = "";
  filter.value = "all";
  page.value = 1;
}
watch([() => props.activityId, recentSessionEpoch], clear, { flush: "sync" });
watch(filter, () => {
  page.value = 1;
});
onBeforeUnmount(clear);
async function review() {
  clear();
  const run = generation;
  const current = () => generation === run;
  busy.value = true;
  try {
    const auth = await getMyGlobalPermissions();
    if (!current()) return;
    if (auth.code !== 0 || !Array.isArray(auth.data?.permissions))
      throw Error();
    if (!auth.data.permissions.includes("attendance.read.sheet")) {
      notice.value = "当前账号无权读取全场打卡凭据。";
      return;
    }
    const data = await readEvidence(
      props.activityId,
      getActivityCheckIns,
      current,
      (count, total) => {
        notice.value = `已读 ${count} / ${total} 条`;
      }
    );
    if (current()) {
      result.value = data;
      notice.value = "";
    }
  } catch {
    if (current())
      notice.value = "核对未完成。请确认权限和网络，名单变化后请重新核对。";
  } finally {
    if (current()) busy.value = false;
  }
}
</script>
<template>
  <section aria-label="打卡凭据核对" class="my-3">
    <el-button type="primary" :loading="busy" @click="review"
      >跨页核对打卡凭据</el-button
    >
    <el-button v-if="busy || result" @click="clear">{{
      busy ? "停止核对" : "收起并清除"
    }}</el-button>
    <p role="status">{{ notice }}</p>
    <template v-if="result">
      <p class="my-2">
        共 {{ result.total }} 条凭据，{{ result.flagged.length }}
        条含缺失或未校验信息。凭据条数不等于本场签退人数。
      </p>
      <p>
        凭据不含场次编号。请负责人或考勤协办按队员和时间到手机「签到与考勤」核实场次及实际到离。没有凭据不能判定缺席，位置未校验也不代表违规。
      </p>
      <el-radio-group
        v-if="result.flagged.length"
        v-model="filter"
        class="my-2"
        aria-label="核对原因"
      >
        <el-radio-button value="all">全部待核</el-radio-button>
        <el-radio-button value="missing"
          >无签退时间（{{ result.missing }}）</el-radio-button
        >
        <el-radio-button value="geo"
          >位置未校验（{{ result.location }}）</el-radio-button
        >
      </el-radio-group>
      <el-table
        v-if="rows.length"
        :data="rows.slice((page - 1) * 20, page * 20)"
        row-key="id"
        max-height="340"
      >
        <el-table-column label="队员" min-width="130"
          ><template #default="{ row }">{{
            row.member?.label || "未提供姓名"
          }}</template></el-table-column
        >
        <el-table-column label="签到时间" min-width="160"
          ><template #default="{ row }">{{
            dayjs(row.checkInAt).format("YYYY-MM-DD HH:mm")
          }}</template></el-table-column
        >
        <el-table-column label="签退时间" min-width="160"
          ><template #default="{ row }">{{
            row.checkOutAt
              ? dayjs(row.checkOutAt).format("YYYY-MM-DD HH:mm")
              : "未记录"
          }}</template></el-table-column
        >
        <el-table-column label="核对原因" min-width="170"
          ><template #default="{ row }">{{
            [
              row.checkOutAt === null && "无签退时间",
              row.outOfRange && "超出范围",
              !row.geoVerified && "位置未校验"
            ]
              .filter(Boolean)
              .join("、")
          }}</template></el-table-column
        >
      </el-table>
      <p v-else>当前条件下没有待核凭据。</p>
      <el-pagination
        v-if="rows.length > 20"
        v-model:current-page="page"
        :page-size="20"
        :total="rows.length"
        layout="prev, pager, next"
      />
    </template>
  </section>
</template>
