<script setup lang="ts">
import { friendlyText } from "@/api/srvf-error";
import "vditor/dist/index.css";
import Vditor from "vditor";
import { version } from "vditor/package.json";
import { useDark } from "@pureadmin/utils";
import { onMounted, onUnmounted, shallowRef, ref, watch } from "vue";
import { message } from "@/utils/message";
import { uploadContentAttachment } from "@/api/srvf-content";

/**
 * 内容正文 Markdown 编辑器（Vditor 封装,镜像完整版 src/views/markdown/components/Vditor.vue）。
 * 正文插图走 uploadContentAttachment(signed-URL 三步)。
 * 新建内容尚无草稿 id 时，先走 ensureUploadContentId 自动创建/保存草稿，再继续上传。
 */
const props = withDefaults(
  defineProps<{
    modelValue?: string;
    uploadContentId?: string;
    ensureUploadContentId?: () => Promise<string>;
    uploadImage?: (file: File) => Promise<string>;
    resolveImages?: (body: string) => Promise<Record<string, string>>;
    disabled?: boolean;
    label?: string;
  }>(),
  { modelValue: "", uploadContentId: "" }
);
const emit = defineEmits<{ (e: "update:modelValue", v: string): void }>();

const { isDark } = useDark();
// shallowRef:Vditor 实例不该被深度代理(否则其内部 this/DOM 操作可能异常)
const editor = shallowRef<Vditor | null>(null);
const elRef = ref<HTMLElement | null>(null);
const ready = ref(false);
const useSource = ref(false);
let startupTimer: ReturnType<typeof setTimeout>;
let lastSyncedBody: string;
let disposed = false;
const previews = new Map<string, string>();
const localUrls = new Set<string>();

function editorBody(body: string) {
  return body.replace(
    /attachment:([a-z0-9]+)/gi,
    (token: string, id: string) => previews.get(id) ?? token
  );
}

function storedBody(body: string) {
  for (const [id, url] of previews)
    body = body.split(url).join(`attachment:${id}`);
  return body;
}

function insertImage(file: File, attachmentId: string) {
  if (disposed) return;
  const url = URL.createObjectURL(file);
  localUrls.add(url);
  previews.set(attachmentId, url);
  const alt = file.name.replace(/[\\\[\]\r\n]/g, " ");
  editor.value?.insertMD(`\n![${alt}](${url})\n`);
}

function syncDisabled() {
  if (!ready.value) return;
  if (props.disabled) editor.value?.disabled();
  else editor.value?.enable();
}

const missingDraftHint = "请先填写标题和内容类型，系统会自动保存草稿并插入图片";

function flushBody() {
  if (!ready.value || useSource.value || !editor.value) return;
  const body = editor.value.getValue();
  if (body === lastSyncedBody) return;
  lastSyncedBody = body;
  emit("update:modelValue", storedBody(body));
}

function syncBody(event: Event) {
  if (!(event as InputEvent).isComposing) flushBody();
}

defineExpose({ flushBody });

onMounted(async () => {
  if (props.resolveImages) {
    const resolved = await props
      .resolveImages(props.modelValue)
      .catch(() => ({}));
    for (const [id, url] of Object.entries(resolved)) previews.set(id, url);
  }
  if (disposed) return;
  startupTimer = setTimeout(() => {
    useSource.value = true;
  }, 5000);
  const base = new URL(import.meta.env.BASE_URL, window.location.href);
  const cdn = new URL(`static/vditor-${version}`, base).href;
  const initialValue = props.modelValue;
  const options: ConstructorParameters<typeof Vditor>[1] = {
    cdn,
    lang: "zh_CN",
    icon: "ant",
    value: editorBody(initialValue),
    minHeight: 360,
    mode: "ir",
    cache: { enable: false },
    theme: isDark.value ? "dark" : "classic",
    after() {
      clearTimeout(startupTimer);
      if (useSource.value) return;
      if (initialValue !== props.modelValue) {
        editor.value?.setValue(editorBody(props.modelValue));
      }
      if (editor.value) {
        // Reading an untouched rich editor must not normalize stored Markdown.
        lastSyncedBody = editor.value.getValue();
        ready.value = true;
        syncDisabled();
        if (props.label)
          elRef.value
            ?.querySelector(".vditor-ir [contenteditable]")
            ?.setAttribute("aria-label", props.label);
      }
    },
    input: flushBody,
    blur: flushBody,
    upload: {
      accept: "image/*",
      multiple: false,
      // 自定义上传:走内容附件 signed-URL 链路,成功后手动插入 markdown 图片
      handler: async (files: File[]) => {
        if (props.disabled) return "编辑器当前不可修改";
        if (props.uploadImage) {
          try {
            for (const file of files) {
              const id = await props.uploadImage(file);
              insertImage(file, id);
            }
            flushBody();
            return null;
          } catch (error) {
            const msg = friendlyText(
              error instanceof Error ? error.message : undefined,
              "图片上传失败"
            );
            message(msg, { type: "warning" });
            return msg;
          }
        }
        let contentId = props.uploadContentId;
        if (!contentId && props.ensureUploadContentId) {
          try {
            contentId = await props.ensureUploadContentId();
          } catch (error: any) {
            const msg = friendlyText(error?.message, missingDraftHint);
            message(msg, { type: "warning" });
            return msg;
          }
        }
        if (!contentId) {
          const msg = props.ensureUploadContentId
            ? missingDraftHint
            : "请先保存草稿，再插入图片";
          message(msg, { type: "warning" });
          return msg;
        }
        try {
          for (const f of files) {
            const att = await uploadContentAttachment(contentId, f);
            if (
              att.ownerType !== "content-image" ||
              att.ownerId !== contentId
            ) {
              throw new Error("上传的图片不属于当前内容");
            }
            insertImage(f, att.id);
          }
          if (editor.value) {
            flushBody();
          }
          return null;
        } catch (error: any) {
          message(friendlyText(error?.message, "图片上传失败"), {
            type: "error"
          });
          return "图片上传失败";
        }
      }
    }
  };
  try {
    editor.value = new Vditor(elRef.value as HTMLElement, options);
  } catch {
    clearTimeout(startupTimer);
    useSource.value = true;
  }
});

watch(
  () => props.modelValue,
  v => {
    if (
      ready.value &&
      !useSource.value &&
      editor.value &&
      v !== storedBody(editor.value.getValue())
    ) {
      editor.value.setValue(editorBody(v ?? ""));
      lastSyncedBody = editor.value.getValue();
    }
  }
);

watch(() => props.disabled, syncDisabled);

onUnmounted(() => {
  disposed = true;
  for (const url of localUrls) URL.revokeObjectURL(url);
  clearTimeout(startupTimer);
  try {
    editor.value?.destroy?.();
  } catch {
    /* 忽略销毁异常 */
  }
});
</script>

<template>
  <div class="w-full">
    <div
      v-show="ready && !useSource"
      ref="elRef"
      class="md-editor"
      @input="syncBody"
      @compositionend="syncBody"
      @focusout="flushBody"
    />
    <template v-if="useSource">
      <p>编辑器暂时无法使用。可以直接修改正文，原格式会保留。</p>
      <el-input
        :model-value="modelValue"
        :aria-label="label || '正文'"
        :disabled="disabled"
        :maxlength="label ? 50000 : undefined"
        type="textarea"
        :rows="12"
        @update:model-value="emit('update:modelValue', $event)"
      />
    </template>
    <p v-else-if="!ready" role="status">正在加载正文编辑器…</p>
  </div>
</template>
