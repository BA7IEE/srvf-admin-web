import { optionLabel } from "@/srvf-kit/utils/option-label";
import { h, ref } from "vue";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { beijingInput, beijingIso, displayTime } from "../../simple/state";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import ActivityPositionForm, {
  type ActivityPositionFormModel
} from "../form.vue";
import {
  getActivityPositions,
  createActivityPosition,
  updateActivityPosition,
  deleteActivityPosition,
  activityPositionBizErrorMessage,
  type ActivityPositionItem,
  type CreateActivityPositionBody
} from "@/api/srvf-activity-position";

/**
 * 活动岗位 CRUD（作战室「岗位」tab 用）。
 *
 * @param externalActivityId 岗位隶属活动 id（必传，来自作战室路由参数）。
 *   作战室是唯一消费方——岗位是活动的子资源，不开独立菜单、页内也不摆活动下拉
 *   （轴模型铁律：沿轴下钻，不把子资源拍平成「顶级菜单 + 选父级」）。
 */
export function useActivityPositions(externalActivityId: string) {
  /**
   * 岗位读列表是 `[auth]`-only（与活动列表同口径），故不设读码门；
   * 写操作复用活动的更新码——后端没有独立的岗位写码。
   */
  const canWrite = hasPerms("activity.update.record");

  const dict = useSrvfDictStoreHook();
  dict.ensureTypes(["attendance_role", "gender_requirement"]);

  const dataList = ref<ActivityPositionItem[]>([]);
  const loading = ref(false);
  const loadFailed = ref(false);
  let latestRequest = 0;
  const activityId = ref<string>(externalActivityId);
  const formRef = ref();

  /** 所属活动的时间窗：传给表单做「岗位时段须落在活动窗内」的即时提示 */
  const activityStartAt = ref("");
  const activityEndAt = ref("");
  function setActivityWindow(startAt?: string, endAt?: string) {
    activityStartAt.value = startAt ?? "";
    activityEndAt.value = endAt ?? "";
  }

  // 桌面表格和窄屏逐项阅读共用字段、顺序和显示规则。
  const values: Record<string, (row: ActivityPositionItem) => string> = {
    name: row => row.name,
    attendanceRoleCode: row =>
      optionLabel(dict, "attendance_role", row.attendanceRoleCode),
    capacity: row => (row.capacity == null ? "不限" : `${row.capacity} 人`),
    startAt: row =>
      row.startAt && row.endAt
        ? `${displayTime(row.startAt).slice(5)} ~ ${displayTime(row.endAt).slice(5)}`
        : "随活动",
    genderRequirementCode: row =>
      row.genderRequirementCode
        ? optionLabel(dict, "gender_requirement", row.genderRequirementCode)
        : "不限",
    sortOrder: row => String(row.sortOrder)
  };
  const columns: TableColumnList = [
    { label: "岗位名称", prop: "name", minWidth: 150 },
    {
      label: "考勤角色",
      prop: "attendanceRoleCode",
      minWidth: 116,
      formatter: values.attendanceRoleCode
    },
    {
      label: "名额",
      prop: "capacity",
      align: "right",
      minWidth: 84,
      formatter: values.capacity
    },
    {
      label: "岗位时段",
      prop: "startAt",
      minWidth: 210,
      formatter: values.startAt
    },
    {
      label: "性别限制",
      prop: "genderRequirementCode",
      minWidth: 96,
      formatter: values.genderRequirementCode
    },
    { label: "排序", prop: "sortOrder", align: "right", minWidth: 70 },
    ...(canWrite
      ? [
          {
            label: "操作",
            fixed: "right" as const,
            align: "right" as const,
            width: 160,
            slot: "operation"
          }
        ]
      : [])
  ];

  async function onSearch() {
    if (!activityId.value) {
      dataList.value = [];
      return;
    }
    const request = ++latestRequest;
    loading.value = true;
    loadFailed.value = false;
    dataList.value = [];
    try {
      const { code, data } = await getActivityPositions(activityId.value);
      if (request !== latestRequest) return;
      if (code === 0 && Array.isArray(data)) dataList.value = data;
      else loadFailed.value = true;
    } catch (error: any) {
      if (request !== latestRequest) return;
      loadFailed.value = true;
      message(activityPositionBizErrorMessage(error, "加载活动岗位失败"), {
        type: "error"
      });
    } finally {
      if (request === latestRequest) loading.value = false;
    }
  }

  /**
   * 由表单模型组装提交体。
   * 两个开关决定的是**显式 null**而不是「不发」：名额不限与时段随活动在契约里
   * 都是用 null 表达的，所以这里恒发 null，不能省略 key。
   */
  function buildBody(m: ActivityPositionFormModel): CreateActivityPositionBody {
    return {
      name: m.name,
      attendanceRoleCode: m.attendanceRoleCode,
      capacity: m.unlimitedCapacity ? null : (m.capacity ?? null),
      startAt:
        !m.followActivityWindow && m.startAt ? beijingIso(m.startAt) : null,
      endAt: !m.followActivityWindow && m.endAt ? beijingIso(m.endAt) : null,
      genderRequirementCode: m.genderRequirementCode || null,
      description: m.description || null,
      sortOrder: m.sortOrder
    };
  }

  /** 新建 / 编辑岗位弹窗（activityId 由作战室固定） */
  async function openDialog(
    title: "新建" | "编辑",
    row?: ActivityPositionItem
  ) {
    if (!activityId.value) return;
    await dict.ensureTypes(["attendance_role", "gender_requirement"]);
    const isEdit = title === "编辑";
    addDialog({
      title: `${title}活动岗位`,
      width: "600px",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: {
          isEdit,
          name: row?.name ?? "",
          attendanceRoleCode: row?.attendanceRoleCode ?? "",
          unlimitedCapacity: row ? row.capacity === null : true,
          capacity: row?.capacity ?? undefined,
          followActivityWindow: row ? !row.startAt : true,
          startAt: beijingInput(row?.startAt ?? null).slice(0, 19),
          endAt: beijingInput(row?.endAt ?? null).slice(0, 19),
          genderRequirementCode: row?.genderRequirementCode ?? "",
          description: row?.description ?? "",
          sortOrder: row?.sortOrder ?? 0
        } as ActivityPositionFormModel,
        activityStartAt: activityStartAt.value,
        activityEndAt: activityEndAt.value
      },
      contentRenderer: () => h(ActivityPositionForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const formComp = formRef.value;
        const curData = options.props.formInline as ActivityPositionFormModel;
        formComp.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            if (isEdit && row) {
              await updateActivityPosition(
                activityId.value,
                row.activityPositionId,
                buildBody(curData)
              );
              message("修改成功", { type: "success" });
            } else {
              await createActivityPosition(
                activityId.value,
                buildBody(curData)
              );
              message("新建成功", { type: "success" });
            }
            done();
            onSearch();
          } catch (error: any) {
            message(activityPositionBizErrorMessage(error, "保存失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  /** 删除岗位（后端软删；该岗位下仍有活跃报名时拒删 → 20031 人话） */
  function handleDelete(row: ActivityPositionItem) {
    ElMessageBox.confirm(
      `确定删除岗位「${row.name}」吗？如果还有待审核、已通过或候补中的报名，暂时不能删除这个岗位。`,
      "删除活动岗位",
      {
        confirmButtonText: "确定删除",
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await deleteActivityPosition(
            activityId.value,
            row.activityPositionId
          );
          message("删除成功", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(activityPositionBizErrorMessage(error, "删除失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  return {
    canWrite,
    loading,
    loadFailed,
    columns,
    values,
    dataList,
    dict,
    setActivityWindow,
    onSearch,
    openDialog,
    handleDelete
  };
}
