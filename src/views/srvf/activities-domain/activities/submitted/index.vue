<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import type { ButtonInstance } from "element-plus";
import { beijingInput } from "../simple/state";
import {
  canIdentify,
  sameRequest,
  submissionLabel,
  submissionTitle as title,
  type Submission
} from "./state";
import { useActionBoundary } from "./use-action-boundary";
import { useSubmissions } from "./use-submissions";

defineProps<{ narrow: boolean }>();
const emit = defineEmits<{ back: [] }>();
const {
  rows,
  page,
  pageSize,
  total,
  problem,
  readError,
  feedback,
  feedbackFor,
  pending,
  acknowledged,
  hasReceipt,
  storageError,
  loading,
  writing,
  concealed,
  unsupported,
  comparison,
  compared,
  startComparison,
  continueComparison,
  stopComparison,
  readback,
  read,
  withdraw,
  turn,
  current
} = useSubmissions();
const root = ref<HTMLElement>();
const summary = ref<HTMLElement>();
const outcome = ref<HTMLElement>();
const safe = ref<ButtonInstance>();
const selected = ref<Submission>();
const closing = ref(false);
const time = (value: string) =>
  beijingInput(value).slice(0, 19).replace("T", " ");
const waiting = (row: Submission) =>
  pending.value.some(item => sameRequest(item, row));
const target = computed(() => feedbackFor.value ?? pending.value[0]);
// 只有本次本人查单返回的这一页才能提供标题与查看入口。待核索引不带标题。
const followUps = computed(() =>
  pending.value.map(attempt => {
    const row = rows.value.find(item => sameRequest(item, attempt));
    return {
      attempt,
      other: !target.value || !sameRequest(attempt, target.value),
      row:
        row && !acknowledged(row) && canIdentify(row, rows.value)
          ? row
          : undefined
    };
  })
);
const canWithdraw = computed(
  () =>
    selected.value &&
    comparison.value === "ready" &&
    !acknowledged(selected.value) &&
    !storageError.value &&
    !unsupported.value &&
    canIdentify(selected.value, rows.value)
);
const messages = computed(() => ({
  expired: ["登录状态已失效", "请重新登录后再查看已送审的申请。"],
  denied: [
    "当前无法查看已送审的申请",
    "请核对登录账号和绑定的队员是否仍有资格。"
  ],
  updated: [
    "已送审的清单有变化",
    "本次没有撤回。请重新读取清单，核对后再选择。"
  ],
  changed: ["登录身份已改变", "原身份的申请已隐藏。请重新进入活动列表。"],
  old: ["当前服务暂不支持查看已送审的申请", "请联系管理员确认服务版本。"],
  failed: [
    feedback.value ? "撤回结果待核对" : "暂时无法读取已送审的申请",
    readError.value
  ]
}));
onMounted(async () => {
  await read(readback);
  if (readback) {
    await nextTick();
    if (
      document.activeElement === document.body ||
      document.activeElement?.matches("[data-activity-tab][aria-current]")
    )
      focusOutcome();
  }
});

function safeFocus() {
  if (selected.value && !closing.value)
    safe.value?.$el.focus({ preventScroll: true });
}
useActionBoundary(
  () => root.value?.closest<HTMLElement>(".activity-workspace"),
  () => safe.value?.$el.closest('[role="dialog"]'),
  safeFocus
);
let deferred = false;
function focusOutcome() {
  if (!current()) return;
  deferred = concealed.value;
  if (!deferred) (outcome.value ?? summary.value)?.focus();
}
async function refresh() {
  if (selected.value || writing.value || loading.value) return;
  const source = document.activeElement;
  await read();
  await nextTick();
  if (
    document.activeElement === source ||
    document.activeElement === document.body
  )
    focusOutcome();
}

function move(event: KeyboardEvent, step: number) {
  const buttons = [
    ...(root.value?.querySelectorAll<HTMLElement>("[data-submission-open]") ??
      [])
  ];
  const index = buttons.indexOf(event.currentTarget as HTMLElement);
  buttons[index + step]?.focus();
}

let returnToRow = false;
let returnToNotice: HTMLElement | undefined;
function choose(item: Submission | undefined, source?: MouseEvent) {
  if (
    !item ||
    !current() ||
    selected.value ||
    writing.value ||
    loading.value ||
    concealed.value ||
    !rows.value.includes(item)
  )
    return;
  returnToRow = true;
  returnToNotice =
    source?.currentTarget instanceof HTMLElement
      ? source.currentTarget
      : undefined;
  selected.value = { ...item };
  startComparison(item);
}
function compareMore() {
  safeFocus();
  void continueComparison();
}
function cancel() {
  if (!writing.value && !closing.value) {
    stopComparison();
    closing.value = true;
  }
}
function keys(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || event.defaultPrevented)
    return;
  if (
    event.key === "Escape" ||
    (event.repeat && ["Enter", " "].includes(event.key))
  ) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape" && !event.repeat) cancel();
  }
}
async function confirmWithdrawal() {
  const item = selected.value;
  if (
    !item ||
    writing.value ||
    closing.value ||
    !canWithdraw.value ||
    concealed.value
  )
    return;
  returnToRow = false;
  safeFocus();
  await withdraw(item);
  if (current() && selected.value === item) closing.value = true;
}

