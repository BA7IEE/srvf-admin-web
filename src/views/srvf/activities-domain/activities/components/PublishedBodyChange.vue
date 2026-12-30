<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import {
  getManagedChangeState,
  submitPublishedChange
} from "@/api/srvf-activity-publish-review";
import { bizErrorMessage } from "@/api/srvf-error";
import SubmittedLink from "../submitted/link.vue";
import ActivityMarkdownEditor from "./ActivityMarkdownEditor.vue";
import { asMarkdownContent, markdownBody } from "../simple/state";

const props = defineProps<{ activityId: string }>();
const body = ref("");
const baseline = ref("");
const visible = ref(false);
const editing = ref(false);
const busy = ref(false);
const notice = ref("");
const submitted = ref(false);
let current = true;
onBeforeUnmount(() => {
  current = false;
});

async function ownedState() {
  const response = await getManagedChangeState(props.activityId);
  const value = response.data;
  return response.code === 0 &&
    value.activity?.id === props.activityId &&
    value.activity.statusCode === "published" &&
    value.myResponsibility?.responsibilityType === "owner" &&
    value.publishReview.status !== "pending"
    ? value.activity
    : null;
}
onMounted(async () => {
  try {
    const activity = await ownedState();
    if (current && activity) {
      visible.value = true;
      baseline.value = body.value = markdownBody(activity.content);
    }
  } catch {
    // The organizer route can legitimately hide this action from other readers.
  }
});

function readOnly() {
  visible.value = editing.value = false;
  baseline.value = body.value = "";
  notice.value = "活动状态或负责人权限已变化，当前不能修改正文。请刷新核对。";
}

async function submit() {
  if (!visible.value || busy.value || body.value === baseline.value) return;
  busy.value = true;
  notice.value = "";
  try {
    const latest = await ownedState();
    if (!current) return;
    if (!latest) return readOnly();
    if (markdownBody(latest.content) !== baseline.value) {
      notice.value = "活动正文已有变化，请刷新核对后再提交。";
      return;
    }
    const reply = await submitPublishedChange(
      props.activityId,
      { content: asMarkdownContent(body.value) },
      [],
      []
    );
    if (!current) return;
    if (
      reply.code !== 0 ||
      reply.data.activityId !== props.activityId ||
      reply.data.requestType !== "change" ||
      reply.data.status !== "pending"
    )
      throw new Error("未能确认活动的修改结果，请刷新核对。");
    editing.value = false;
    visible.value = false;
    submitted.value = true;
    notice.value = "正文变更已提交审核。";
  } catch (error) {
    if (!current) return;
    const status = (error as { response?: { status?: number } })?.response
      ?.status;
    if (status === 401 || status === 403 || status === 404) return readOnly();
    notice.value = bizErrorMessage(error, "请刷新核对当前审核状态");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="visible || notice" class="mb-2">
    <el-button v-if="visible && !editing" plain @click="editing = true"
      >修改详情正文</el-button
    >
    <el-card v-if="editing" shadow="never">
      <template #header>修改详情正文</template>
      <ActivityMarkdownEditor
        v-model="body"
        :activity-id="activityId"
        :disabled="busy"
      />
      <div class="mt-3 flex flex-wrap gap-2">
        <el-button
          type="primary"
          :loading="busy"
          :disabled="body === baseline"
          @click="submit"
          >提交正文变更审核</el-button
        >
        <el-button :disabled="busy" @click="editing = false"
          >暂时关闭</el-button
        >
      </div>
    </el-card>
    <p v-if="notice" role="status" class="mt-2 text-sm">
      {{ notice }} <SubmittedLink v-if="submitted" />
    </p>
  </div>
</template>
