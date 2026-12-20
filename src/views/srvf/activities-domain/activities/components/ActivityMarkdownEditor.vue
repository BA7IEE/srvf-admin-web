<script setup lang="ts">
import { hasPerms } from "@/utils/auth";
import {
  attachmentBizErrorMessage,
  getAttachmentById,
  uploadAttachment,
  uploadManagedActivityImage
} from "@/api/srvf-attachment";
import MarkdownEditor from "@/views/srvf/content-domain/contents/markdown-editor.vue";

const text = defineModel<string>({ default: "" });
const props = defineProps<{
  activityId?: string;
  disabled?: boolean;
  managed?: boolean;
}>();

async function uploadImage(file: File) {
  const id = props.activityId;
  if (!id) throw new Error("创建草稿后可插入图片");
  if (!props.managed && !hasPerms("attachment.upload.activity"))
    throw new Error("当前账号没有活动图片上传权限");
  if (
    !["image/jpeg", "image/png", "image/gif", "image/webp"].includes(file.type)
  )
    throw new Error("请选择 JPEG、PNG、GIF 或 WebP 图片");
  try {
    const attachment = props.managed
      ? await uploadManagedActivityImage(id, file)
      : await uploadAttachment("activity", id, file);
    if (props.activityId !== id) throw new Error("活动已切换，请重新选择图片");
    return attachment.id;
  } catch (failure) {
    throw new Error(attachmentBizErrorMessage(failure, "无法上传正文图片"));
  }
}

async function resolveImages(body: string) {
  const ids = [
    ...new Set(
      [...body.matchAll(/attachment:([a-z0-9]+)/gi)].map(match => match[1])
    )
  ];
  const urls: Record<string, string> = {};
  await Promise.allSettled(
    ids.map(async id => {
      const { data } = await getAttachmentById(id);
      if (
        data.ownerType === "activity" &&
        data.ownerId === props.activityId &&
        data.accessUrl
      )
        urls[id] = data.accessUrl;
    })
  );
  return urls;
}
</script>

<template>
  <div class="w-full">
    <MarkdownEditor
      :key="activityId"
      v-model="text"
      label="详情正文（Markdown）"
      :disabled="disabled"
      :upload-image="uploadImage"
      :resolve-images="activityId ? resolveImages : undefined"
    />
    <p
      v-if="!activityId"
      class="mt-1 text-xs/normal text-(--el-text-color-secondary)"
    >
      创建草稿后可插入图片。
    </p>
  </div>
</template>
