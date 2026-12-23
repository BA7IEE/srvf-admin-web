<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { hasPerms } from "@/utils/auth";
import { canReadAdminDraft } from "./state";
import { getAdminMe } from "@/api/user";
import { bizErrorMessage } from "@/api/srvf-error";
import { getActivity } from "@/api/srvf-activity";
import {
  departmentMetrics,
  type DepartmentMetric,
  type DepartmentMetricSet
} from "@/api/srvf-activity-templates";

const props = defineProps<{
  activityId: string;
  userId: string;
  updatedAt: string;
  disabled: boolean;
}>();
const emit = defineEmits<{ saved: []; invalidate: [] }>();
const choice = ref("");
const busy = ref(false);
const stale = ref(false);
const problem = ref("");
const current = ref<DepartmentMetric>();
const options = ref<DepartmentMetricSet[]>([]);
let live = true;
onBeforeUnmount(() => {
  live = false;
});
const dirty = computed(
  () =>
    !!choice.value && current.value?.metricRequirementCode === "unconfigured"
);
defineExpose({ busy, dirty });

async function read() {
  const result = await departmentMetrics.read(props.activityId);
  if (result.code !== 0 || result.data.activityId !== props.activityId)
    throw new Error("无法确认活动的成果要求");
  return result.data;
}
async function check() {
  if (busy.value || props.disabled || dirty.value) return;
  busy.value = true;
  problem.value = "";
  choice.value = "";
  stale.value = false;
  current.value = undefined;
  try {
    const saved = await read();
    if (!live) return;
    // 已有选择只回显，避免替发起人改掉原要求。
    options.value = [];
    if (
      saved.metricRequirementCode === "unconfigured" &&
      hasPerms("activity-metric.read.catalog")
    ) {
      const rows: DepartmentMetricSet[] = [];
      for (let page = 1; live; page++) {
        const { data, code } = await departmentMetrics.options({
          page,
          pageSize: 100,
          statusCode: "active"
        });
        if (!live) return;
        const items: DepartmentMetricSet[] = data.items;
        if (code !== 0 || items.some(row => row.statusCode !== "active"))
          throw new Error("可选成果要求读取不完整");
        rows.push(...items);
        if (
          rows.length === data.total &&
          new Set(rows.map(row => row.id)).size === rows.length
        )
          break;
        if (!items.length || rows.length >= data.total)
          throw new Error("成果要求有变化");
      }
      options.value = rows;
    }
    current.value = saved;
  } catch (e) {
    problem.value = bizErrorMessage(e, "无法核对成果要求，请重试。");
  } finally {
    busy.value = false;
  }
}
async function save() {
  const baseline = current.value;
  if (
    props.disabled ||
    busy.value ||
    stale.value ||
    !choice.value ||
    baseline?.metricRequirementCode !== "unconfigured"
  )
    return;
  const next = options.value.find(row => row.id === choice.value);
  if (!next && choice.value !== "none") return;
  busy.value = true;
  problem.value = "";
  let sent = false;
  try {
    const me = await getAdminMe();
    if (!live) return;
    if (
      me.code !== 0 ||
      me.data.userId !== props.userId ||
      !canReadAdminDraft(me.data.role) ||
      !hasPerms("activity.update.record") ||
      (!!next && !hasPerms("activity-metric.read.catalog"))
    ) {
      emit("invalidate");
      return;
    }
    const { data, code } = await getActivity(props.activityId);
    if (!live || props.disabled) return;
    if (
      code !== 0 ||
      data.id !== props.activityId ||
      data.statusCode !== "draft" ||
      data.updatedAt !== props.updatedAt
    ) {
      // 尚未发送保存请求，保留用户选择和离开保护，禁止再次提交过期内容。
      stale.value = true;
      problem.value =
        "草稿有变化，成果要求未保存。请记下当前选择，重新读取草稿后再核对。";
      return;
    }
    sent = true;
    const response = await departmentMetrics.save(props.activityId, {
      operationKey: crypto.randomUUID(),
      expectedRevision: baseline.metricSelectionRevision,
      metricSelection: {
        metricRequirementCode: next ? "required" : "not_required",
        metricSetPointer: next
          ? {
              id: next.id,
              code: next.code,
              version: next.version,
              schemaVersion: next.schemaVersion,
              definitionHash: next.definitionHash
            }
          : null
      }
    });
    const confirmed = await read();
    if (!live) return;
    if (
      response.code !== 0 ||
      response.data.activityId !== props.activityId ||
      confirmed.metricSelectionRevision !==
        response.data.metricSelectionRevision ||
      confirmed.metricRequirementCode !==
        (next ? "required" : "not_required") ||
      confirmed.metricSetPointer?.id !== next?.id
    )
      throw new Error("无法核对保存结果");
    choice.value = "";
    emit("saved");
  } catch (e) {
    if (sent) current.value = undefined;
    problem.value = bizErrorMessage(e, "无法确认是否保存，请先核对成果要求。");
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <el-card class="mt-3" shadow="never">
    <h2 class="srvf-section-title mb-2!">成果要求</h2>
    <p class="mb-2">
      发起人还没有选好成果要求时，可以在这里帮他补上。已有的选择会保留。
    </p>
    <p v-if="disabled" class="mb-2">请先处理上方的修改。</p>
    <p
      v-if="
        current?.metricRequirementCode === 'unconfigured' &&
        !hasPerms('activity-metric.read.catalog')
      "
      class="mb-2"
    >
      你没有查看成果目录的权限。只有确定本次不用填报成果时，才选「无需填报成果」。需要填报时，请联系有目录权限的管理员。
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <el-button :disabled="disabled || busy || dirty" @click="check"
        >核对成果要求</el-button
      >
      <template v-if="current?.metricRequirementCode === 'unconfigured'">
        <el-select
          v-model="choice"
          :disabled="busy || disabled || stale"
          aria-label="补充成果要求"
          placeholder="请选择成果要求"
          style="max-width: 320px"
        >
          <el-option label="无需填报成果" value="none" />
          <el-option
            v-for="row in options"
            :key="row.id"
            :label="row.definition.name + '（第 ' + row.version + ' 版）'"
            :value="row.id"
          />
        </el-select>
        <el-button
          type="primary"
          :disabled="disabled || !choice || stale"
          :loading="busy"
          @click="save"
          >保存成果要求</el-button
        >
        <el-button v-if="dirty" :disabled="busy" @click="choice = ''"
          >取消选择</el-button
        >
      </template>
      <span v-else-if="current">{{
        current.metricRequirementCode === "not_required"
          ? "无需填报成果"
          : "需要填报：" + current.metricSetName
      }}</span>
    </div>
    <p v-if="problem" role="alert" class="mt-2 text-(--el-color-danger)">
      {{ problem }}
    </p>
  </el-card>
</template>
