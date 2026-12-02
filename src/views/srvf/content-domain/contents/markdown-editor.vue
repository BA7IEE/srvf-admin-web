<script setup lang="ts">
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

const missingDraftHint = "请先填写标题和内容类型，系统会自动保存草稿并插入图片";

function flushBody() {
  if (!ready.value || useSource.value || !editor.value) return;
  const body = editor.value.getValue();
  if (body === lastSyncedBody) return;
  lastSyncedBody = body;
  emit("update:modelValue", body);
}

function syncBody(event: Event) {
  if (!(event as InputEvent).isComposing) flushBody();
}

defineExpose({ flushBody });

onMounted(() => {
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
    value: initialValue,
    minHeight: 360,
    mode: "ir",
    cache: { enable: false },
    theme: isDark.value ? "dark" : "classic",
    after() {
      clearTimeout(startupTimer);
      if (useSource.value) return;
      if (initialValue !== props.modelValue) {
        editor.value?.setValue(props.modelValue);
      }
      if (editor.value) {
        // Reading an untouched rich editor must not normalize stored Markdown.
        lastSyncedBody = editor.value.getValue();
        ready.value = true;
      }
    },
    input: flushBody,
    upload: {
      accept: "image/*",
      multiple: false,
      // 自定义上传:走内容附件 signed-URL 链路,成功后手动插入 markdown 图片
      handler: async (files: File[]) => {
        let contentId = props.uploadContentId;
        if (!contentId && props.ensureUploadContentId) {
          try {
            contentId = await props.ensureUploadContentId();
          } catch (error: any) {
            const msg = error?.message ?? missingDraftHint;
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
            editor.value?.insertValue(
              `\n![${att.originalName}](${att.accessUrl ?? ""})\n`
            );
          }
          if (editor.value) {
            flushBody();
          }
          return null;
        } catch (error: any) {
          message(error?.message ?? "图片上传失败", { type: "error" });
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
      v !== editor.value.getValue()
    ) {
      editor.value.setValue(v ?? "");
      lastSyncedBody = editor.value.getValue();
    }
  }
);

onUnmounted(() => {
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
    />
    <template v-if="useSource">
      <p>编辑器未就绪。可直接编辑 Markdown 正文，原格式会保留。</p>
      <el-input
        :model-value="modelValue"
        aria-label="正文（Markdown）"
        type="textarea"
        :rows="12"
        @update:model-value="emit('update:modelValue', $event)"
      />
    </template>
    <p v-else-if="!ready" role="status">正在加载正文编辑器…</p>
  </div>
</template>
