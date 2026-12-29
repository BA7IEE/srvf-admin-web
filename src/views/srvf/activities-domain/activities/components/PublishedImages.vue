<script setup lang="ts">
import { computed, ref, shallowRef, onBeforeUnmount } from "vue";
import { hasPerms } from "@/utils/auth";
import { uploadAttachment } from "@/api/srvf-attachment";
import {
  getActivity,
  setActivityCover,
  setActivityGallery,
  type ActivityDetail
} from "@/api/srvf-activity";
import {
  complete,
  label,
  stage,
  saveImage,
  type PendingImage
} from "./image-change";
const props = defineProps<{ detail: ActivityDetail }>();
const emit = defineEmits<{ changed: [] }>();
const edit = computed(
  () =>
    hasPerms("activity.update.record") &&
    props.detail.editableGalleryAttachmentIds !== undefined
);
const ok = computed(() => edit.value && complete(props.detail));
const upload = computed(
  () => ok.value && hasPerms("attachment.upload.activity")
);
const picker = ref<HTMLInputElement>(),
  pending = shallowRef<PendingImage>(),
  busy = ref(false),
  problem = ref("");
let index = -1;
function discard() {
  if (pending.value?.preview) URL.revokeObjectURL(pending.value.preview);
  pending.value = undefined;
  problem.value = "";
}
onBeforeUnmount(discard);
function choose(i: number) {
  index = i;
  picker.value?.click();
}
function selected() {
  const file = picker.value?.files?.[0];
  if (picker.value) picker.value.value = "";
  if (file && upload.value && !pending.value)
    pending.value = stage(props.detail, index, file);
}
async function save() {
  const p = pending.value,
    id = props.detail.id;
  if (!p || !ok.value || busy.value) return;
  busy.value = true;
  problem.value = "";
  try {
    await saveImage(
      id,
      p,
      async () => {
        const r = await getActivity(id);
        if (r.code !== 0) throw Error();
        return r.data;
      },
      async f => (await uploadAttachment("activity", id, f)).id,
      async (cover, ids, version) => {
        if (!ok.value || props.detail.id !== id || !pending.value)
          throw Error();
        const result = await (cover
          ? setActivityCover(id, ids[0] ?? null, version)
          : setActivityGallery(id, ids, version));
        if (result.code !== 0) throw Error();
      }
    );
    discard();
    emit("changed");
  } catch (e) {
    problem.value =
      e instanceof Error && e.message.startsWith("活动已变化")
        ? e.message
        : "未确认保存。修改已保留，重试时先核对活动图片。";
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section
    v-if="edit || detail.coverImageUrl || detail.galleryImageUrls?.length"
  >
    <h2 class="srvf-section-title">封面与相册</h2>
    <p v-if="edit && !ok" role="alert">图片信息不完整，请刷新核对后再修改。</p>
    <input
      ref="picker"
      type="file"
      hidden
      accept="image/jpeg,image/png,image/gif,image/webp"
      @change="selected"
    />
    <div v-if="pending && edit" class="mb-3">
      <p>{{ label(pending) }}</p>
      <img
        v-if="pending.preview"
        :src="pending.preview"
        class="max-h-48 max-w-full object-contain my-2"
        alt="待保存图片"
      />
      <p v-if="problem" role="alert">{{ problem }}</p>
      <el-button :disabled="busy" @click="discard">放弃修改</el-button>
      <el-button type="primary" :loading="busy" :disabled="!ok" @click="save">{{
        problem ? "核对并重试" : "保存图片"
      }}</el-button>
    </div>
    <div class="flex items-center gap-2 mb-3">
      <img
        v-if="detail.coverImageUrl"
        :src="detail.coverImageUrl"
        alt="封面"
        class="h-20 w-32 object-cover rounded"
      />
      <el-button v-if="upload && !pending" @click="choose(-1)">{{
        detail.coverImageUrl ? "更换封面" : "添加封面"
      }}</el-button>
      <el-button
        v-if="ok && detail.coverImageUrl && !pending"
        @click="pending = stage(detail, -1)"
        >移除封面</el-button
      >
    </div>
    <div class="flex gap-3 items-center mb-2">
      相册 · {{ detail.galleryImageUrls?.length ?? 0 }} / 20
      <el-button
        v-if="
          upload &&
          !pending &&
          detail.galleryImageUrls &&
          detail.galleryImageUrls.length < 20
        "
        @click="choose(detail.galleryImageUrls.length)"
        >添加相册图片</el-button
      >
    </div>
    <div class="flex flex-wrap gap-4">
      <div v-for="(url, i) in detail.galleryImageUrls" :key="i">
        <img
          :src="url"
          class="h-24 w-40 object-cover rounded"
          :alt="'相册第 ' + (i + 1) + ' 张'"
        />
        <el-button
          v-if="upload && !pending"
          link
          type="primary"
          :aria-label="'更换相册第 ' + (i + 1) + ' 张'"
          @click="choose(i)"
          >更换</el-button
        >
        <el-button
          v-if="ok && !pending"
          link
          :aria-label="'移除相册第 ' + (i + 1) + ' 张'"
          @click="pending = stage(detail, i)"
          >移除</el-button
        >
      </div>
    </div>
  </section>
</template>
