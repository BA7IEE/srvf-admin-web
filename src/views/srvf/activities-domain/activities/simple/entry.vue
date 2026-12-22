<script setup lang="ts">
import { h, onMounted, onBeforeUnmount, ref, computed } from "vue";
import { useRouter } from "vue-router";
import { addDialog, closeDialog } from "@/components/ReDialog";
import { hasPerms } from "@/utils/auth";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import RefreshIcon from "~icons/ri/refresh-line";
import { getAdminMe } from "@/api/user";
import {
  getMyManagedDrafts,
  type ManagedDraftListItem
} from "@/api/srvf-activity-publish-review";
import {
  getSimpleDraft,
  type AdminSimpleDraftResponseDto
} from "@/api/srvf-simple-activity";
import { bizErrorMessage } from "@/api/srvf-error";
import { openTemplateManager } from "../templates/open";
import CreateForm from "./create.vue";
import {
  recoveryStore,
  simpleDraftPath,
  statusLabel,
  reviewLabel
} from "./state";

const props = defineProps<{ quickCreate?: boolean }>();
const router = useRouter();
const userId = ref("");
const error = ref("");
const loading = ref(false);
const pending = ref(false);
const dialogOpen = ref(false);
const recentOpen = ref(false);
const hasMember = ref(false);
const managedDrafts = ref<ManagedDraftListItem[]>([]);
const managedLoading = ref(false);
const managedError = ref("");
const managedPage = ref(1);
const managedTotal = ref(0);
const managedPageSize = 10;
const rows = ref<
  {
    id: string;
    draft?: AdminSimpleDraftResponseDto;
    error?: string;
    loading?: boolean;
  }[]
>([]);
const canCreate = computed(() => hasPerms("activity.create.record"));
const store = () =>
  recoveryStore(localStorage, sessionStorage, location.origin, userId.value);
let generation = 0;
async function loadRow(id: string) {
  const round = generation;
  const row = rows.value.find(r => r.id === id);
  if (!row || row.loading) return;
  row.loading = true;
  row.error = "";
  try {
    const { data } = await getSimpleDraft(id);
    if (round === generation) row.draft = data;
  } catch (e) {
    if (round === generation)
      row.error = bizErrorMessage(e, "暂时无法打开，请重试或联系管理员");
  } finally {
    row.loading = false;
  }
}
async function loadPreviews() {
  const round = generation;
  for (const row of rows.value.slice(0, 5)) {
    if (round !== generation || !recentOpen.value) break;
    if (!row.draft) await loadRow(row.id);
  }
}

async function loadManagedDrafts(page: number) {
  if (!hasMember.value || managedLoading.value) return;
  const round = generation;
  managedLoading.value = true;
  managedError.value = "";
  try {
    const { code, data } = await getMyManagedDrafts(page, managedPageSize);
    if (round !== generation) return;
    if (code !== 0) throw new Error("无法读取本人草稿");
    managedDrafts.value = data.items.filter(
      row => row.relationship === "initiator"
    );
    managedPage.value = page;
    managedTotal.value = data.total;
  } catch (e) {
    if (round === generation)
      managedError.value = bizErrorMessage(e, "无法读取本人草稿");
  } finally {
    if (round === generation) managedLoading.value = false;
  }
}

function toggleRecent() {
  recentOpen.value = !recentOpen.value;
  if (recentOpen.value) {
    void loadPreviews();
    void loadManagedDrafts(1);
  }
}

async function load() {
  const round = ++generation;
  userId.value = "";
  rows.value = [];
  hasMember.value = false;
  managedDrafts.value = [];
  managedLoading.value = false;
  managedTotal.value = 0;
  error.value = "";
  loading.value = true;
  try {
    const { data } = await getAdminMe();
    if (round !== generation) return;
    userId.value = data.userId;
    hasMember.value = !!data.memberId;
    pending.value = !!store().pending();
    rows.value = store()
      .recent()
      .map(id => ({ id }));
  } catch (e) {
    if (round !== generation) return;
    error.value =
      e instanceof DOMException
        ? "浏览器存储不可用，请检查设置后重试"
        : bizErrorMessage(e, "无法读取本人草稿入口");
  } finally {
    if (round === generation) loading.value = false;
  }
  if (round === generation && recentOpen.value)
    await Promise.all([loadPreviews(), loadManagedDrafts(1)]);
}

