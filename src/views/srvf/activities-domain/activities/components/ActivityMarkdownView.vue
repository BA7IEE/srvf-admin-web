<script setup lang="ts">
import "vditor/dist/index.css";
import Vditor from "vditor";
import { version } from "vditor/package.json";
import { ref, watch } from "vue";
import { getAttachmentById } from "@/api/srvf-attachment";
import { markdownBody } from "../simple/state";

const props = defineProps<{ activityId: string; content: unknown }>();
const mount = ref<HTMLDivElement>();
const error = ref(false);
const base = new URL(import.meta.env.BASE_URL, window.location.href);
const cdn = new URL(`static/vditor-${version}`, base).href;
async function resolveImages(body: string, activityId: string) {
  const image = /(!\[[^\]\n]*\]\()attachment:([A-Za-z0-9_-]{1,80})\)/g;
  const ids = [
    ...new Set([...body.matchAll(image)].map(match => match[2]))
  ].slice(0, 20);
  const links = new Map(
    await Promise.all(
      ids.map(async id => {
        try {
          const { data, code } = await getAttachmentById(id);
          const address =
            code === 0 &&
            data.ownerType === "activity" &&
            data.ownerId === activityId &&
            data.mime.startsWith("image/")
              ? data.accessUrl
              : null;
          return [
            id,
            address && /^https?:\/\//i.test(address) ? address : null
          ] as const;
        } catch {
          return [id, null] as const;
        }
      })
    )
  );
  return body.replace(image, (_full, prefix, id) => {
    const url = links.get(id);
    return url ? `${prefix}<${url}>)` : "（图片暂不可查看）";
  });
}

watch(
  () => [mount.value, props.content, props.activityId] as const,
  async ([element, content, activityId], _previous, cleanup) => {
    if (!element) return;
    const preview = document.createElement("div");
    element.replaceChildren(preview);
    error.value = false;
    const body = markdownBody(content);
    if (!body) return;
    let current = true;
    cleanup(() => {
      current = false;
    });
    try {
      const resolved = await resolveImages(body, activityId);
      if (!current) return;
      await Vditor.preview(preview, resolved, {
        mode: "light",
        cdn,
        lang: "zh_CN",
        markdown: { sanitize: true }
      });
    } catch {
      if (current) error.value = true;
    }
  },
  { flush: "post", immediate: true }
);
</script>

<template>
  <div>
    <div ref="mount" class="activity-markdown" />
    <p v-if="error" role="status">详情预览暂时不可用。</p>
  </div>
</template>

<style scoped>
.activity-markdown :deep(.vditor-reset) {
  font-size: var(--srvf-text-body);
  line-height: 1.5;
  color: var(--el-text-color-regular);
  background: transparent;
}

.activity-markdown :deep(.vditor-reset h1) {
  font-size: var(--srvf-text-page);
}

.activity-markdown :deep(.vditor-reset h2) {
  font-size: var(--srvf-text-section);
}

.activity-markdown :deep(.vditor-reset :is(h3, h4, h5, h6)) {
  font-size: var(--srvf-text-body);
}

.activity-markdown :deep(.vditor-reset a) {
  color: var(--srvf-link-color);
}
</style>
