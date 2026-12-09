<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import { recentSessionEpoch } from "@/utils/auth";
import {
  downloadRegistrationAttachment,
  listRegistrationAttachments,
  type RegistrationAttachment
} from "@/api/srvf-registration";
import { message } from "@/utils/message";

const props = defineProps<{ activityId: string; registrationId: string }>();
const open = ref(false);
const loading = ref(false);
const failed = ref(false);
const files = ref<RegistrationAttachment[]>([]);
const downloading = ref<string>();
let pending: AbortController | undefined;

function reset() {
  pending?.abort();
  pending = undefined;
  files.value = [];
  downloading.value = undefined;
}

watch(open, value => {
  if (!value) reset();
});
watch(
  [recentSessionEpoch, () => props.activityId, () => props.registrationId],
  () => {
    reset();
    open.value = false;
  },
  { flush: "sync" }
);
onBeforeUnmount(reset);

async function show() {
  reset();
  const task = new AbortController();
  pending = task;
  failed.value = false;
  loading.value = true;
  open.value = true;
  try {
    const reply = await listRegistrationAttachments(
      props.activityId,
      props.registrationId,
      task.signal
    );
    if (task.signal.aborted) return;
    if (reply.code !== 0) throw new Error(reply.message);
    files.value = reply.data;
  } catch {
    if (!task.signal.aborted) failed.value = true;
  } finally {
    if (pending === task) {
      pending = undefined;
      loading.value = false;
    }
  }
}

async function download(file: RegistrationAttachment) {
  if (pending) return;
  const task = new AbortController();
  pending = task;
  downloading.value = file.id;
  try {
    const blob = await downloadRegistrationAttachment(
      props.activityId,
      props.registrationId,
      file.id,
      task.signal
    );
    if (task.signal.aborted) return;
    if (blob.type !== "application/octet-stream")
      throw new Error("响应类型不正确");
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.originalName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    if (!task.signal.aborted)
      message("附件下载失败，请确认审批权限后重试", { type: "error" });
  } finally {
    if (pending === task) {
      pending = undefined;
      downloading.value = undefined;
    }
  }
}
</script>

<template>
  <el-button link type="primary" @click="show">报名附件</el-button>
  <el-dialog
    v-if="open"
    v-model="open"
    title="报名附件"
    width="min(440px, 92vw)"
    append-to-body
  >
    <p v-if="loading" role="status">正在读取报名附件…</p>
    <el-alert
      v-else-if="failed"
      title="无法读取报名附件，请确认审批权限后重试"
      type="error"
      :closable="false"
    />
    <el-empty
      v-else-if="!files.length"
      description="没有可查看的附件"
      :image-size="64"
    />
    <ul v-else class="space-y-3">
      <li v-for="file in files" :key="file.id" class="flex-bc flex-wrap gap-2">
        <span class="break-all"
          >{{ file.label }} · {{ file.originalName }}</span
        >
        <el-button
          link
          type="primary"
          :loading="downloading === file.id"
          :disabled="!!downloading"
          @click="download(file)"
        >
          下载附件
        </el-button>
      </li>
    </ul>
  </el-dialog>
</template>
