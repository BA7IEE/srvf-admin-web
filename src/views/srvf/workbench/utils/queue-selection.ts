import type { ApprovalTask } from "./queues";

export type QueueTotals = Partial<Record<ApprovalTask, number>>;

export function preferredQueue<T extends { task: ApprovalTask }>(
  queues: T[],
  requested: unknown,
  totals: QueueTotals
) {
  return (
    queues.find(q => q.task === requested) ??
    queues.find(q => (totals[q.task] ?? 0) > 0) ??
    queues[0]
  );
}
