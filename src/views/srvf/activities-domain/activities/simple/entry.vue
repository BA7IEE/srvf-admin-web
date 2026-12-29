<script setup lang="ts">
import { h, onMounted, onBeforeUnmount, ref, computed, watch } from "vue";
import { useDocumentVisibility } from "@vueuse/core";
import { forEachVisible } from "@/srvf-kit/utils/page-reads";
import { onBeforeRouteLeave, useRouter } from "vue-router";
import { addDialog, closeDialog } from "@/components/ReDialog";
import { hasPerms } from "@/utils/auth";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import ArrowDown from "~icons/ep/arrow-down";
import AddFill from "~icons/ri/add-circle-line";
import RefreshIcon from "~icons/ri/refresh-line";
import { getAdminMe } from "@/api/user";
import {
  getMyManagedDrafts,
  getManagedChangeState,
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
  reviewStatusLabel,
  reviewLabel
} from "./state";

const props = defineProps<{ quickCreate?: boolean }>();
const router = useRouter();
const userId = ref("");
const error = ref("");
const loading = ref(false);
const pending = ref(false);
const dialogOpen = ref(false);
const emit = defineEmits<{ reviewChanged: [] }>();
const recentOpen = ref(true);
const visibility = useDocumentVisibility();
const memberId = ref<string>();
const hasMember = computed(() => !!memberId.value);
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
    managedStatus?: string;
    inReview?: boolean;
    local?: boolean;
    managedTitle?: string;
    error?: string;
    loading?: boolean;
  }[]
>([]);
const opened = computed(() => new Map(rows.value.map(row => [row.id, row])));
function openedStatus(id: string) {
  const item = opened.value.get(id);
  if (item?.managedStatus) return item.managedStatus;
  if (!item?.draft) return "";
  return reviewLabel(item.draft.review);
}
const recent = computed(() => {
  const listed = new Set(managedDrafts.value.map(row => row.activityId));
  return rows.value.filter(row => row.local && !listed.has(row.id));
});
// 空草稿只占工具栏一行。保持展开状态，继续沿用原有的加载和轮询条件。
const draftsEmpty = computed(
  () =>
    !loading.value &&
    !error.value &&
    !recent.value.length &&
    (!hasMember.value ||
      (!managedLoading.value &&
        !managedError.value &&
        !managedTotal.value &&
        !managedDrafts.value.length))
);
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
    // 列表只含当前页。刚打开的本人草稿可能在别页，也可能已有多个场次。
    if (memberId.value) {
      const managed = await getManagedChangeState(id).catch(cause => {
        // 有些旧单场草稿仅能通过后台的本人草稿接口读取。
        const response = cause?.response;
        if (response?.status === 404 && response.data?.code === 20004)
          return null;
        throw cause;
      });
      if (round !== generation) return;
      if (managed) {
        const { data, code } = managed;
        if (
          code !== 0 ||
          data.activity.id !== id ||
          data.initiator?.id !== memberId.value ||
          !data.publishReview
        )
          throw new Error("暂时无法核对草稿状态");
        row.draft = undefined;
        row.managedTitle = data.activity.title;
        row.managedStatus = reviewStatusLabel(data.publishReview.status);
        row.inReview = data.publishReview.status === "pending";
        return;
      }
    }
    const { data, code } = await getSimpleDraft(id);
    if (code !== 0 || data.activityId !== id)
      throw new Error("暂时无法核对草稿状态");
    if (round === generation) {
      row.managedStatus = undefined;
      row.managedTitle = undefined;
      row.draft = data;
      row.inReview = data.review?.status === "pending";
    }
  } catch (e) {
    if (round === generation)
      row.error = bizErrorMessage(e, "暂时无法打开，请重试或联系管理员");
  } finally {
    row.loading = false;
  }
}
async function loadPreviews() {
  const round = generation;
  await forEachVisible(
    rows.value,
    () => round === generation && recentOpen.value,
    async row => {
      if (!row.draft && !row.managedStatus) await loadRow(row.id);
    }
  );
}

// 仅轮询当前可见的审核中草稿。等待这一轮完成后再计时，避免慢请求叠加。
watch(
  [
    recentOpen,
    visibility,
    userId,
    () =>
      rows.value
        .filter(row => row.inReview)
        .map(row => row.id)
        .join(",")
  ],
  ([expanded, visible, user, ids], _, onCleanup) => {
    if (!expanded || visible !== "visible" || !user || !ids) return;
    let stopped = false;
    let timer = window.setTimeout(poll, 15000);
    const round = generation;
    async function poll() {
      let changed = false;
      await forEachVisible(
        rows.value.filter(row => row.inReview),
        () => !stopped && round === generation,
        async row => {
          await loadRow(row.id);
          if (!row.inReview) changed = true;
        }
      );
      if (round !== generation) return;
      if (changed) {
        emit("reviewChanged");
        await loadManagedDrafts(managedPage.value);
      }
      if (!stopped) timer = window.setTimeout(poll, 15000);
    }
    onCleanup(() => {
      stopped = true;
      window.clearTimeout(timer);
    });
  }
);

