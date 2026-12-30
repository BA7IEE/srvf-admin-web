import type { AdminSimpleActivityCreationResultDto } from "@/api/srvf-simple-activity";
import type { PendingCreate } from "./state";

type Command = PendingCreate["body"];
export type RecoveryMode =
  | "checking"
  | "pending"
  | "saved"
  | "elsewhere"
  | "legacy"
  | "failed"
  | "invalid";
type Removable = "pending" | "saved" | "elsewhere";
export function mayRemoveCreation(
  mode: RecoveryMode | "editing"
): mode is Removable {
  return mode === "pending" || mode === "saved" || mode === "elsewhere";
}

type LocalInput = {
  fields: { organizationId: string; title: string };
  directSettings: object;
  useTemplate: boolean;
  page: number;
};
type Creation<T> =
  | { kind: "input"; key: string; input: T; after: string | null }
  | { kind: "pending"; key: string; body: Command; attemptedAt: number }
  | { kind: "saved"; key: string; activityId: string }
  | { kind: "elsewhere"; key: string; uncertain?: boolean };

export function newCreationKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

function validId(id: unknown): id is string {
  return typeof id === "string" && /^[\w-]+$/.test(id);
}

export function verifiedReceipt(
  data: AdminSimpleActivityCreationResultDto,
  key: string
) {
  if (
    !validId(data?.activityId) ||
    data.activityId === key ||
    data.createdStatusCode !== "draft" ||
    typeof data.replayed !== "boolean" ||
    !Number.isFinite(Date.parse(data.createdAt))
  )
    throw Error("未收到有效的创建回执");
  return data.activityId;
}

export function definitelyRejected(
  response: { status: number; data?: { code?: number } } | undefined,
  retry: boolean
) {
  if (retry || !response) return false;
  const code = response.data?.code;
  // 仅首次、明确的字段校验或模板版本被拒。冲突、失权、超时等都不能证明未创建。
  return (
    (response.status === 400 &&
      [
        40000, 20012, 20013, 20014, 20015, 20016, 20017, 20018, 20133, 20134,
        20135, 20136, 20139, 20140, 20141, 20178, 20260
      ].includes(code)) ||
    (response.status === 409 && code === 20161)
  );
}

/**
 * 浏览器复制标签页时会复制 sessionStorage。相同输入只能有一个操作号。
 * 跨窗口只共享已发送标记和已确认的活动号，不共享表单、命令或文件。
 */