function openCreate() {
  if (dialogOpen.value || !userId.value || error.value || !canCreate.value)
    return;
  dialogOpen.value = true;
  const form = ref<InstanceType<typeof CreateForm>>();
  addDialog({
    title: "筹备单场次活动",
    width: "min(1040px, calc(100vw - 32px))",
    top: "5vh",
    class: "srvf-form-dialog",
    fullscreenIcon: true,
    hideFooter: true,
    closeOnClickModal: false,
    closeOnPressEscape: false,
    beforeClose: done => {
      if (!form.value?.busy) done();
    },
    closeCallBack: () => {
      dialogOpen.value = false;
      load();
    },
    contentRenderer: ({ options, index }) =>
      h(CreateForm, {
        ref: form,
        userId: userId.value,
        onCancel: () => {
          if (!form.value?.busy) closeDialog(options, index);
        },
        onCreated: id => {
          closeDialog(options, index);
          router.push(simpleDraftPath(id));
        }
      })
  });
}
function forget(id: string) {
  try {
    store().forget(id);
    rows.value = rows.value.filter(r => r.id !== id);
  } catch {
    error.value = "无法移除本机引用，请检查浏览器存储设置";
  }
}
function accountChanged(e: StorageEvent) {
  if (e.key === "user-info" || e.key === null) {
    generation++;
    userId.value = "";
    rows.value = [];
    hasMember.value = false;
    managedDrafts.value = [];
    managedLoading.value = false;
    managedTotal.value = 0;
    loading.value = false;
    error.value = "登录信息已改变，请刷新本人草稿入口";
  }
}
function preventClose(e: BeforeUnloadEvent) {
  if (pending.value) {
    e.preventDefault();
    e.returnValue = "";
  }
}
onMounted(async () => {
  window.addEventListener("storage", accountChanged);
  window.addEventListener("beforeunload", preventClose);
  await load();
  if (props.quickCreate) openCreate();
});
onBeforeUnmount(() => {
  generation++;
  window.removeEventListener("storage", accountChanged);
  window.removeEventListener("beforeunload", preventClose);
});
defineExpose({ openCreate });
</script>

<template>
  <div class="mb-3" data-testid="simple-entry">
    <div class="flex flex-wrap items-center gap-2">
      <el-button
        v-if="canCreate"
        type="primary"
        :disabled="loading || !userId || !!error"
        @click="openCreate"
      >
        {{ pending ? "继续上次创建" : "筹备单场次活动" }}
      </el-button>
      <el-button
        v-if="hasPerms('activity-template.read.catalog')"
        :disabled="loading || !userId"
        @click="openTemplateManager(userId)"
        >管理常用模板</el-button
      >
      <el-button
        aria-controls="activity-recent-drafts"
        :aria-expanded="recentOpen"
        @click="toggleRecent"
      >
        我的草稿
      </el-button>
    </div>
    <div v-if="error" class="mt-2 flex flex-wrap items-center gap-2">
      <p class="text-sm text-(--el-color-danger)" role="alert">
        {{ error }}
      </p>
      <el-button link type="primary" @click="load">刷新草稿入口</el-button>
    </div>
    <el-alert
      v-if="pending"
      class="mt-2"
      type="warning"
      :closable="false"
      title="本标签页有一份创建结果待确认。请继续确认后再关闭页面，暂时不要清除浏览器数据。"
    />
    <div
      v-show="recentOpen"
      id="activity-recent-drafts"
      class="mt-2 rounded border border-(--el-border-color-lighter) p-3"
    >
      <section v-if="hasMember" class="mb-3 space-y-2">
        <h3 class="font-medium">我发起的草稿</h3>
        <div v-if="managedError" role="alert">
          {{ managedError }}
          <el-button link type="primary" @click="loadManagedDrafts(managedPage)"
            >重试</el-button
          >
        </div>
        <p v-else-if="managedLoading" role="status">正在读取本人草稿…</p>
        <p v-else-if="!managedDrafts.length">当前页没有本人发起的草稿。</p>
        <ul v-if="managedDrafts.length" class="space-y-1">
          <li v-for="row in managedDrafts" :key="row.activityId">
            <RouterLink
              :to="simpleDraftPath(row.activityId)"
              class="text-primary"
            >
              {{ row.title }}
            </RouterLink>
          </li>
        </ul>
        <el-pagination
          v-if="managedTotal > managedPageSize"
          layout="prev, pager, next"
          :current-page="managedPage"
          :page-size="managedPageSize"
          :total="managedTotal"
          :disabled="managedLoading"
          @current-change="loadManagedDrafts"
        />
      </section>
      <div class="flex-bc flex-wrap gap-2">
        <p class="text-sm text-(--el-text-color-secondary)">
          此浏览器的草稿记录
        </p>
        <el-button
          v-if="!error"
          link
          type="primary"
          :loading="loading"
          :icon="useRenderIcon(RefreshIcon)"
          @click="load"
          >刷新最近草稿</el-button
        >
      </div>
      <template v-if="!error">
        <p v-if="loading" class="mt-2 text-sm" role="status">
          正在读取草稿记录…
        </p>
        <p v-else-if="!rows.length" class="mt-2 text-sm" role="status">
          此浏览器还没有打开过的草稿。
        </p>
      </template>
      <ul v-if="rows.length" class="mt-2 space-y-3">
        <li
          v-for="row in rows"
          :key="row.id"
          class="flex flex-wrap items-center gap-2"
        >
          <template v-if="row.draft">
            <el-button
              link
              type="primary"
              @click="router.push(simpleDraftPath(row.id))"
            >
              {{ row.draft.title }}
            </el-button>
            <el-tag>{{ statusLabel(row.draft.statusCode) }}</el-tag>
            <span>{{ reviewLabel(row.draft.review) }}</span>
          </template>
          <span v-else>{{ row.error || "此浏览器保存的草稿链接" }}</span>
          <el-button
            v-if="!row.draft"
            link
            :loading="row.loading"
            @click="loadRow(row.id)"
            >读取草稿</el-button
          >
          <el-popconfirm
            title="仅移除此浏览器中的引用，不会删除活动。确定移除？"
            @confirm="forget(row.id)"
          >
            <template #reference>
              <el-button link type="info">移除本机引用</el-button>
            </template>
          </el-popconfirm>
        </li>
      </ul>
    </div>
  </div>
</template>
