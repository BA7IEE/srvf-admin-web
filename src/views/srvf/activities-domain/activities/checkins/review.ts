import type {
  ActivityCheckInItem,
  getActivityCheckIns
} from "@/api/srvf-activity-checkin";

// 接口一行是一段凭据，没有场次号。不能按队员去重或与报名相减推断缺席。
export async function readEvidence(
  activityId: string,
  read: typeof getActivityCheckIns,
  current: () => boolean,
  progress: (loaded: number, total: number) => void
) {
  const seen = new Set<string>();
  const flagged: ActivityCheckInItem[] = [];
  let total: number | undefined;
  let missing = 0;
  let location = 0;
  for (let page = 1; ; page++) {
    if (!current()) throw Error();
    const { code, data } = await read(activityId, { page, pageSize: 100 });
    if (
      !current() ||
      code !== 0 ||
      !Array.isArray(data?.items) ||
      data.page !== page ||
      data.pageSize !== 100 ||
      !Number.isSafeInteger(data.total) ||
      data.total < 0 ||
      (total !== undefined && data.total !== total) ||
      data.items.length !== Math.min(100, data.total - seen.size)
    )
      throw Error();
    total = data.total;
    for (const row of data.items) {
      if (
        !row.id ||
        seen.has(row.id) ||
        row.activityId !== activityId ||
        !Number.isFinite(Date.parse(row.checkInAt)) ||
        (row.checkOutAt !== null &&
          !Number.isFinite(Date.parse(row.checkOutAt))) ||
        typeof row.outOfRange !== "boolean" ||
        typeof row.geoVerified !== "boolean"
      )
        throw Error();
      seen.add(row.id);
      if (row.checkOutAt === null) missing++;
      if (row.outOfRange || !row.geoVerified) location++;
      if (row.checkOutAt === null || row.outOfRange || !row.geoVerified)
        flagged.push(row);
    }
    progress(seen.size, total);
    if (seen.size === total) return { total, flagged, missing, location };
  }
}
