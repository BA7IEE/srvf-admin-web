import dayjs from "dayjs";
import { hasPerms } from "@/utils/auth";
import { useSrvfList } from "@/srvf-kit";
import {
  getActivityCheckIns,
  describeCheckInFlags,
  type ActivityCheckInItem
} from "@/api/srvf-activity-checkin";

/**
 * 活动 GPS 打卡证据（作战室「GPS 打卡」tab 用）。
 *
 * @param externalActivityId 活动 id（必传，来自作战室路由参数）。
 */
export function useActivityCheckIns(externalActivityId: string) {
  const canRead = hasPerms("attendance.read.sheet");

  const {
    dataList,
    loading,
    loadFailed,
    pagination,
    onSearch,
    retryFailedLoad,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<ActivityCheckInItem>({
    fetch: params => getActivityCheckIns(externalActivityId, params),
    buildParams: () => ({}),
    canRead: canRead && !!externalActivityId,
    clearRowsOnLoad: true,
    errorMessage: "加载打卡记录失败"
  });

  const columns: TableColumnList = [
    {
      label: "队员",
      prop: "member",
      minWidth: 170,
      formatter: ({ member }) =>
        member ? `${member.displayName}（${member.memberNo}）` : "—"
    },
    {
      label: "签到时间",
      prop: "checkInAt",
      minWidth: 160,
      formatter: ({ checkInAt }) =>
        checkInAt ? dayjs(checkInAt).format("YYYY-MM-DD HH:mm") : "—"
    },
    {
      label: "签退时间",
      prop: "checkOutAt",
      minWidth: 160,
      formatter: ({ checkOutAt }) =>
        checkOutAt ? dayjs(checkOutAt).format("YYYY-MM-DD HH:mm") : "未签退"
    },
    {
      // 只给距离不给坐标是后端的安全设计,页头已说明
      label: "签到距离",
      prop: "checkInDistance",
      minWidth: 110,
      formatter: ({ checkInDistance }) =>
        checkInDistance ? `${checkInDistance} 米` : "—"
    },
    {
      label: "签退距离",
      prop: "checkOutDistance",
      minWidth: 110,
      formatter: ({ checkOutDistance }) =>
        checkOutDistance ? `${checkOutDistance} 米` : "—"
    },
    { label: "情况", prop: "flags", minWidth: 220, slot: "flags" }
  ];

  function rowFlags(row: ActivityCheckInItem) {
    return describeCheckInFlags(row);
  }

  return {
    canRead,
    loading,
    loadFailed,
    retryFailedLoad,
    columns,
    dataList,
    pagination,
    rowFlags,
    onSearch,
    handleSizeChange,
    handleCurrentChange
  };
}
