import type {
  AdminMyActivityPublishReviewWithdrawalDto,
  AdminMyPendingActivityPublishReviewDto
} from "../../../../../../.generated/admin/types";

export type Submission = AdminMyPendingActivityPublishReviewDto;
export type Attempt = Omit<Submission, "title"> & { status?: "withdrawn" };
type Key = Omit<Attempt, "submittedAt">;
type PendingPage = {
  items: Submission[];
  page: number;
  pageSize: number;
  total: number;
};

function identifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() === value &&
    value.length >= 8 &&
    value.length <= 64
  );
}

// 使用服务端的申请号而非活动号或当前页序位指代正在确认的申请。
function target(value: unknown): Attempt {
  const item = value as Partial<Attempt> | null;
  if (
    !identifier(item?.id) ||
    !identifier(item.activityId) ||
    !(item.requestType === "initial" || item.requestType === "change") ||
    typeof item.requestVersion !== "number" ||
    !Number.isSafeInteger(item.requestVersion) ||
    item.requestVersion < 1 ||
    typeof item.submittedAt !== "string" ||
    !Number.isFinite(Date.parse(item.submittedAt))
  )
    throw Error("无法确认申请版本");
  const { id, activityId, requestType, requestVersion, submittedAt } = item;
  return { id, activityId, requestType, requestVersion, submittedAt };
}

export function checkedPage(
  value: unknown,
  page: number,
  pageSize: number
): PendingPage {
  const data = value as Partial<PendingPage> | null;
  if (
    data?.page !== page ||
    data.pageSize !== pageSize ||
    typeof data.total !== "number" ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    !Array.isArray(data.items) ||
    data.items.length !==
      Math.min(pageSize, Math.max(0, data.total - (page - 1) * pageSize))
  )
    throw Error("申请列表不完整");
  const seen = new Set<string>();
  const items = data.items.map(item => {
    const info = target(item);
    if (
      seen.has(info.id) ||
      (item.title !== null && typeof item.title !== "string")
    )
      throw Error("无法核对申请");
    seen.add(info.id);
    return { ...info, title: item.title?.trim() || null };
  });
  return { items, total: data.total, page, pageSize };
}

export const submissionLabel = (item: Key) =>
  (item.requestType === "initial" ? "发布申请" : "变更申请") +
  " · 第 " +
  item.requestVersion +
  " 版";

export const submissionTitle = (item: Submission) =>
  item.title?.trim() || "送审时未记录活动名称";

// 仅比较时忽略不可见字符。原题、申请号和活动号始终来自同一条记录。
const visibleTitle = (item: Submission) =>
  submissionTitle(item)
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .normalize()
    .trim()
    .replace(/\s+/g, " ");
export function canIdentify(item: Submission, rows: Submission[]) {
  return !rows.some(
    other =>
      other.id !== item.id &&
      visibleTitle(other) === visibleTitle(item) &&
      other.requestType === item.requestType &&
      other.requestVersion === item.requestVersion &&
      Math.floor(Date.parse(other.submittedAt) / 1000) ===
        Math.floor(Date.parse(item.submittedAt) / 1000)
  );
}

export function sameRequest(a: Key, b: Key) {
  return (
    a.id === b.id &&
    a.activityId === b.activityId &&
    a.requestType === b.requestType &&
    a.requestVersion === b.requestVersion
  );
}

export const comparisonSize = 100;
type Comparison = "more" | "ambiguous" | "changed" | "ready";

function sameRow(a: Submission, b: Submission) {
  return (
    sameRequest(a, b) && a.title === b.title && a.submittedAt === b.submittedAt
  );
}

// 查单按创建时间排序，提交时间相同的申请可能不相邻。只在本人查看后分批
// 比较实际显示的内容。除原列表外只记已检查的申请号，不把其他页缓存成列表。
export function compareApplications(item: Submission, source: PendingPage) {
  const offset = (source.page - 1) * source.pageSize;
  const seen = new Set<string>();
  let next = 1;
  let result: Comparison = !canIdentify(item, source.items)
    ? "ambiguous"
    : source.total === source.items.length
      ? "ready"
      : "more";

  function matchesSource(batch: PendingPage) {
    const start = (batch.page - 1) * batch.pageSize;
    return (
      batch.total === source.total &&
      batch.items.every((row, i) => {
        const known = source.items[start + i - offset];
        return !known || sameRow(row, known);
      })
    );
  }
  function include(batch: PendingPage) {
    if (
      result !== "more" ||
      batch.page !== next ||
      batch.pageSize !== comparisonSize ||
      !matchesSource(batch)
    ) {
      result = "changed";
      return;
    }
    for (const row of batch.items) {
      if (seen.has(row.id)) {
        result = "changed";
        return;
      }
      seen.add(row.id);
    }
    if (!canIdentify(item, batch.items)) result = "ambiguous";
    else if (seen.size === source.total) result = "ready";
    next++;
  }
  return {
    get result() {
      return result;
    },
    get count() {
      return seen.size;
    },
    get next() {
      return next;
    },
    include,
    matchesSource
  };
}

export function receiptMatches(item: Key, value: unknown) {
  const result = value as AdminMyActivityPublishReviewWithdrawalDto | null;
  return result?.status === "withdrawn" && sameRequest(item, result);
}

export type Decision =
  | "ack"
  | "unknown"
  | "expired"
  | "resolved"
  | "missing"
  | "denied"
  | "old";
export type Feedback = { heading: string; text: string; success?: boolean };