watch(problem, value => {
  // 撤回和随后的查单由同一次确认负责关窗，避免失效提示先还焦再锁住下次打开。
  if (value && selected.value && !writing.value) {
    returnToRow = false;
    closing.value = true;
  }
});
watch(concealed, async value => {
  if (value) return;
  await nextTick();
  if (selected.value) safeFocus();
  else if (deferred && document.activeElement === document.body) focusOutcome();
});
// 释放键盘焦点时就还给原入口，不等关闭动画，避免下一次空格落到页面。
async function restore() {
  if (!closing.value) return;
  const item = selected.value;
  const notice = returnToNotice;
  returnToNotice = undefined;
  stopComparison();
  selected.value = undefined;
  closing.value = false;
  await nextTick();
  if (!current() || selected.value) return;
  if (returnToRow && item && !concealed.value) {
    if (notice?.isConnected) {
      notice.focus();
      return;
    }
    const index = rows.value.findIndex(row => sameRequest(row, item));
    const buttons = root.value?.querySelectorAll<HTMLElement>(
      "[data-submission-open]"
    );
    if (index >= 0 && buttons?.[index]) {
      buttons[index].focus();
      return;
    }
  }
  focusOutcome();
}
</script>

<template>
  <section
    ref="root"
    class="submitted"
    data-testid="submitted-requests"
    aria-label="我已送审的申请"
    tabindex="-1"
  >
    <div v-if="concealed" class="result-empty" role="status">
      正在核对当前身份…
    </div>
    <template v-else>
      <div v-if="!problem" class="submitted-bar">
        <p ref="summary" tabindex="-1">
          我提交的申请<template v-if="total != null">
            · <strong>{{ total }} 份审核中</strong></template
          >
        </p>
        <el-button
          aria-label="刷新已送审"
          :loading="loading"
          :disabled="writing"
          @click="refresh"
          >刷新</el-button
        >
      </div>
      <div
        v-if="feedback && !problem && !loading"
        ref="outcome"
        class="submitted-result"
        :class="{ 'is-success': feedback.success }"
        role="status"
        tabindex="-1"
      >
        <strong>{{ feedback.heading }}</strong>
        <span v-if="target">提交于 {{ time(target.submittedAt) }}</span>
        <p>{{ feedback.text }}</p>
        <template v-for="(entry, i) in followUps" :key="entry.attempt.id">
          <p v-if="entry.other">
            另有 {{ time(entry.attempt.submittedAt) }} 提交的{{
              submissionLabel(entry.attempt)
            }}，撤回结果待核对。
          </p>
          <div v-if="entry.row" class="submitted-reference">
            <b :id="'pending-title-' + i">
              {{ title(entry.row) }}
              <span class="sr-only">
                {{ submissionLabel(entry.row) }}，提交于
                {{ time(entry.row.submittedAt) }}
              </span>
            </b>
            <el-button
              link
              :aria-describedby="'pending-title-' + i"
              @keydown.enter="$event.repeat && $event.preventDefault()"
              @click="choose(entry.row, $event)"
              >查看原申请</el-button
            >
          </div>
        </template>
      </div>
      <div
        v-if="problem"
        ref="outcome"
        class="result-empty"
        role="alert"
        tabindex="-1"
      >
        <h2>{{ messages[problem][0] }}</h2>
        <p>{{ messages[problem][1] }}</p>
        <p v-if="feedback">
          <template v-if="hasReceipt">已收到撤回回执。</template>
          <template v-else-if="problem !== 'failed'">撤回结果待核对。</template>
          重新读取不会再次撤回。
        </p>
        <el-button
          v-if="
            problem === 'failed' ||
            problem === 'expired' ||
            problem === 'updated'
          "
          @click="refresh"
          >重新读取</el-button
        >
        <el-button v-else @click="emit('back')">返回活动列表</el-button>
      </div>
      <div v-else-if="loading" class="result-empty" role="status">
        {{
          writing || pending.length
            ? "正在核对撤回结果…"
            : "正在读取已送审的申请…"
        }}
      </div>
      <div v-else-if="!rows.length" class="result-empty" role="status">
        <p>这里只列本人仍在审核的发布或变更申请。</p>
      </div>
      <template v-else>
        <p
          v-if="storageError"
          ref="outcome"
          class="submitted-result"
          tabindex="-1"
          role="alert"
        >
          无法保存待核对的结果。请允许浏览器保存会话数据，再刷新已送审。
        </p>
        <div class="submitted-columns" aria-hidden="true">
          <span>活动名称</span><span>申请与版本</span
          ><span>提交时间（北京时间）</span><span>操作</span>
        </div>
        <ul class="submitted-list">
          <li
            v-for="(item, i) in rows"
            :key="item.id"
            class="submitted-row"
            data-testid="submitted-row"
          >
            <h3 :id="'sent-title-' + i">{{ title(item) }}</h3>
            <span :id="'sent-kind-' + i" class="submitted-kind">{{
              submissionLabel(item)
            }}</span>
            <time :id="'sent-time-' + i" :datetime="item.submittedAt">
              <span v-if="narrow">提交于 </span>{{ time(item.submittedAt) }}
            </time>
            <el-button
              data-submission-open
              link
              :aria-describedby="
                'sent-title-' + i + ' sent-kind-' + i + ' sent-time-' + i
              "
              @keydown.up.prevent="move($event, -1)"
              @keydown.down.prevent="move($event, 1)"
              @keydown.enter="$event.repeat && $event.preventDefault()"
              @click="choose(item)"
              >查看</el-button
            >
          </li>
        </ul>
        <el-pagination
          v-if="total && total > pageSize"
          class="activity-pages"
          :total="total"
          :current-page="page"
          :page-size="pageSize"
          :pager-count="narrow ? 5 : 7"
          layout="prev, pager, next"
          @current-change="turn"
        />
      </template>
    </template>
    <el-dialog
      v-if="selected"
      :model-value="!closing"
      append-to-body
      destroy-on-close
      align-center
      :show-close="false"
      :close-on-press-escape="false"
      :close-on-click-modal="false"
      title="核对送审申请"
      width="min(468px, calc(100vw - 28px))"
      @focus.self="safeFocus"
      @close-auto-focus="restore"
      @keydown.capture="keys"
    >
      <div class="withdraw-summary">
        <p v-if="concealed || problem" role="status">正在核对当前身份…</p>
        <template v-else-if="selected">
          <h3>{{ title(selected) }}</h3>
          <strong>{{ submissionLabel(selected) }}</strong>
          <p>提交于 {{ time(selected.submittedAt) }}（北京时间）</p>
          <p v-if="writing" class="withdraw-note" role="status">
            正在核对撤回结果，请稍候…
          </p>
          <p v-else-if="acknowledged(selected)" class="withdraw-note">
            已收到撤回回执，清单仍显示审核中。请返回列表刷新核对，无需再次撤回。
          </p>
          <p v-else-if="unsupported" class="withdraw-note">
            当前服务暂不支持撤回，请联系管理员确认服务版本。
          </p>
          <p v-else-if="storageError" class="withdraw-note">
            无法记录撤回结果，请允许浏览器保存会话数据后再操作。
          </p>
          <p
            v-else-if="comparison === 'checking'"
            class="withdraw-note"
            role="status"
          >
            正在核对是否有同名申请…
          </p>
          <div v-else-if="comparison === 'more'" class="withdraw-note">
            <p role="status">
              已核对 {{ compared }} /
              {{ total }} 份申请，还需核对其余申请，避免误撤同名活动。
            </p>
            <el-button class="withdraw-continue" @click="compareMore">
              继续核对
            </el-button>
          </div>
          <p v-else-if="!canWithdraw" class="withdraw-note">
            有多份申请的名称、版本和提交时间相同，暂时无法区分。请联系审核人核对，避免误撤。
          </p>
          <template v-else>
            <p class="withdraw-note">
              {{
                selected.requestType === "change"
                  ? "只撤回这次变更，已发布的活动保持不变。"
                  : "撤回后这份申请停止审核，活动不会因此发布。"
              }}
            </p>
            <p v-if="waiting(selected)">
              上次撤回结果仍待核对。这次确认会再次请求撤回这一版。
            </p>
          </template>
        </template>
      </div>
      <template #footer>
        <div class="withdraw-actions">
          <el-button ref="safe" :aria-disabled="writing" @click="cancel"
            >返回列表</el-button
          >
          <el-button
            v-if="!concealed && !problem && (writing || canWithdraw)"
            type="danger"
            :loading="writing"
            @click="confirmWithdrawal"
            >确认撤回</el-button
          >
        </div>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped lang="scss" src="./submitted.scss"></style>