export function creationJournal<T extends LocalInput = LocalInput>(
  local: Storage,
  session: Storage,
  user: string,
  member: string,
  second = false
) {
  if (!user || !member) throw Error("身份未核实");
  const lock =
    "srvf:simple:v2:" + [user, member].map(encodeURIComponent).join(":");
  const slot = second ? lock + ":second" : lock;
  const other = second ? lock : lock + ":second";
  const marker = slot + ":sent";
  type Signal = { key: string; id?: string };
  // 仅保留最近两条防重标记。比这更早的标签副本不能证明未发送，不得还原为输入。
  function signals(): Signal[] {
    const rows = JSON.parse(local.getItem(marker) ?? "[]");
    if (
      !Array.isArray(rows) ||
      rows.length > 2 ||
      rows.some(
        item =>
          !/^[a-f0-9]{32}$/.test(item?.key) ||
          (item.id !== undefined && (!validId(item.id) || item.id === item.key))
      )
    )
      throw Error("无法核对其他窗口的创建记录");
    return rows;
  }
  function signal(value: Signal, items: Signal[]) {
    local.setItem(
      marker,
      JSON.stringify(
        [value, ...items.filter(item => item.key !== value.key)].slice(0, 2)
      )
    );
  }
  function inputRecord(key: string, input: T) {
    write({ kind: "input", key, input, after: signals()[0]?.key ?? null });
  }
  function write(value: Creation<T>) {
    session.setItem(slot, JSON.stringify(value));
  }
  function read(persistReceipt = true): Creation<T> | null {
    const raw = session.getItem(slot);
    if (raw === null) return null;
    const value: Creation<T> = JSON.parse(raw);
    if (!/^[a-f0-9]{32}$/.test(value?.key)) throw Error("无法识别创建记录");
    const key = value.key;
    const items = signals();
    const sent = items.find(item => item.key === key);
    if (
      value.kind === "saved" &&
      validId(value.activityId) &&
      value.activityId !== key
    )
      return value;
    if (sent?.id) {
      const saved = { kind: "saved" as const, key, activityId: sent.id };
      if (persistReceipt) write(saved);
      return saved;
    }
    if (value.kind === "input") {
      if (sent) return { kind: "elsewhere", key };
      if (
        value.after
          ? !items.some(item => item.key === value.after)
          : items.length === 2
      )
        return { kind: "elsewhere", key, uncertain: true };
      const input = value.input;
      if (
        typeof input?.fields?.organizationId === "string" &&
        typeof input.fields.title === "string" &&
        input.directSettings &&
        typeof input.useTemplate === "boolean" &&
        Number.isInteger(input.page) &&
        input.page > 0
      )
        return value;
    }
    if (
      value.kind === "pending" &&
      typeof value.attemptedAt === "number" &&
      Number.isFinite(new Date(value.attemptedAt).getTime())
    ) {
      const body = value.body;
      if (
        body?.operationKey === key &&
        body.organizationId &&
        body.title &&
        body.startAt &&
        body.endAt &&
        body.location &&
        ("templateVersionId" in body
          ? !!body.templateVersionId && !("activityTypeCode" in body)
          : !!body.activityTypeCode)
      )
        return value;
    }
    throw Error("无法识别创建记录");
  }
  return {
    read,
    summary: () => read(false)?.kind,
    hasEntry: () => session.getItem(slot) !== null,
    hasOther: () => session.getItem(other) !== null,
    marker,
    lock,
    writeInput(key: string, input: T) {
      const value = read();
      if (
        (value && (value.key !== key || value.kind !== "input")) ||
        signals().some(item => item.key === key)
      )
        throw Error("这份输入已在其他窗口提交");
      inputRecord(key, input);
    },
    discardInput(key: string) {
      const value = read();
      if (value?.kind === "input" && value.key === key)
        session.removeItem(slot);
    },
    start(body: Command) {
      const key = body.operationKey;
      const value = read();
      if (value?.kind !== "input" || value.key !== key)
        throw Error("请重新核对本次输入");
      const before = signals();
      const attemptedAt = Date.now();
      signal({ key }, before);
      try {
        write({ kind: "pending", key, body, attemptedAt });
      } catch (cause) {
        if (before.length) local.setItem(marker, JSON.stringify(before));
        else local.removeItem(marker);
        throw cause;
      }
      return attemptedAt;
    },
    rejected(key: string, input: T) {
      const value = read();
      if (value?.kind !== "pending" || value.key !== key)
        throw Error("请先核对创建结果");
      const next = newCreationKey();
      inputRecord(next, input);
      return next;
    },
    saved(key: string, activityId: string) {
      const value = read();
      if (value?.key !== key || value.kind !== "pending")
        throw Error("请先核对创建结果");
      // 先替换掉当前标签的命令。共享存储临时写满也不能把已知草稿变回待重试。
      write({ kind: "saved", key, activityId });
      try {
        signal({ key, id: activityId }, signals());
      } catch {
        // 其他窗口仍有发送标记。只允许本人核对，不恢复这些窗口的旧输入。
      }
    },
    finish(key: string, expected: Removable) {
      const value = read();
      if (value?.key !== key || value.kind !== expected) return false;
      session.removeItem(slot);
      return true;
    },
    opened(activityId: string) {
      const value = read();
      if (value?.kind === "saved" && value.activityId === activityId)
        session.removeItem(slot);
    }
  };
}