// 单有 HTTP 状态、单有业务码或拒绝同时带有结果，都不足以清除待核记录。
export function withdrawalRejection(
  status: number,
  code: unknown,
  hasResult: boolean
): Decision {
  if (hasResult) return "unknown";
  if (status === 401 && code === 40100) return "expired";
  if (status === 403 && code === 30100) return "denied";
  if (status === 409 && code === 20033) return "resolved";
  if (status === 404 && code === 20004) return "missing";
  if (status === 404 && code === 40400) return "old";
  return "unknown";
}

export function withdrawalFeedback(
  decision: Decision,
  item: Attempt,
  rows: Submission[],
  total: number,
  previous = false
): Feedback {
  const name = submissionLabel(item);
  const active = rows.some(row => sameRequest(row, item));
  const replaced = rows.some(
    row => row.activityId === item.activityId && row.id !== item.id
  );
  if (decision === "ack" && !rows.some(row => row.id === item.id))
    return {
      success: true,
      heading: `已撤回第 ${item.requestVersion} 版${item.requestType === "change" ? "变更" : "发布"}申请`,
      text:
        item.requestType === "change"
          ? "已发布的活动保持不变。"
          : "这份申请已停止审核，活动不会因此发布。"
    };
  if (decision === "ack")
    return {
      heading: "撤回结果待核对",
      text:
        name +
        "。已收到撤回回执，清单仍显示审核中。请刷新清单核对，无需再次撤回。"
    };
  if (previous && decision !== "unknown") {
    const reason = {
      expired: "本次撤回时登录状态已失效，未自动重发。",
      denied: "本次没有撤回资格，请核对登录身份和队员资格。",
      old: "当前服务暂不支持撤回，请联系管理员。",
      missing: "本次未找到原申请。",
      resolved: "本次无法撤回这一版。"
    }[decision];
    return {
      heading: "撤回结果待核对",
      text:
        reason +
        "上次撤回的结果仍未确认。" +
        (active
          ? "清单仍显示这份申请正在审核。"
          : total > rows.length
            ? "请翻页查找或刷新列表。"
            : "请向审核人核实。")
    };
  }
  if (decision === "old")
    return {
      heading: "当前服务暂不支持撤回",
      text: "请联系管理员确认服务版本。可以继续查看已送审的申请。"
    };
  if (decision === "expired")
    return {
      heading: "撤回时登录状态已失效",
      text: active
        ? "已重新核对列表，未自动重发。仍需撤回时，请重新查看这一版。"
        : "未自动重发。请核对当前列表和申请的处理结果。"
    };
  if (decision === "denied")
    return {
      heading: "当前无法撤回这份申请",
      text: "请核对登录身份和队员资格。"
    };
  if (decision === "resolved" || decision === "missing")
    return {
      heading: name + "未能撤回",
      text: replaced
        ? "这场活动有新的申请，本次没有撤回新版。请重新核对。"
        : "无法确认这份申请当前是否仍可撤回，请刷新后核对。"
    };
  return {
    heading: "撤回结果待核对",
    text:
      name +
      "。" +
      (active
        ? "这份申请仍在审核。如需撤回，请重新查看这一版。"
        : total > rows.length
          ? "本页没找到这份申请，它可能在其他页。请翻页查找或刷新列表。"
          : replaced
            ? "这场活动已有其他申请，无法确认原申请是否撤回。请向审核人核实。"
            : "没有查到这份申请，暂时无法确认处理结果。请向审核人核实。")
  };
}

// 只在当前标签按账号和队员隔离，不留标题、正文和请求内容。已核实的回执只用于
// 防止过期清单再次开放同一申请，最多保留最近一批。待核的原操作不参与淘汰。
export function withdrawalJournal(
  storage: Storage,
  account: string,
  member: string
) {
  const slot =
    "srvf:review-withdrawal:" +
    [account, member].map(encodeURIComponent).join(":");
  type Entry = Attempt & { checked?: true };
  function entries(): Entry[] {
    const value = JSON.parse(storage.getItem(slot) ?? "[]");
    if (!Array.isArray(value)) throw Error("撤回记录不可用");
    return value.map(item => {
      const original = target(item);
      if (!receiptMatches(original, item)) return original;
      return {
        ...original,
        status: "withdrawn",
        checked: item.checked === true || undefined
      };
    });
  }
  function save(next: Entry[]) {
    if (next.length) storage.setItem(slot, JSON.stringify(next));
    else storage.removeItem(slot);
  }
  function read(): Attempt[] {
    return entries().filter(item => !item.checked);
  }
  function clear(item: Attempt) {
    save(entries().filter(row => !sameRequest(row, item) || row.status));
  }
  function mark(item: Attempt) {
    const all = entries();
    if (all.some(row => row.id === item.id && row.status))
      throw Error("已收到撤回回执");
    save([target(item), ...all.filter(row => !sameRequest(row, item))]);
  }
  function acknowledge(item: Attempt, response: unknown) {
    if (!receiptMatches(item, response)) return false;
    const all = entries();
    const row = all.find(entry => sameRequest(entry, item));
    if (!row) return false;
    row.status = "withdrawn";
    save(all);
    return true;
  }
  function reconcile(rows: Submission[]) {
    const all = entries();
    const confirmed: Attempt[] = [];
    const pending: Attempt[] = [];
    const checked: Entry[] = [];
    const visible = new Set(rows.map(row => row.id));
    let changed = false;
    for (const item of all) {
      if (!item.status || visible.has(item.id)) {
        if (item.checked) changed = true;
        delete item.checked;
        pending.push(item);
      } else {
        if (!item.checked) {
          changed = true;
          confirmed.push(item);
        }
        checked.push({ ...item, checked: true });
      }
    }
    if (changed) save([...pending, ...checked.slice(0, 100)]);
    return { pending, confirmed };
  }
  return { read, mark, clear, acknowledge, reconcile };
}
