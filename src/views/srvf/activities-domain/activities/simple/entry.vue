<script setup lang="ts">
import { h, onMounted, onBeforeUnmount, ref, computed, watch } from "vue";
import type { ButtonInstance } from "element-plus";
import { onBeforeRouteLeave, useRouter } from "vue-router";
import { addDialog, dialogStore } from "@/components/ReDialog";
import { hasPerms } from "@/utils/auth";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import AddFill from "~icons/ri/add-circle-line";
import { openTemplateManager } from "../templates/open";
import CreateForm from "./create.vue";
import { creationJournal } from "./create-recovery";
import { recoveryStore, simpleDraftPath } from "./state";

const props = defineProps<{
  quickCreate?: boolean;
  userId: string;
  memberId: string;
  drafts: boolean;
}>();
const emit = defineEmits<{ drafts: [] }>();
const router = useRouter();
const error = ref("");
const pending = ref(false);
const cue = ref("");
const second = ref(false);
let active: { closing: boolean; reopen: boolean } | undefined;
const trigger = ref<ButtonInstance>();
const canCreate = computed(
  () => hasPerms("activity.create.record") && !!props.memberId
);
function load() {
  pending.value = false;
  cue.value = "";
  error.value = "";
  if (!props.userId || !props.memberId) return;
  try {
    const first = creationJournal(
      localStorage,
      sessionStorage,
      props.userId,
      props.memberId
    );
    second.value = first.hasOther();
    pending.value =
      second.value ||
      first.hasEntry() ||
      !!recoveryStore(
        localStorage,
        sessionStorage,
        location.origin,
        props.userId
      ).pending();
    if (pending.value) {
      // 仅呈现经当前人和队员隔离的记录状态。上版记录要进入后再核实。
      const current = second.value
        ? creationJournal(
            localStorage,
            sessionStorage,
            props.userId,
            props.memberId,
            true
          )
        : first;
      try {
        const kind = current.summary();
        if (kind === "pending" || kind === "elsewhere") cue.value = "结果待核";
        else if (kind === "saved") cue.value = "已建草稿";
      } catch {
        // 无法辨认的旧记录由原恢复入口处理，不读出内容。
      }
    }
  } catch {
    error.value = "请允许本网站保存草稿恢复记录，再重试。";
  }
}
const form = ref<InstanceType<typeof CreateForm>>();
// App clears all dialogs in its global guard. Decide before the dialog unmounts.
onBeforeRouteLeave(async to => {
  if (!active) return true;
  if (
    !active.closing &&
    to.path !== "/login" &&
    !(await form.value?.confirmClose())
  )
    return false;
  active = undefined;
  return true;
});

