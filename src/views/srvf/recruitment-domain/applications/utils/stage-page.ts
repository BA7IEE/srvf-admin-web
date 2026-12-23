import type {
  ApplicationListQuery,
  ApplicationListResult,
  RecruitmentApplication
} from "@/api/srvf-recruitment";

// 与后端 deriveRecruitmentStage 和轮次统计一致。两个组合选项只在界面中使用。
export const manualStatuses = [
  "manual_review",
  "pending_verification",
  "mismatch"
];
export const stageOptions = [
  { value: "manual", label: "待人工处理" },
  { value: "tracking", label: "门槛追踪中" }
];

export async function applicationPage(
  read: (query: ApplicationListQuery) => Promise<ApplicationListResult>,
  query: ApplicationListQuery,
  reason: string,
  current: () => boolean
) {
  const { statusCode, page = 1, pageSize = 10, ...filter } = query;
  const tracking = statusCode === "tracking";
  const manual = statusCode === "manual";
  if (!tracking && !manual && !reason) return read(query);
  const statuses = manual
    ? manualStatuses
    : [tracking ? "verified" : statusCode];
  const rows: RecruitmentApplication[] = [];
  const seen = new Set<string>();
  for (const status of statuses) {
    let total: number | undefined;
    for (let cursor = 1; ; cursor++) {
      if (!current()) throw Error("已切换筛选");
      const { code, data } = await read({
        ...filter,
        ...(status ? { statusCode: status } : {}),
        page: cursor,
        pageSize: 100
      });
      if (!current()) throw Error("已切换筛选");
      if (
        code !== 0 ||
        !Array.isArray(data?.items) ||
        data.page !== cursor ||
        data.pageSize !== 100 ||
        !Number.isSafeInteger(data.total) ||
        (total !== undefined && total !== data.total) ||
        data.items.length !== Math.min(100, data.total - (cursor - 1) * 100)
      )
        throw Error("报名列表已变化，请重新查询");
      total = data.total;
      for (const row of data.items) {
        if (
          !row.id ||
          seen.has(row.id) ||
          (status && row.statusCode !== status)
        )
          throw Error("报名状态已变化，请重新查询");
        seen.add(row.id);
      }
      rows.push(
        ...data.items.filter(
          row =>
            (!tracking || !row.thresholdsComplete) &&
            (!reason || row.manualReviewReason === reason)
        )
      );
      if (cursor * 100 >= data.total) break;
    }
  }
  if (manual)
    rows.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return {
    code: 0,
    message: "",
    data: {
      page,
      pageSize,
      total: rows.length,
      items: rows.slice((page - 1) * pageSize, page * pageSize)
    }
  };
}
