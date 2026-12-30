import { computed, onScopeDispose, ref, watch } from "vue";
import {
  useRoute,
  useRouter,
  type RouteLocationNormalizedLoaded
} from "vue-router";
import { useEventListener } from "@vueuse/core";
import { getAdminMe } from "@/api/user";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  WithdrawalResponseError,
  getMySubmittedRequests,
  withdrawMySubmittedRequest
} from "@/api/srvf-my-activity-publish-review";
import {
  getRecentAccountId,
  isCurrentSessionEpoch,
  recentSessionEpoch
} from "@/utils/auth";
import { activityListPath, listPageNumber } from "../utils/list-context";
import {
  canIdentify,
  checkedPage,
  compareApplications,
  comparisonSize,
  receiptMatches,
  sameRequest,
  withdrawalFeedback,
  withdrawalRejection,
  type Feedback,
  type Decision,
  withdrawalJournal,
  type Attempt,
  type Submission
} from "./state";

type Problem = "expired" | "denied" | "changed" | "old" | "failed" | "updated";
type Owner = { user: string; member: string };
type Readback = { decision: Decision; item: Attempt; previous: boolean };

// 末页最后一条消失时用真实目标页替换地址。只把本次结果带过这一次路由替换，
// 刷新、后退或切换登录后都不能从浏览器历史中恢复一条成功提示。
const changingPage = new WeakMap<
  RouteLocationNormalizedLoaded,
  {
    epoch: number;
    owner: Owner;
    after: Readback;
  }
>();

class Expired extends Error {}

function checkSession(code?: number) {
  if (code === 40100) throw new Expired("登录状态已失效");
}

function errorKind(error: unknown): Decision {
  const res = (
    error as { response?: { status?: number; data?: { code?: number } } }
  )?.response;
  if (
    error instanceof Expired ||
    res?.status === 401 ||
    res?.data?.code === 40100
  )
    return "expired";
  if (res?.status === 403) return "denied";
  if (res?.status === 409 && res.data?.code === 20033) return "resolved";
  if (res?.status === 404 && res.data?.code === 20004) return "missing";
  if (res?.status === 404 || res?.status === 405 || res?.status === 501)
    return "old";
  return "unknown";
}

