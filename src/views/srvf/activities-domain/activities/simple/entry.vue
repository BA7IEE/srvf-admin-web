<script setup lang="ts">
import {
  h,
  nextTick,
  onMounted,
  onBeforeUnmount,
  ref,
  computed,
  watch
} from "vue";
import type { ButtonInstance } from "element-plus";
import { onBeforeRouteLeave, useRouter } from "vue-router";
import { addDialog } from "@/components/ReDialog";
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
  compact: boolean;
}>();
const emit = defineEmits<{ drafts: [] }>();
const router = useRouter();
const error = ref("");
const pending = ref(false);
const second = ref(false);
const dialogOpen = ref(false);
const trigger = ref<ButtonInstance>();
const canCreate = computed(
  () => hasPerms("activity.create.record") && !!props.memberId
);
function load() {
  pending.value = false;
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
  } catch {
    error.value = "请允许本网站保存草稿恢复记录，再重试。";
  }
}
const form = ref<InstanceType<typeof CreateForm>>();
// App clears all dialogs in its global guard. Decide before the dialog unmounts.
onBeforeRouteLeave(async to => {
  if (!dialogOpen.value) return true;
  if (to.path !== "/login" && !(await form.value?.confirmClose())) return false;
  dialogOpen.value = false;
  return true;
});

function openCreate(fromWorkbench = false) {
  if (dialogOpen.value || !props.userId || error.value || !canCreate.value)
    return;
  dialogOpen.value = true;
  const origin = router.currentRoute.value;
  const owner = { userId: props.userId, memberId: props.memberId };
  let showDraftsAfterClose = false;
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
    // 本页关窗走组件自身的 closed。跨路由由应用清理，避免旧窗口的延迟回调移除下一扇。
    closeDelay: 0,
    closeOnPressEscape: true,
    beforeClose: async done => {
      if (await form.value?.confirmClose()) done();
    },
    closeCallBack: () => {
      const restore = fromWorkbench && dialogOpen.value;
      dialogOpen.value = false;
      load();
      if (showDraftsAfterClose) return emit("drafts");
      // 从工作台进入时原按钮已经卸载。只在仍停留于本列表且焦点无处可回时接住。
      if (!restore) return;
      void nextTick(() => {
        if (
          !dialogOpen.value &&
          router.currentRoute.value === origin &&
          props.userId === owner.userId &&
          props.memberId === owner.memberId &&
          (document.activeElement === document.body ||
            document.activeElement === document.documentElement)
        )
          trigger.value?.$el.focus();
      });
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
          if (
            !dialogOpen.value ||
            props.userId !== owner.userId ||
            props.memberId !== owner.memberId
          )
            return;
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
          options.visible = false;
        },
        onDrafts: () => {
          if (props.drafts) {
            showDraftsAfterClose = true;
            options.visible = false;
          } else {
            dialogOpen.value = false;
            emit("drafts");
          }
        },
        onCancel: async () => {
          if (await form.value?.confirmClose()) options.visible = false;
        },
        onCreated: id => {
          dialogOpen.value = false;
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
onBeforeUnmount(() => window.removeEventListener("beforeunload", preventClose));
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
    <el-button
      v-if="canCreate"
      ref="trigger"
      type="primary"
      :icon="useRenderIcon(AddFill)"
      :aria-label="pending ? '继续上次创建' : '新建活动'"
      :title="pending ? '继续上次创建' : '新建活动'"
      :disabled="!userId || !!error"
      @click="openCreate()"
      ><span v-if="!compact">{{
        pending ? "继续上次创建" : "新建活动"
      }}</span></el-button
    >
  </div>
</template>

<style scoped>
.create-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}

.create-actions .el-button {
  margin: 0;
}
</style>
