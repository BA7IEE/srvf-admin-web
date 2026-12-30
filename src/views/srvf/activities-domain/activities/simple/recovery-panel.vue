<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useEventListener } from "@vueuse/core";
import { mayRemoveCreation, type RecoveryMode } from "./create-recovery";

const props = defineProps<{
  mode: RecoveryMode;
  busy: boolean;
  invalid: boolean;
  error: string;
  pictures: boolean;
  hasSelection: boolean;
  interrupted: boolean;
  alternate: string;
  recordName: string;
  second: boolean;
  localInput: boolean;
}>();
const emit = defineEmits<{
  retry: [];
  verify: [];
  switchRecord: [event: MouseEvent];
  open: [];
  drafts: [];
  later: [];
  finish: [];
}>();

const step = ref<"result" | "retry" | "finish">("result");
const panel = ref<HTMLElement>();
const canFinish = computed(() => mayRemoveCreation(props.mode));
const ordinal = computed(() =>
  props.recordName ? (props.second ? "记录二" : "记录一") : ""
);
const status = computed(() => {
  if (props.busy && props.mode !== "checking")
    return {
      title: props.mode === "saved" ? "正在核对草稿" : "正在创建草稿",
      detail: "请保留此窗口，不必重复操作。"
    };
  if (step.value === "retry")
    return {
      title: ordinal.value
        ? `要重试${ordinal.value}的创建吗？`
        : "要再次提交上次的内容吗？",
      detail:
        "如果上次没建成，这次会用上次填写的内容创建一份草稿。如已建成，将尝试打开原活动。"
    };
  if (step.value === "finish")
    return {
      title: ordinal.value
        ? `移除本机的${ordinal.value}？`
        : "移除本机恢复记录？",
      detail:
        (props.hasSelection ? "未保存的所选图片将丢失。" : "") +
        (ordinal.value ? "另一份记录会保留。" : "") +
        "移除后无法再从这里继续。已提交的请求不会撤销，服务器上的草稿也不会删除。请先到我的草稿核对。"
    };
  switch (props.mode) {
    case "checking":
      return {
        title: "正在核对发起资格",
        detail: "正在读取当前账号和可发起的组织。"
      };
    case "pending":
      return {
        title: "还不能确定草稿是否创建成功",
        detail:
          props.error || "请先查看我的草稿。如果已找到这场活动，直接打开即可。"
      };
    case "saved":
      return {
        title: "服务器已创建草稿",
        detail: props.error || "请打开活动核对当前状态。不会重复创建。"
      };
    case "elsewhere":
      return {
        title: props.error
          ? "请先核对其他窗口的记录"
          : "这份内容已在其他窗口提交",
        detail:
          props.error ||
          "请到原窗口核对结果，或查看我的草稿。此处不会再次提交。"
      };
    case "legacy":
      return {
        title: "无法核对原来的发起人",
        detail:
          "旧记录缺少提交时的队员信息。请先查看我的草稿。此处不显示旧内容，也不会重试或移除记录。"
      };
    default:
      return {
        title: props.invalid
          ? "请重新核对身份"
          : props.interrupted
            ? "上次的创建结果仍未确认"
            : props.localInput
              ? "本机填写已保留，尚未提交"
              : "暂时无法继续创建",
        detail: props.error
      };
  }
});

async function focus() {
  await nextTick();
  panel.value
    ?.querySelector<HTMLElement>("button:not(:disabled), [data-loading]")
    ?.focus();
}
function back() {
  if (step.value === "result" || props.busy) return false;
  step.value = "result";
  return true;
}
function proceed() {
  if (props.busy) return;
  if (step.value === "retry" && props.mode === "pending") emit("retry");
  else if (step.value === "finish" && canFinish.value) emit("finish");
}
watch(
  () => [props.mode, props.busy],
  () => {
    step.value = "result";
    void focus();
  }
);
watch(step, focus);
onMounted(focus);
useEventListener(
  () => panel.value?.closest('[role="dialog"]'),
  "mousedown",
  (event: MouseEvent) => {
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    void focus();
  }
);
defineExpose({ focus, back });
</script>

<template>
  <section ref="panel" aria-live="polite" class="creation-state">
    <p v-if="recordName" class="record-name">{{ recordName }}</p>
    <h3
      :data-loading="busy || mode === 'checking' ? '' : undefined"
      tabindex="-1"
    >
      {{ status.title }}
    </h3>
    <p>{{ status.detail }}</p>
    <template v-if="!busy && mode !== 'checking'">
      <div v-if="step !== 'result'" key="confirm" class="actions confirmation">
        <el-button @click="back">返回</el-button>
        <el-button type="primary" @click="proceed">{{
          step === "retry" ? "确认重试" : "确认移除"
        }}</el-button>
      </div>
      <template v-else>
        <div v-if="!invalid" key="result" class="actions result">
          <el-button
            v-if="mode === 'saved'"
            type="primary"
            @click="emit('open')"
            >{{ pictures ? "继续保存图片" : "打开当前活动" }}</el-button
          >
          <el-button
            :type="mode === 'saved' ? 'default' : 'primary'"
            @click="emit('drafts')"
            >查看我的草稿</el-button
          >
          <el-button v-if="mode === 'pending'" @click="step = 'retry'"
            >用原操作重试</el-button
          >
          <el-button v-if="mode === 'failed'" @click="emit('verify')"
            >重新核对资格</el-button
          >
        </div>
        <div v-if="alternate" class="other-record">
          <el-button
            link
            type="primary"
            @click="emit('switchRecord', $event)"
            >{{ alternate }}</el-button
          >
          <span>{{
            recordName
              ? "本页已保留两份记录，切换不会提交。"
              : "单独填写，保留这份记录。"
          }}</span>
        </div>
        <div class="actions secondary">
          <el-button v-if="canFinish" link @click="step = 'finish'"
            >移除本机记录</el-button
          >
          <el-button text @click="emit('later')">{{
            mode === "pending"
              ? "暂时关闭，稍后确认"
              : canFinish || interrupted || mode === "legacy"
                ? "暂时关闭"
                : "取消"
          }}</el-button>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped lang="scss">
.creation-state {
  margin-inline: -4px;
  line-height: 1.65;
  color: var(--el-text-color-regular);

  h3 {
    margin-bottom: 6px;
    font-size: var(--el-font-size-medium);
    font-weight: 600;
    color: var(--el-text-color-primary);
    outline: none;
  }
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 20px;

  .el-button {
    margin: 0;
  }
}

.record-name {
  margin-bottom: 6px;
  font-size: var(--el-font-size-small);
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-regular);
}

.other-record {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  align-items: center;
  margin-top: 12px;
  font-size: var(--el-font-size-small);

  .el-button {
    min-height: 32px;
  }
}

.confirmation {
  justify-content: space-between;
  padding-bottom: 8px;
}

.secondary {
  justify-content: space-between;
  padding-top: 10px;
  margin-top: 16px;
  border-top: 1px solid var(--el-border-color-lighter);

  .el-button:last-child {
    margin-left: auto;
  }
}

@media (width <= 540px) {
  .other-record .el-button,
  .actions .el-button {
    min-height: 44px;
    padding-inline: 8px;
  }

  .result .el-button {
    flex: 1 1 100%;
  }
}
</style>
