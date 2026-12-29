<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { getAdminMe } from "@/api/user";
import {
  getManagedActivityReviewContext,
  type AdminSimpleDraftResponseDto
} from "@/api/srvf-simple-activity";
import {
  matchesManagedHistory,
  needsHistoryCheck,
  readReturnedReviewNote
} from "./review-state";

const props = defineProps<{
  draft: AdminSimpleDraftResponseDto;
  userId: string;
  memberId: string;
  accountInvalid: boolean;
  canEdit: boolean;
  editing: boolean;
}>();
const emit = defineEmits<{
  checked: [verified: boolean];
  edit: [];
  identityInvalid: [];
  ownerChanged: [];
}>();
const loading = ref(false);
const error = ref("");
const note = ref<string | null>(null);
const loaded = ref(false);
let generation = 0;
let alive = true;
const context = computed(() =>
  JSON.stringify([
    props.userId,
    props.memberId,
    props.accountInvalid,
    props.draft.activityId,
    props.draft.organizationId,
    props.draft.statusCode,
    props.draft.draftHash,
    props.draft.review
  ])
);

async function readNote() {
  const round = ++generation;
  const expected = context.value;
  const draft = props.draft;
  const userId = props.userId;
  emit("checked", false);
  note.value = null;
  loaded.value = false;
  error.value = "";
  loading.value = true;
  const current = () =>
    alive &&
    round === generation &&
    props.draft === draft &&
    expected === context.value &&
    !props.accountInvalid;
  async function verifyIdentity() {
    const result = await getAdminMe();
    if (!current()) return false;
    if (
      result.code !== 0 ||
      result.data?.userId !== userId ||
      !props.memberId ||
      result.data.memberId !== props.memberId
    ) {
      emit("identityInvalid");
      return false;
    }
    return true;
  }
  try {
    if (!needsHistoryCheck(draft.review) || !(await verifyIdentity())) return;
    const result = await getManagedActivityReviewContext(draft.activityId);
    if (!current() || !(await verifyIdentity())) return;
    if (result.code !== 0) throw new Error();
    if (
      result.data.activity?.id === draft.activityId &&
      result.data.initiator?.id !== props.memberId
    ) {
      emit("ownerChanged");
      return;
    }
    // 当前管理记录没有这笔申请时，不显示前任状态，也不提示按他人的意见修改。
    if (
      result.data.publishReview?.latestRequestId === null &&
      result.data.publishReview.status === null
    )
      return;
    if (!matchesManagedHistory(draft, result.data, props.memberId))
      throw new Error();
    if (draft.review?.status === "returned") {
      note.value = readReturnedReviewNote(draft, result.data);
      loaded.value = true;
    }
    emit("checked", true);
  } catch {
    if (current()) error.value = "暂时无法核对审核记录。请重试或联系审核人员。";
  } finally {
    if (alive && round === generation) loading.value = false;
  }
}

watch([context, () => props.draft], readNote, {
  immediate: true,
  flush: "sync"
});
onBeforeUnmount(() => {
  alive = false;
  generation++;
});
</script>

<template>
  <el-card
    v-if="!accountInvalid && (loaded || error || loading)"
    class="mb-3"
    shadow="never"
    data-testid="returned-review"
  >
    <h2 v-if="loaded" class="srvf-section-title mb-3!">最近一次审核已退回</h2>
    <p v-if="loading" role="status">正在核对审核记录…</p>
    <el-alert
      v-if="error"
      class="my-3"
      type="warning"
      :closable="false"
      :title="error"
      role="alert"
    />
    <template v-if="loaded">
      <p class="mb-2 font-medium">审核人员的修改意见</p>
      <p v-if="note" class="whitespace-pre-wrap wrap-break-word">{{ note }}</p>
      <p v-else>未提供可显示的退回原因，请联系审核人员核实修改要求。</p>
    </template>
    <p v-if="loaded" class="my-3 text-sm">
      <template v-if="draft.statusCode === 'draft'">
        按意见修改并保存草稿，再核对发布方式。
      </template>
      <template v-else>
        这是最近一次申请的处理意见，活动当前状态以页面标题为准。本页不能修改已离开草稿阶段的活动。
      </template>
    </p>
    <div class="flex flex-wrap gap-2">
      <el-button
        v-if="loaded && canEdit && !editing"
        type="primary"
        @click="emit('edit')"
        >按意见修改草稿</el-button
      >
      <el-button :loading="loading" @click="readNote"
        >重新核对审核记录</el-button
      >
    </div>
  </el-card>
</template>