function openCreate(fromWorkbench = false) {
  if (!props.userId || error.value || !canCreate.value) return;
  if (active) {
    if (active.closing) active.reopen = true;
    return;
  }
  const session = { closing: false, reopen: false };
  active = session;
  const origin = router.currentRoute.value;
  const owner = { userId: props.userId, memberId: props.memberId };
  const current = () =>
    router.currentRoute.value === origin &&
    props.userId === owner.userId &&
    props.memberId === owner.memberId;
  let showDraftsAfterClose = false;
  // 释放焦点会早于 closed。归还给入口前就允许登记一次重新打开。
  function beginClose() {
    if (active !== session || session.closing) return false;
    session.closing = true;
    return true;
  }
  // 切换后同一点可能已经是新表单的下拉框或操作按钮。仅拦截这次切换紧接的原位二击。
  let switched:
    | Pick<MouseEvent, "timeStamp" | "clientX" | "clientY">
    | undefined;
  function guardSwitch(event: MouseEvent) {
    const previous = switched;
    if (event.type === "click") switched = undefined;
    if (
      previous &&
      event.detail &&
      event.timeStamp - previous.timeStamp < 400 &&
      Math.hypot(
        event.clientX - previous.clientX,
        event.clientY - previous.clientY
      ) <= 12
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  }
  addDialog({
    title: pending.value ? "继续上次创建" : "新建活动",
    width: "min(520px, calc(100vw - 32px))",
    top: "5vh",
    class: "srvf-form-dialog",
    fullscreenIcon: false,
    hideFooter: true,
    open: () => void form.value?.focusStatus(true),
    closeOnClickModal: false,
    destroyOnClose: true,
    // 保留入场动画。还焦时同步撤下旧遮罩，避免首击落到退场中的弹窗。
    transition: {
      name: "dialog-fade",
      onLeave: (_element: Element, finish: () => void) => finish()
    },
    closeDelay: 0,
    closeOnPressEscape: true,
    beforeClose: async done => {
      if ((await form.value?.confirmClose()) && beginClose()) done();
    },
    closeCallBack: ({ options }) => {
      if (active !== session) return;
      session.closing = true;
      // ReDialog 在 closed 回调之后按下标移除旧项。等该实例实际卸载再接续，
      // 避免复用旧表单或让迟到的清理删掉刚打开的窗口。
      watch(
        () => dialogStore.value.includes(options),
        () => {
          if (active !== session) return;
          active = undefined;
          if (!current()) return;
          // 确认放弃记录二后再选记录一，不能在即将销毁的弹窗里重新挂载表单。
          load();
          if (showDraftsAfterClose) return emit("drafts");
          const focused = document.activeElement;
          const unclaimed =
            focused === document.body || focused === document.documentElement;
          if (session.reopen && (unclaimed || focused === trigger.value?.$el))
            return openCreate();
          if (fromWorkbench && unclaimed) trigger.value?.$el.focus();
        },
        { once: true, flush: "post" }
      );
    },
    contentRenderer: ({ options }) =>
      h(CreateForm, {
        key: second.value ? "second" : "first",
        second: second.value,
        ref: form,
        ...owner,
        onMousedownCapture: guardSwitch,
        onClickCapture: guardSwitch,
        onSwitchRecord: (event: MouseEvent) => {
          if (active !== session || session.closing || !current()) return;
          const { detail, timeStamp, clientX, clientY } = event;
          switched = detail ? { timeStamp, clientX, clientY } : undefined;
          second.value = !second.value;
        },
        onLayout: (compact: boolean) => {
          // 只有打开表单才会换位。两份待核记录之间可以直接来回查看。
          if (compact) switched = undefined;
          options.width = compact
            ? "min(520px, calc(100vw - 32px))"
            : "min(1040px, calc(100vw - 32px))";
          options.title =
            compact && (pending.value || form.value?.busy)
              ? "继续上次创建"
              : second.value
                ? "另建活动"
                : "新建活动";
          options.fullscreenIcon = !compact;
          options.top = compact ? "14vh" : "5vh";
        },
        onLater: () => {
          if (beginClose()) options.visible = false;
        },
        onDrafts: () => {
          if (!beginClose()) return;
          if (props.drafts) {
            showDraftsAfterClose = true;
            options.visible = false;
          } else {
            active = undefined;
            emit("drafts");
          }
        },
        onCancel: async () => {
          if ((await form.value?.confirmClose()) && beginClose())
            options.visible = false;
        },
        onCreated: id => {
          if (active !== session || session.closing || !current()) return;
          active = undefined;
          void router.push({
            path: simpleDraftPath(id),
            query: { view: "drafts", edit: "1" }
          });
        }
      })
  });
}
let quick = !!props.quickCreate;
watch(
  () => [props.userId, props.memberId],
  () => {
    load();
    if (quick && props.userId) {
      quick = false;
      openCreate(true);
    }
  },
  { immediate: true }
);
function preventClose(e: BeforeUnloadEvent) {
  if (pending.value) {
    e.preventDefault();
    e.returnValue = "";
  }
}
onMounted(() => window.addEventListener("beforeunload", preventClose));
onBeforeUnmount(() => {
  active = undefined;
  window.removeEventListener("beforeunload", preventClose);
});
defineExpose({ openCreate });
</script>

<template>
  <div class="create-actions" data-testid="simple-entry">
    <span v-if="error" role="alert"
      >{{ error }}<el-button link @click="load">重试</el-button></span
    >
    <el-button
      v-if="drafts && memberId && hasPerms('activity-template.read.catalog')"
      :disabled="!userId"
      @click="openTemplateManager(userId)"
      >管理常用模板</el-button
    >
    <span v-if="cue && canCreate" id="creation-cue">{{ cue }}</span>
    <el-button
      v-if="canCreate"
      ref="trigger"
      type="primary"
      :icon="pending ? undefined : useRenderIcon(AddFill)"
      :aria-describedby="cue ? 'creation-cue' : undefined"
      :aria-label="pending ? '继续上次创建' : '新建活动'"
      :title="pending ? '继续上次创建' : '新建活动'"
      :disabled="!userId || !!error"
      @click="openCreate()"
      ><span>{{ pending ? "继续上次创建" : "新建活动" }}</span></el-button
    >
  </div>
</template>

<style scoped>
.create-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: flex-end;
  font-size: var(--srvf-text-body);
  color: var(--el-text-color-regular);
}

.create-actions .el-button {
  margin: 0;
}
</style>
