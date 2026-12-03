import dayjs from "dayjs";
import { ref } from "vue";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { bizErrorMessage } from "@/api/srvf-error";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import { fetchAllPages, useSrvfList } from "@/srvf-kit";
import {
  getActivityCheckIns,
  getAttendanceSheetDraft,
  describeDraftFlags,
  describeCheckInFlags,
  type ActivityCheckInItem,
  type AttendanceDraftRecord,
  type AttendanceDraftFlag,
  type AttendanceDraftAbsentRegistration
} from "@/api/srvf-activity-checkin";

/** 只读草稿预览里的一行：草稿记录 + 展示用的队员名与告警 */
export type DraftPreviewRow = AttendanceDraftRecord & {
  displayName: string;
  memberNo: string;
  flags: ReturnType<typeof describeDraftFlags>;
};

/**
 * 活动 GPS 打卡证据 + 考勤草稿（作战室「GPS 打卡」tab 用）。
 *
 * @param externalActivityId 活动 id（必传，来自作战室路由参数）。
 */
export function useActivityCheckIns(externalActivityId: string) {
  const canRead = hasPerms("attendance.read.sheet");

  const dict = useSrvfDictStoreHook();
  dict.ensureTypes(["attendance_role", "attendance_status"]);

  const activityId = ref<string>(externalActivityId);

  /* ----------------------------- 上半：打卡证据 ----------------------------- */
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
    fetch: params => getActivityCheckIns(activityId.value, params),
    buildParams: () => ({}),
    canRead: canRead && !!activityId.value,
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

  /* ----------------------------- 下半：考勤草稿 ----------------------------- */
  const draftLoading = ref(false);
  const draftVisible = ref(false);
  const draftRows = ref<DraftPreviewRow[]>([]);
  const absentRegistrations = ref<AttendanceDraftAbsentRegistration[]>([]);
  /**
   * 拉草稿。records 里只有 memberId，没有队员名——用同一活动的打卡证据
   * 按 registrationId 补上展示名，纯展示层拼接，不改任何提交字段。
   */
  async function previewDraft() {
    if (!canRead || !activityId.value) return;
    draftLoading.value = true;
    try {
      const { code, data } = await getAttendanceSheetDraft(activityId.value);
      if (code !== 0) return;

      // 取全量打卡证据做 registrationId → 队员名 的映射（草稿每条都源自一次打卡）。
      // 必须翻页拉:后端 pageSize 硬上限 100,一次性要 200 会被 400 拒掉,
      // 那样整张草稿的队员名都会退化成 id 尾段。
      const nameByRegistration = new Map<
        string,
        { displayName: string; memberNo: string }
      >();
      try {
        const { items } = await fetchAllPages<ActivityCheckInItem>(
          (page, pageSize) =>
            getActivityCheckIns(activityId.value, { page, pageSize })
        );
        for (const it of items) {
          nameByRegistration.set(it.registrationId, {
            displayName: it.member.displayName,
            memberNo: it.member.memberNo
          });
        }
      } catch {
        // 拿不到名字不影响预览，草稿仍可用（列里退化显示队员 id 尾段）
      }

      const flagOf = (r: AttendanceDraftRecord): AttendanceDraftFlag | null =>
        data.flags.find(
          f =>
            f.registrationId === r.registrationId && f.memberId === r.memberId
        ) ?? null;

      draftRows.value = data.records.map(r => {
        const who = nameByRegistration.get(r.registrationId);
        return {
          ...r,
          displayName: who?.displayName ?? `队员 ${r.memberId.slice(-6)}`,
          memberNo: who?.memberNo ?? "—",
          flags: describeDraftFlags(flagOf(r))
        };
      });
      absentRegistrations.value = data.absentRegistrations;
      draftVisible.value = true;
    } catch (error: any) {
      message(bizErrorMessage(error, "读取历史考勤草稿失败"), {
        type: "error"
      });
    } finally {
      draftLoading.value = false;
    }
  }

  /** 放弃草稿（本地状态，未落库，直接丢弃即可） */
  function closeDraft() {
    draftVisible.value = false;
    draftRows.value = [];
    absentRegistrations.value = [];
  }

  return {
    canRead,
    // 证据表
    loading,
    loadFailed,
    retryFailedLoad,
    columns,
    dataList,
    pagination,
    rowFlags,
    onSearch,
    handleSizeChange,
    handleCurrentChange,
    // 草稿
    draftLoading,
    draftVisible,
    draftRows,
    absentRegistrations,
    previewDraft,
    closeDraft,
    roleLabel: (code: string) => dict.label("attendance_role", code),
    statusLabel: (code: string) => dict.label("attendance_status", code)
  };
}
