<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import {
  getManagedChangeState,
  submitPublishedChange
} from "@/api/srvf-activity-publish-review";
import { bizErrorMessage } from "@/api/srvf-error";
import ActivityMarkdownEditor from "./ActivityMarkdownEditor.vue";
import { asMarkdownContent, markdownBody } from "../simple/state";

const props = defineProps<{ activityId: string }>();
const body = ref("");
const baseline = ref("");
const visible = ref(false);
const editing = ref(false);
const busy = ref(false);
const notice = ref("");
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

async function submit() {
  if (!visible.value || busy.value || body.value === baseline.value) return;
  busy.value = true;
  notice.value = "";
  try {
    const latest = await ownedState();
    if (!current) return;
    if (!latest || markdownBody(latest.content) !== baseline.value)
      throw new Error("活动正文或审核状态有变化，请刷新核对后再提交。");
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
      throw new Error("未取得本活动的变更回执，请刷新核对。");
    editing.value = false;
    visible.value = false;
    notice.value = "正文变更已提交审核。";
  } catch (error) {
    if (current)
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
    <p v-if="notice" role="status" class="mt-2 text-sm">{{ notice }}</p>
  </div>
</template>
