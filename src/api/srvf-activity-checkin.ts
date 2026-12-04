import { http } from "@/utils/http";

type Envelope<T> = { code: number; message: string; data: T };
type PageResult<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

/* ============================ GPS 打卡证据 ============================ */

/** 打卡证据里的队员摘要。 */
export type CheckInMember = {
  id: string;
  memberNo: string;
  realName: string;
  nickname: string | null;
  label: string;
};

/**
 * GPS 打卡证据（后端 `AdminActivityCheckInListItemDto`）。
 *
 * ⚠️ **这是「安全复核视图」**：后端**有意不返回**原始经纬度与定位精度，
 * 只给「离活动坐标多少米」这个派生距离。看不到坐标是设计，不是字段缺失——
 * 界面上要说清楚，否则会有人一直找定位在哪。
 */
export type ActivityCheckInItem = {
  id: string;
  activityId: string;
  /** 打卡所属报名 id */
  registrationId: string;
  member: CheckInMember;
  checkInAt: string;
  /** 首次签退时间；没签退为 null */
  checkOutAt: string | null;
  /** 签到点到活动坐标的距离（米；Decimal 字符串，前端不做数值运算） */
  checkInDistance: string | null;
  /** 签退点到活动坐标的距离（米；同上） */
  checkOutDistance: string | null;
  /** 签到时活动坐标是否完整有效并完成了围栏计算 */
  geoVerified: boolean;
  /** 签到时的未舍入距离是否严格大于当时配置的半径 */
  outOfRange: boolean;
  createdAt: string;
  updatedAt: string;
};

/**
 * 活动 GPS 打卡证据分页 `GET /api/admin/v1/activities/{activityId}/check-ins`
 * （rbac: `attendance.read.sheet`）。
 */
export const getActivityCheckIns = (
  activityId: string,
  params?: { page?: number; pageSize?: number }
) =>
  http.request<Envelope<PageResult<ActivityCheckInItem>>>(
    "get",
    `/api/admin/v1/activities/${activityId}/check-ins`,
    { params }
  );

/** 一条告警的人话描述（用于证据表的标签）。 */
export type CheckInFlagNote = { key: string; text: string; tip: string };

/** 证据表行的告警。 */
export function describeCheckInFlags(
  row: ActivityCheckInItem
): CheckInFlagNote[] {
  const notes: CheckInFlagNote[] = [];
  if (!row.checkOutAt)
    notes.push({
      key: "noCheckOut",
      text: "忘签退",
      tip: "只有签到没有签退"
    });
  if (row.outOfRange)
    notes.push({
      key: "outOfRange",
      text: "不在活动范围",
      tip: "签到距离超出了当时设定的范围"
    });
  if (!row.geoVerified)
    notes.push({
      key: "unverified",
      text: "未校验位置",
      tip: "签到时活动没有有效坐标，未能做范围校验"
    });
  return notes;
}