async function loadManagedDrafts(page: number) {
  if (!hasMember.value || managedLoading.value) return;
  const round = generation;
  managedLoading.value = true;
  managedError.value = "";
  try {
    const { code, data } = await getMyManagedDrafts(page, managedPageSize);
    if (round !== generation) return;
    if (code !== 0) throw new Error("无法读取本人草稿");
    const lastPage = Math.max(1, Math.ceil(data.total / managedPageSize));
    if (!data.items.length && lastPage < page) {
      managedLoading.value = false;
      return await loadManagedDrafts(lastPage);
    }
    managedDrafts.value = data.items.filter(
      row => row.relationship === "initiator"
    );
    managedPage.value = page;
    managedTotal.value = data.total;
    const visibleIds = new Set(managedDrafts.value.map(row => row.activityId));
    rows.value = rows.value.filter(row => row.local || visibleIds.has(row.id));
    for (const id of visibleIds) {
      if (!opened.value.has(id)) rows.value.push({ id });
    }
    void loadPreviews();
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
    if (hasMember.value) void loadManagedDrafts(managedPage.value);
    else void loadPreviews();
  }
}

async function load() {
  const round = ++generation;
  userId.value = "";
  rows.value = [];
  memberId.value = undefined;
  managedDrafts.value = [];
  managedLoading.value = false;
  managedTotal.value = 0;
  error.value = "";
  loading.value = true;
  try {
    const { data } = await getAdminMe();
    if (round !== generation) return;
    userId.value = data.userId;
    memberId.value = data.memberId ?? undefined;
    pending.value = !!store().pending();
    rows.value = store()
      .recent()
      .map(id => ({ id, local: true }));
  } catch (e) {
    if (round !== generation) return;
    error.value =
      e instanceof DOMException
        ? "浏览器存储不可用，请检查设置后重试"
        : bizErrorMessage(e, "无法读取本人草稿入口");
  } finally {
    if (round === generation) loading.value = false;
  }
  if (round === generation && recentOpen.value) {
    if (hasMember.value) await loadManagedDrafts(1);
    else await loadPreviews();
  }
}

const form = ref<InstanceType<typeof CreateForm>>();
// App clears all dialogs in its global guard. Decide before the dialog unmounts.
onBeforeRouteLeave(async to => {
  if (!dialogOpen.value) return true;
  if (to.path !== "/login" && !(await form.value?.confirmClose())) return false;
  dialogOpen.value = false;
  return true;
});

