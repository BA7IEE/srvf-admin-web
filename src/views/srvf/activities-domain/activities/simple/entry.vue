<script setup lang="ts">
import { h, onMounted, onBeforeUnmount, ref, computed } from "vue";
import { useRouter } from "vue-router";
import { addDialog, closeDialog } from "@/components/ReDialog";
import { hasPerms } from "@/utils/auth";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import RefreshIcon from "~icons/ri/refresh-line";
import { getAdminMe } from "@/api/user";
import {
  getSimpleDraft,
  type AdminSimpleDraftResponseDto
} from "@/api/srvf-simple-activity";
import { bizErrorMessage } from "@/api/srvf-error";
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

function toggleRecent() {
  recentOpen.value = !recentOpen.value;
  if (recentOpen.value) void loadPreviews();
}

async function load() {
  const round = ++generation;
  userId.value = "";
  rows.value = [];
  error.value = "";
  loading.value = true;
  try {
    const { data } = await getAdminMe();
    if (round !== generation) return;
    userId.value = data.userId;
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
  if (round === generation && recentOpen.value) await loadPreviews();
}

function openCreate() {
  if (dialogOpen.value || !userId.value || error.value || !canCreate.value)
    return;
  dialogOpen.value = true;
  const form = ref<InstanceType<typeof CreateForm>>();
  addDialog({
    title: "筹备单场次活动",
    width: "min(720px, 96vw)",
    top: "5vh",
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
        aria-controls="activity-recent-drafts"
        :aria-expanded="recentOpen"
        @click="toggleRecent"
      >
        最近打开的草稿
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
      <div class="flex-bc flex-wrap gap-2">
        <p class="text-sm text-(--el-text-color-secondary)">
          仅显示此浏览器打开过的草稿。换设备时，可通过原详情链接继续。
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
