<script setup lang="ts">
import { ref, watch } from "vue";
import { hasPerms } from "@/utils/auth";
import {
  activityBizErrorMessage,
  setActivityCover,
  setManagedActivityCover
} from "@/api/srvf-activity";
import {
  attachmentBizErrorMessage,
  uploadAttachment,
  uploadManagedActivityImage
} from "@/api/srvf-attachment";

const props = defineProps<{
  activityId: string;
  coverUrl?: string | null;
  editable?: boolean;
  managed?: boolean;
}>();
const emit = defineEmits<{
  changed: [];
  "update:coverUrl": [url: string | null];
}>();
const image = ref(props.coverUrl ?? null);
const busy = ref(false);
const problem = ref("");
const fileInput = ref<HTMLInputElement>();
watch(
  () => [props.activityId, props.coverUrl] as const,
  ([, url]) => {
    image.value = url ?? null;
    problem.value = "";
  }
);

async function setCover(id: string, attachmentId: string | null) {
  let url: string | null;
  if (props.managed) {
    const result = await setManagedActivityCover(id, attachmentId);
    if (result.code !== 0) throw new Error("保存封面失败");
    url = result.data.activity.coverImageUrl;
  } else {
    const result = await setActivityCover(id, attachmentId);
    if (result.code !== 0) throw new Error("保存封面失败");
    url = result.data.coverImageUrl;
  }
  if (id !== props.activityId) return;
  image.value = url;
  emit("update:coverUrl", url);
  emit("changed");
}
async function upload(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || busy.value || !props.editable) return;
  const id = props.activityId;
  busy.value = true;
  problem.value = "";
  try {
    const attachment = props.managed
      ? await uploadManagedActivityImage(id, file)
      : await uploadAttachment("activity", id, file);
    await setCover(id, attachment.id);
  } catch (failure) {
    if (id === props.activityId)
      problem.value = attachmentBizErrorMessage(
        failure,
        "无法上传或保存活动封面"
      );
  } finally {
    busy.value = false;
  }
}
async function clear() {
  if (busy.value || !props.editable) return;
  const id = props.activityId;
  busy.value = true;
  problem.value = "";
  try {
    await setCover(id, null);
  } catch (failure) {
    if (id === props.activityId)
      problem.value = activityBizErrorMessage(failure, "无法清空封面");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section v-if="image || editable">
    <img
      v-if="image"
      :src="image"
      alt="活动封面"
      class="mb-2 max-h-40 max-w-full rounded object-contain"
    />
    <div v-if="editable" class="flex flex-wrap gap-2">
      <input
        ref="fileInput"
        type="file"
        accept="image/jpeg,image/png,image/gif,image/webp"
        hidden
        @change="upload"
      />
      <el-button
        v-if="managed || hasPerms('attachment.upload.activity')"
        :loading="busy"
        @click="fileInput?.click()"
      >
        {{ image ? "更换封面" : "上传封面" }}
      </el-button>
      <el-button v-if="image" :disabled="busy" @click="clear"
        >清空封面</el-button
      >
    </div>
    <p v-if="problem" role="alert" class="mt-2 text-sm">{{ problem }}</p>
  </section>
</template>
