<script setup lang="ts">
import { h, onMounted, onBeforeUnmount, ref, computed, watch } from "vue";
import { onBeforeRouteLeave, useRouter } from "vue-router";
import { addDialog, closeDialog } from "@/components/ReDialog";
import { hasPerms } from "@/utils/auth";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import AddFill from "~icons/ri/add-circle-line";
import { openTemplateManager } from "../templates/open";
import CreateForm from "./create.vue";
import { recoveryStore, simpleDraftPath } from "./state";

const props = defineProps<{
  quickCreate?: boolean;
  userId: string;
  hasMember: boolean;
  drafts: boolean;
  compact: boolean;
}>();
const router = useRouter();
const error = ref("");
const pending = ref(false);
const dialogOpen = ref(false);
const canCreate = computed(
  () => hasPerms("activity.create.record") && props.hasMember
);
function load() {
  pending.value = false;
  error.value = "";
  if (!props.userId) return;
  try {
    pending.value = !!recoveryStore(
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

function openCreate() {
  if (dialogOpen.value || !props.userId || error.value || !canCreate.value)
    return;
  dialogOpen.value = true;
  addDialog({
    title: "新建活动",
    width: "min(1040px, calc(100vw - 32px))",
    top: "5vh",
    class: "srvf-form-dialog",
    fullscreenIcon: true,
    hideFooter: true,
    closeOnClickModal: false,
    closeOnPressEscape: false,
    beforeClose: async done => {
      if (await form.value?.confirmClose()) done();
    },
    closeCallBack: () => {
      dialogOpen.value = false;
      load();
    },
    contentRenderer: ({ options, index }) =>
      h(CreateForm, {
        ref: form,
        userId: props.userId,
        onCancel: async () => {
          if (await form.value?.confirmClose()) closeDialog(options, index);
        },
        onCreated: id => {
          closeDialog(options, index);
          router.push({
            path: simpleDraftPath(id),
            query: { view: "drafts", edit: "1" }
          });
        }
      })
  });
}
let quick = !!props.quickCreate;
watch(
  () => props.userId,
  () => {
    load();
    if (quick && props.userId) {
      quick = false;
      openCreate();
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
      v-if="drafts && hasMember && hasPerms('activity-template.read.catalog')"
      :disabled="!userId"
      @click="openTemplateManager(userId)"
      >管理常用模板</el-button
    >
    <el-button
      v-if="canCreate"
      type="primary"
      :icon="useRenderIcon(AddFill)"
      :aria-label="pending ? '继续上次创建' : '新建活动'"
      :title="pending ? '继续上次创建' : '新建活动'"
      :disabled="!userId || !!error"
      @click="openCreate"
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