export function useSubmissions() {
  const route = useRoute();
  const router = useRouter();
  const page = ref(listPageNumber(route.query.page, 1, 2147483647));
  const pageSize = listPageNumber(route.query.pageSize, 20, 100);
  const rows = ref<Submission[]>([]);
  const total = ref<number>();
  const pending = ref<Attempt[]>([]);
  const acknowledged = (item: Submission) =>
    pending.value.some(
      record => record.status === "withdrawn" && record.id === item.id
    );
  const verified = ref(false);
  const hasReceipt = computed(
    () =>
      verified.value && pending.value.some(item => item.status === "withdrawn")
  );
  const problem = ref<Problem>();
  const readError = ref("");
  const result = ref<Feedback>();
  const loading = ref(false);
  const writing = ref(false);
  const unsupported = ref(false);
  const storageError = ref(false);
  const concealed = ref(false);
  const epoch = recentSessionEpoch.value;
  const origin = route.fullPath;
  const transition = changingPage.get(router.currentRoute.value);
  changingPage.delete(router.currentRoute.value);
  const continuation = transition?.epoch === epoch ? transition : undefined;
  let owner = continuation?.owner;
  let live = true;
  let round = 0;
  const current = () =>
    live && isCurrentSessionEpoch(epoch) && route.fullPath === origin;
  onScopeDispose(() => {
    live = false;
  });

  function clearRows() {
    rows.value = [];
    total.value = undefined;
  }
  function reject(kind: Problem, message = "") {
    clearRows();
    problem.value = kind;
    readError.value = message;
    if (kind === "changed" || kind === "denied" || kind === "expired") {
      verified.value = false;
      pending.value = [];
      result.value = undefined;
    }
  }

  async function identity(ticket: number, active = current) {
    verified.value = false;
    const res = await getAdminMe();
    if (!active() || ticket !== round) return false;
    checkSession(res?.code);
    const user = res.data?.userId;
    const member = res.data?.memberId;
    const account = getRecentAccountId();
    if (res.code !== 0 || !user) throw Error("身份未核实");
    if (
      (account && user !== account) ||
      (owner && (user !== owner.user || member !== owner.member))
    ) {
      reject("changed");
      return false;
    }
    if (!member?.trim() || res.data.status !== "ACTIVE") {
      reject("denied");
      return false;
    }
    owner = { user, member };
    verified.value = true;
    return true;
  }

  function journal() {
    if (!owner) throw Error("尚未核对身份");
    return withdrawalJournal(sessionStorage, owner.user, owner.member);
  }

  let unsavedReceipt: { item: Attempt; response: unknown } | undefined;
  function readAttempts(visible?: Submission[]) {
    try {
      const book = journal();
      if (unsavedReceipt) {
        if (!book.acknowledge(unsavedReceipt.item, unsavedReceipt.response))
          throw Error("回执未保存");
        unsavedReceipt = undefined;
      }
      const state = visible && book.reconcile(visible);
      pending.value = state?.pending ?? book.read();
      storageError.value = false;
      return state?.confirmed[0];
    } catch {
      if (unsavedReceipt) {
        const saved = unsavedReceipt.item;
        pending.value = [
          saved,
          ...pending.value.filter(other => other.id !== saved.id)
        ];
      }
      storageError.value = true;
    }
  }

  const outstanding = computed(() => pending.value[0]);
  const feedbackFor = ref<Attempt>();
  const feedback = computed<Feedback | undefined>(() => {
    if (result.value) return result.value;
    if (!outstanding.value) return;
    if (problem.value || loading.value)
      return {
        heading: "撤回结果待核对",
        text: "读取成功后再核对原申请。刷新不会再次撤回。"
      };
    return withdrawalFeedback(
      outstanding.value.status ? "ack" : "unknown",
      outstanding.value,
      rows.value,
      total.value ?? 0
    );
  });

  function pageLocation(next: number) {
    return {
      path: activityListPath,
      query: {
        view: "submitted",
        page: String(next),
        pageSize: String(pageSize)
      },
      state: { focusActivityView: true }
    };
  }

  async function fetchPage(index: number, size: number) {
    const response = await getMySubmittedRequests(index, size);
    checkSession(response?.code);
    if (response?.code !== 0) throw Error("暂时无法核对申请");
    return checkedPage(response.data, index, size);
  }

  async function read(after?: Readback) {
    if (
      !current() ||
      loading.value ||
      (!after && writing.value) ||
      problem.value === "changed"
    )
      return;
    const ticket = ++round;
    const valid = () => current() && ticket === round;
    loading.value = true;
    clearRows();
    problem.value = undefined;
    result.value = undefined;
    feedbackFor.value = undefined;
    try {
      if (!(await identity(ticket))) return;
      readAttempts();
      const data = await fetchPage(page.value, pageSize);
      if (!valid() || !(await identity(ticket))) return;
      const last = Math.max(1, Math.ceil(data.total / pageSize));
      if (page.value > last) {
        const next = pageLocation(last);
        const destination = router.resolve(next).fullPath;
        const stop = watch(
          router.currentRoute,
          nextRoute => {
            if (owner && after && nextRoute.fullPath === destination)
              changingPage.set(nextRoute, { epoch, owner, after });
          },
          { flush: "sync", once: true }
        );
        try {
          if (await router.replace(next)) throw Error("无法返回有效页");
        } finally {
          stop();
        }
        return;
      }
      rows.value = data.items;
      total.value = data.total;
      // 只在两次身份核验及本页读取都成功后使用回执。已收到回执与未收到回执
      // 是不同事实，刷新不发写请求，也不从某一页缺失推断结果。
      const confirmed = readAttempts(data.items);
      const prior =
        confirmed ?? pending.value.find(item => item.status === "withdrawn");
      const outcome: Readback | undefined =
        after ?? (prior && { decision: "ack", item: prior, previous: true });
      if (outcome) {
        const { decision, item, previous } = outcome;
        const status = withdrawalFeedback(
          decision,
          item,
          data.items,
          data.total,
          previous
        );
        result.value = status;
        feedbackFor.value = item;
      }
    } catch (error) {
      if (!valid()) return;
      const kind = errorKind(error);
      if (kind === "old" || kind === "denied" || kind === "expired")
        reject(kind);
      else if (!navigator.onLine)
        reject("failed", "网络连接已中断，请在恢复后再试。");
      else reject("failed", bizErrorMessage(error, "请稍后重新读取"));
    } finally {
      if (valid()) {
        loading.value = false;
        void resume();
      }
    }
  }

  let selection:
    | { item: Submission; scan: ReturnType<typeof compareApplications> }
    | undefined;
  const comparison = ref<"checking" | "more" | "ambiguous" | "ready">();
  const compared = ref(0);

  function newScan(item: Submission) {
    return compareApplications(item, {
      page: page.value,
      pageSize,
      total: total.value ?? 0,
      items: rows.value
    });
  }

  function startComparison(item: Submission) {
    const scan = newScan(item);
    selection = { item, scan };
    compared.value = 0;
    if (scan.result === "changed") return reject("updated");
    comparison.value = scan.result;
    if (
      scan.result === "more" &&
      !storageError.value &&
      !unsupported.value &&
      !acknowledged(item)
    )
      void continueComparison();
  }

  function stopComparison() {
    selection = undefined;
  }

  // 每次查看或继续只核一批。中途离开即作废，迟到的读回不能改变下一次选择。
  async function continueComparison() {
    const choice = selection;
    if (
      !choice ||
      comparison.value !== "more" ||
      concealed.value ||
      !current() ||
      problem.value
    )
      return;
    const ticket = ++round;
    const valid = () =>
      current() && round === ticket && selection === choice && !concealed.value;
    const { scan } = choice;
    comparison.value = "checking";
    try {
      if (!(await identity(ticket, valid))) return;
      const batch = await fetchPage(scan.next, comparisonSize);
      if (!valid()) return;
      scan.include(batch);
      // 跨批期间清单可能变化，结束前重读原页。无快照时不能以其他行替代原单。
      const original =
        scan.result === "ready" && scan.count > comparisonSize
          ? await fetchPage(page.value, pageSize)
          : undefined;
      if (!valid() || !(await identity(ticket, valid))) return;
      if (
        scan.result === "changed" ||
        (original && !scan.matchesSource(original))
      )
        return reject("updated");
      compared.value = scan.count;
      comparison.value = scan.result;
    } catch (error) {
      if (!valid()) return;
      const kind = errorKind(error);
      if (kind === "old" || kind === "denied" || kind === "expired")
        reject(kind);
      else
        reject(
          "failed",
          "未能核对同名申请，本次没有撤回。请重新读取后再查看。"
        );
    }
  }

  async function withdraw(item: Submission) {
    if (
      !current() ||
      concealed.value ||
      writing.value ||
      loading.value ||
      problem.value ||
      unsupported.value ||
      storageError.value ||
      acknowledged(item) ||
      comparison.value !== "ready" ||
      !selection ||
      !sameRequest(selection.item, item) ||
      !rows.value.some(row => sameRequest(row, item)) ||
      !canIdentify(item, rows.value)
    )
      return;
    writing.value = true;
    const previous = pending.value.some(other => sameRequest(other, item));
    let sent = false;
    let decision: Decision = "unknown";
    try {
      // 确认只绑定弹窗打开时那一版。再次核验身份，绝不按活动号查找另一张单。
      if (!(await identity(round))) return;
      if (concealed.value) {
        reject("failed", "页面已切换，本次未发送撤回请求。请重新读取后再试。");
        return;
      }
      try {
        journal().mark(item);
        readAttempts();
        if (storageError.value) return;
      } catch {
        storageError.value = true;
        return;
      }
      sent = true;
      const reply = await withdrawMySubmittedRequest(item.id, item.activityId);
      if (current() && reply?.code === 0 && receiptMatches(item, reply.data)) {
        decision = "ack";
        const original = pending.value.find(row => sameRequest(row, item));
        if (original) {
          unsavedReceipt = {
            item: { ...original, status: "withdrawn" },
            response: reply.data
          };
          readAttempts();
        }
      }
    } catch (error) {
      if (error instanceof WithdrawalResponseError)
        decision = withdrawalRejection(
          error.status,
          error.code,
          error.hasResult
        );
      if (!sent && current()) {
        decision = errorKind(error);
        if (decision === "denied" || decision === "expired") reject(decision);
        else
          reject(
            "failed",
            "未能核对当前登录身份，本次未发送撤回请求。请重新读取后再试。"
          );
      }
    } finally {
      if (current() && sent) {
        // 明确拒绝只能结清这一笔。后续查单是否成功，不能改变撤回本身的结论。
        if (!previous && decision !== "unknown" && decision !== "ack") {
          try {
            journal().clear(item);
            readAttempts();
          } catch {
            storageError.value = true;
          }
        }
        if (decision === "old") unsupported.value = true;
        await read({ decision, item, previous });
      }
      if (current()) {
        writing.value = false;
        void resume();
      }
    }
  }

  // 标签切回时先核实身份，不能把前一个队员的列表或确认框展示给新身份。
  // 保留打开时的目标。即使此时同一活动已有下一版，也不替换目标或主动发起撤回。
  let visibilityCheck = 0;
  async function resume() {
    if (
      !current() ||
      !concealed.value ||
      document.hidden ||
      writing.value ||
      loading.value
    )
      return;
    const check = ++visibilityCheck;
    if (
      owner &&
      (!problem.value || (problem.value === "failed" && pending.value.length))
    ) {
      try {
        await identity(round);
      } catch (error) {
        if (current() && check === visibilityCheck)
          reject(
            errorKind(error) === "denied"
              ? "denied"
              : errorKind(error) === "expired"
                ? "expired"
                : "failed",
            "暂时无法核对当前身份，请重新读取申请。"
          );
      }
    }
    if (current() && check === visibilityCheck) concealed.value = false;
  }
  function hide() {
    visibilityCheck++;
    concealed.value = true;
    verified.value = false;
    if (selection && comparison.value === "checking") {
      round++;
      const item = selection.item;
      selection = { item, scan: newScan(item) };
      comparison.value = "more";
      compared.value = 0;
    }
  }
  useEventListener(document, "visibilitychange", () =>
    document.hidden ? hide() : void resume()
  );
  useEventListener(window, "pagehide", hide);
  useEventListener(window, "pageshow", () => void resume());

  function turn(next: number) {
    if (!current() || loading.value || writing.value || next === page.value)
      return;
    void router.push(pageLocation(next));
  }

  return {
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
    concealed,
    loading,
    writing,
    unsupported,
    comparison,
    compared,
    startComparison,
    continueComparison,
    stopComparison,
    readback: continuation?.after,
    read,
    withdraw,
    turn,
    current
  };
}