function openCreate() {
  if (dialogOpen.value || !userId.value || error.value || !canCreate.value)
    return;
  dialogOpen.value = true;
  addDialog({
    title: "新建活动",
    width: "min(1040px, calc(100vw - 32px))",
    top: "5vh",
    class: "srvf-form-dialog",
    fullscreenIcon: true,
    hideFooter: true,
    closeOnClickModal: false,
    closeOnPressEscape: false,
    beforeClose: async done => {
      if (await form.value?.confirmClose()) done();
    },
    closeCallBack: () => {
      dialogOpen.value = false;
      load();
    },
    contentRenderer: ({ options, index }) =>
      h(CreateForm, {
        ref: form,
        userId: userId.value,
        onCancel: async () => {
          if (await form.value?.confirmClose()) closeDialog(options, index);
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
    const row = opened.value.get(id);
    if (row) row.local = false;
    if (!managedDrafts.value.some(draft => draft.activityId === id))
      rows.value = rows.value.filter(r => r.id !== id);
  } catch {
    error.value = "无法从最近打开中移除，请检查浏览器存储设置";
  }
}
function accountChanged(e: StorageEvent) {
  if (e.key === "user-info" || e.key === null) {
    generation++;
    userId.value = "";
    rows.value = [];
    memberId.value = undefined;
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
  <el-card class="draft-card mb-3" shadow="never" data-testid="simple-entry">
    <div class="draft-toolbar">
      <div class="draft-heading">
        <h2 class="srvf-subtitle">
          <el-button
            link
            class="draft-toggle"
            aria-controls="activity-recent-drafts"
            :aria-expanded="recentOpen"
            @click="toggleRecent"
          >
            我的草稿
            <el-icon class="ml-1" :class="{ 'rotate-180': recentOpen }"
              ><ArrowDown
            /></el-icon>
          </el-button>
        </h2>
        <el-empty
          v-if="draftsEmpty"
          v-show="recentOpen"
          id="activity-recent-drafts"
          class="srvf-empty-compact"
          :image-size="24"
          role="status"
          description="还没有草稿。"
        />
        <el-button
          v-if="recentOpen && !error"
          link
          :loading="loading"
          :icon="useRenderIcon(RefreshIcon)"
          aria-label="刷新草稿"
          title="刷新草稿"
          @click="load"
        />
      </div>
      <el-space wrap>
        <el-button
          v-if="hasPerms('activity-template.read.catalog')"
          :disabled="loading || !userId"
          @click="openTemplateManager(userId)"
          >管理常用模板</el-button
        >
        <el-button
          v-if="canCreate"
          type="primary"
          :icon="useRenderIcon(AddFill)"
          :disabled="loading || !userId || !!error"
          @click="openCreate"
        >
          {{ pending ? "继续上次创建" : "新建活动" }}
        </el-button>
      </el-space>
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
      title="上次创建的结果还没确认，请点「继续上次创建」，避免重复提交。"
    />
    <div
      v-if="!draftsEmpty"
      v-show="recentOpen"
      id="activity-recent-drafts"
      class="draft-list"
    >
      <section v-if="hasMember" class="space-y-2">
        <span
          v-if="rows.some(row => row.inReview)"
          class="text-sm text-(--el-text-color-secondary)"
          >审核中的草稿每 15 秒刷新一次</span
        >
        <div v-if="managedError" role="alert">
          {{ managedError }}
          <el-button link type="primary" @click="loadManagedDrafts(managedPage)"
            >重试</el-button
          >
        </div>
        <p v-else-if="managedLoading" role="status">正在读取本人草稿…</p>
        <el-empty
          v-else-if="!managedDrafts.length && !recent.length"
          class="srvf-empty-compact"
          description="这页没有你发起的草稿，试试翻页。"
        />
        <ul v-if="managedDrafts.length" class="space-y-1">
          <li v-for="row in managedDrafts" :key="row.activityId">
            <RouterLink
              :to="simpleDraftPath(row.activityId)"
              class="srvf-list-link"
            >
              {{ row.title }}
            </RouterLink>
            <template v-if="opened.has(row.activityId)">
              <span v-if="openedStatus(row.activityId)" class="ml-2">{{
                openedStatus(row.activityId)
              }}</span>
              <el-button
                v-else
                link
                :loading="opened.get(row.activityId)?.loading"
                @click="loadRow(row.activityId)"
                >查看审核状态</el-button
              >
              <span
                v-if="opened.get(row.activityId)?.error"
                role="alert"
                class="ml-2 text-(--el-color-danger)"
                >{{ opened.get(row.activityId)?.error }}</span
              >
              <el-popconfirm
                v-if="opened.get(row.activityId)?.local"
                title="从这台电脑的最近打开列表移除？活动会保留。"
                @confirm="forget(row.activityId)"
              >
                <template #reference>
                  <el-button link type="info">从最近打开中移除</el-button>
                </template>
              </el-popconfirm>
            </template>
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
      <p v-if="!error && loading" role="status">正在读取草稿记录…</p>
      <h3 v-if="recent.length" class="srvf-subtitle">最近打开</h3>
      <ul v-if="recent.length" class="mt-2 space-y-3">
        <li
          v-for="row in recent"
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
            <el-tag
              :type="row.draft.statusCode === 'published' ? 'success' : 'info'"
              >{{ statusLabel(row.draft.statusCode) }}</el-tag
            >
            <span>{{ reviewLabel(row.draft.review) }}</span>
          </template>
          <template v-else-if="row.managedTitle">
            <RouterLink class="srvf-list-link" :to="simpleDraftPath(row.id)">{{
              row.managedTitle
            }}</RouterLink>
            <span>{{ row.managedStatus }}</span>
          </template>
          <span v-else>{{
            row.error || row.managedStatus || "最近打开的活动"
          }}</span>
          <el-button
            v-if="!row.draft && !row.managedTitle"
            link
            :loading="row.loading"
            @click="loadRow(row.id)"
            >读取草稿</el-button
          >
          <el-popconfirm
            title="从这台电脑的最近打开列表移除？活动会保留。"
            @confirm="forget(row.id)"
          >
            <template #reference>
              <el-button link type="info">从最近打开中移除</el-button>
            </template>
          </el-popconfirm>
        </li>
      </ul>
    </div>
  </el-card>
</template>

<style scoped>
.draft-card :deep(.el-card__body) {
  padding: 12px 16px;
}

.draft-toolbar,
.draft-heading {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
}

.draft-toolbar {
  justify-content: space-between;
}

.draft-toggle.el-button {
  font-size: inherit;
  font-weight: inherit;
  color: var(--el-text-color-primary);
}

.draft-heading .srvf-empty-compact {
  --el-empty-padding: 0;
}

.draft-list:not(:empty) {
  padding-top: 12px;
  margin-top: 12px;
  overflow-wrap: anywhere;
  border-top: 1px solid var(--el-border-color-lighter);
}

.draft-list li {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  align-items: center;
  min-height: 32px;
}

.draft-list :deep(.el-button + .el-button) {
  margin-left: 0;
}
</style>
