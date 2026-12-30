import { optionLabel } from "@/srvf-kit/utils/option-label";
import { computed, h, onScopeDispose, ref, watch } from "vue";
import { useWorkspace } from "./use-workspace";
import { useActivityProgress } from "./progress";
import { useApprovalTodos } from "../../../workbench/utils/todos";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import {
  addDialog,
  closeDialog,
  dialogStore,
  type DialogOptions
} from "@/components/ReDialog";
import { useActionStates } from "@/srvf-kit";
import ActivityForm, {
  type ActivityFormModel,
  type ActivityOption
} from "../form.vue";
import {
  getActivity,
  type ActivityDetail,
  updateActivity,
  deleteActivity,
  activityBizErrorMessage,
  type ActivityItem,
  type UpdateActivityBody
} from "@/api/srvf-activity";
import { markdownBody, beijingInput, beijingIso } from "../simple/state";
import { getSimpleOrganizations } from "@/api/srvf-simple-activity";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import {
  confirmActivityAction,
  openCompleteDialog,
  openCancelDialog
} from "./lifecycle";

/**
 * 活动状态 code → tag 颜色（仅展示色；状态文案改由 activity_status 字典提供，前端不臆造）。
 * code 取自契约 activity_status 闭集（draft / published / cancelled / completed）+ terminated。
 */
const STATUS_TAG_TYPE: Record<
  string,
  "primary" | "success" | "info" | "warning" | "danger"
> = {
  draft: "info",
  published: "success",
  cancelled: "danger",
  completed: "primary",
  terminated: "danger"
};

// Frozen API lifecycle states; the dictionary can omit terminated/archived.
const STATUS_LABEL_FALLBACK: Record<string, string> = {
  draft: "草稿",
  published: "已发布",
  completed: "已完结",
  cancelled: "已取消",
  terminated: "已终止",
  archived: "已归档"
};

export function useActivities() {
  const { refresh } = useApprovalTodos();
  const workspace = useWorkspace();
  const { activities, onSearch } = workspace;
  const statusOptions = computed(() =>
    Object.keys(STATUS_LABEL_FALLBACK)
      .filter(code => code !== "draft")
      .map(code => ({
        code,
        text:
          statusMeta(code).text +
          (["archived", "cancelled"].includes(code) ? "（本人发起）" : "")
      }))
  );
  const activityTypes = computed(() => dict.options("activity_type"));
  const typeName = (code: string) => optionLabel(dict, "activity_type", code);
  /** 共享字典标签解析器：活动类型 / 活动状态 code → 中文 */
  const dict = useSrvfDictStoreHook();
  if (!workspace.submitted)
    dict.ensureTypes(["activity_type", "activity_status"]);

  const formRef = ref();

  const canDelete = computed(() => hasPerms("activity.delete.record"));
  const canCancel = computed(() => hasPerms("activity.cancel.record"));
  const canComplete = computed(() => hasPerms("activity.complete.record"));
  function canEdit(row: ActivityItem) {
    return (
      row.statusCode !== "draft" &&
      row.statusCode !== "archived" &&
      hasPerms("activity.update.record")
    );
  }
  /** 下拉选项（懒加载；空数组 = 表单退化为文本输入） */
  const activityTypeOptions = ref<ActivityOption[]>([]);
  const genderRequirementOptions = ref<ActivityOption[]>([]);
  const organizationOptions = ref<ActivityOption[]>([]);

  const { progress, checking, checkProgress } = useActivityProgress(activities);

  /**
   * 批量按钮态：活动是状态机最重的一张表——已取消的活动「发布/取消」都不该点，
   * 但这不是权限问题（超管也一样被拒，2026-08-01 实测 `state_forbidden`）。
   * 由后端逐条裁决，把「状态不允许」与「没权限」在 tooltip 上分开。
   *
   * 用 watch 而不是改 useSrvfList：列表原语是多页共用的，不为一处需求动它。
   */
  const {
    load: loadStates,
    isBlocked: stateBlocked,
    blockTip: stateTip,
    buildItems: buildStateItems
  } = useActionStates();

  const ACTIVITY_ACTIONS = [
    "activity.update.record",
    "activity.delete.record",
    "activity.cancel.record",
    "activity.complete.record"
  ];

  watch(activities, rows => {
    const ids = rows.map(r => r.id).filter(Boolean);
    // 空列表也要让上一页尚未返回的查询失效。
    void loadStates(buildStateItems("activity", ids, ACTIVITY_ACTIONS));
  });

  /**
   * 状态 code → 展示元数据：文案优先查 activity_status 字典，字典没有的（如 terminated）
   * 落 `STATUS_LABEL_FALLBACK`，仍未知时提示核对；颜色按 code 给展示色（未知 → info 灰）。
   */
  function statusMeta(code: string) {
    const fromDict = dict.label("activity_status", code);
    return {
      text:
        typeof fromDict === "string" && fromDict !== code
          ? fromDict
          : Object.hasOwn(STATUS_LABEL_FALLBACK, code)
            ? STATUS_LABEL_FALLBACK[code]
            : "状态待核对",
      type: Object.hasOwn(STATUS_TAG_TYPE, code)
        ? STATUS_TAG_TYPE[code]
        : ("info" as const)
    };
  }

  async function ensureFormOptions() {
    await dict.ensureTypes(["activity_type", "gender_requirement"]);
    activityTypeOptions.value = dict.options("activity_type");
    genderRequirementOptions.value = dict.options("gender_requirement");
    const result = await getSimpleOrganizations().catch(() => null);
    organizationOptions.value = (result?.data ?? []).map(o => ({
      label: o.pathLabel,
      value: o.organizationId
    }));
  }

  function buildUpdate(
    m: ActivityFormModel,
    original: ActivityFormModel
  ): UpdateActivityBody {
    const update: UpdateActivityBody = {};
    if (m.description !== original.description)
      update.description = m.description;
    if (m.registrationNotes !== original.registrationNotes)
      update.registrationNotes = m.registrationNotes;
    if (
      ["published", "completed", "cancelled", "terminated"].includes(
        m.statusCode
      )
    )
      return update;
    const keys = [
      "title",
      "activityTypeCode",
      "organizationId",
      "location",
      "isOnline",
      "locationSupplement",
      "registrationModeCode",
      "visibilityCode",
      "requiresInsurance",
      "defaultLocationRequired"
    ] as const;
    for (const key of keys) {
      if (m[key] !== original[key]) Object.assign(update, { [key]: m[key] });
    }
    if (m.startAt !== original.startAt) update.startAt = beijingIso(m.startAt);
    if (m.endAt !== original.endAt) update.endAt = beijingIso(m.endAt);
    if (m.registrationModeCode !== original.registrationModeCode)
      update.isPublicRegistration = m.registrationModeCode === "open_apply";
    if (m.capacity !== original.capacity) update.capacity = m.capacity ?? null;
    if (m.genderRequirementCode !== original.genderRequirementCode)
      update.genderRequirementCode = m.genderRequirementCode || null;
    if (m.registrationDeadline !== original.registrationDeadline)
      update.registrationDeadline = m.registrationDeadline
        ? beijingIso(m.registrationDeadline)
        : null;
    if (m.defaultCheckInRadiusMeters !== original.defaultCheckInRadiusMeters)
      update.defaultCheckInRadiusMeters = m.defaultCheckInRadiusMeters ?? null;
    if (m.locationMoved) update.location = m.location.trim();
    if (m.locationMoved && !m.isOnline) {
      update.locationLongitude = m.locationLongitude;
      update.locationLatitude = m.locationLatitude;
    }
    return update;
  }

  // 编辑框挂载在页面外。仅收起本页打开的编辑框，不能沿用已退出账号的表单。
  let activeEdit: DialogOptions | undefined;
  let leaving = false;
  function closeEdit() {
    if (!activeEdit) return;
    const index = dialogStore.value.indexOf(activeEdit);
    if (index >= 0 && dialogStore.value[index].visible)
      closeDialog(dialogStore.value[index], index);
  }
  watch(
    workspace.invalid,
    invalid => {
      if (invalid) closeEdit();
    },
    { flush: "sync" }
  );
  onScopeDispose(() => {
    leaving = true;
    closeEdit();
  });

  /** 编辑时读取完整活动详情，按实际变更提交。 */
  async function editActivity(row: ActivityItem) {
    const available = () =>
      !leaving && !workspace.invalid.value && canEdit(row);
    if (activeEdit || !available()) return;
    await ensureFormOptions();
    if (activeEdit || !available()) return;
    let detail: ActivityDetail;
    try {
      const result = await getActivity(row.id);
      if (activeEdit || !available()) return;
      if (result.code !== 0) throw new Error("未能读取活动详情");
      detail = result.data;
      if (detail.statusCode !== row.statusCode || !canEdit(detail))
        throw new Error("活动状态已改变，请刷新重试。");
    } catch (error) {
      if (!available()) return;
      message(activityBizErrorMessage(error, "无法读取活动详情"), {
        type: "error"
      });
      return;
    }
    const original: ActivityFormModel = {
      isEdit: true,
      activityId: detail?.id,
      statusCode: detail?.statusCode ?? "",
      title: detail?.title ?? "",
      activityTypeCode: detail?.activityTypeCode ?? "",
      allocationModeCode: "first_come",
      organizationId: detail.organizationId,
      startAt: beijingInput(detail.startAt).slice(0, 19),
      endAt: beijingInput(detail.endAt).slice(0, 19),
      location: detail?.location ?? "",
      isOnline: detail?.isOnline ?? false,
      locationSupplement: detail?.locationSupplement ?? "",
      locationLongitude:
        detail?.locationLongitude == null
          ? undefined
          : Number(detail.locationLongitude),
      locationLatitude:
        detail?.locationLatitude == null
          ? undefined
          : Number(detail.locationLatitude),
      description: detail?.description ?? "",
      capacity: detail?.capacity ?? undefined,
      genderRequirementCode: detail?.genderRequirementCode ?? "",
      registrationDeadline: detail?.registrationDeadline
        ? beijingInput(detail.registrationDeadline).slice(0, 19)
        : "",
      registrationNotes: detail?.registrationNotes ?? "",
      registrationModeCode:
        detail?.registrationModeCode ??
        (detail?.isPublicRegistration === false ? "admin_only" : "open_apply"),
      visibilityCode: detail?.visibilityCode ?? "internal",
      requiresInsurance: detail?.requiresInsurance ?? false,
      defaultLocationRequired: detail?.defaultLocationRequired ?? false,
      defaultCheckInRadiusMeters: detail?.defaultCheckInRadiusMeters ?? null,
      content: markdownBody(detail?.content)
    };
    const edit: DialogOptions = {
      title: "编辑活动",
      closeCallBack: () => {
        activeEdit = undefined;
      },
      width: "min(1000px, calc(100vw - 32px))",
      top: "5vh",
      class: "srvf-form-dialog srvf-activity-edit-dialog",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: { ...original },
        activityTypeOptions: activityTypeOptions.value,
        genderRequirementOptions: genderRequirementOptions.value,
        organizationOptions: organizationOptions.value
      },
      contentRenderer: () => h(ActivityForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const formComp = formRef.value;
        const curData = options.props.formInline as ActivityFormModel;
        formComp.getRef().validate(async (valid: boolean) => {
          if (activeEdit !== edit || !available()) return;
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            const isTerminal =
              row.statusCode === "completed" ||
              row.statusCode === "cancelled" ||
              row.statusCode === "terminated";
            try {
              const body = buildUpdate(curData, original);
              if (Object.keys(body).length) {
                await updateActivity(row.id, body);
              }
            } catch (err: unknown) {
              if (activeEdit !== edit || !available()) return;
              // 终态被拒时给准确成因,别让人以为是自己填错了哪一项
              if (
                isTerminal &&
                Number(
                  (err as { response?: { data?: { code?: number } } })?.response
                    ?.data?.code
                ) === 20030
              ) {
                message(
                  "活动已完结、取消或终止，不能再修改。如需更正，请联系管理员。",
                  { type: "error", duration: 6000 }
                );
                closeLoading();
                return;
              }
              throw err;
            }
            if (activeEdit !== edit || !available()) return;
            message("修改成功", { type: "success" });
            done();
            onSearch();
          } catch (error: unknown) {
            message(activityBizErrorMessage(error, "保存失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    };
    activeEdit = edit;
    addDialog(edit);
  }

  /** 删除（删前 confirm；后端软删，删除 ≠ 取消，cancelled 仍可删） */
  function handleDelete(row: ActivityItem) {
    void confirmActivityAction(row, () =>
      ElMessageBox.confirm(`确定要删除活动「${row.title}」吗？`, "删除活动", {
        confirmButtonText: "确认删除",
        cancelButtonText: "取消",
        confirmButtonClass: "el-button--danger",
        type: "warning"
      })
    )
      .then(async confirmed => {
        if (
          !confirmed ||
          workspace.invalid.value ||
          !canDelete.value ||
          !activities.value.includes(row)
        )
          return;
        try {
          await deleteActivity(row.id);
          message("删除成功", { type: "success" });
          afterLifecycle();
        } catch (error: unknown) {
          message(activityBizErrorMessage(error, "删除失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 完结（published → completed；唯一完结通路，与作战室共用 openCompleteDialog） */
  function handleComplete(row: ActivityItem) {
    openCompleteDialog(row, afterLifecycle);
  }

  function handleCancel(row: ActivityItem) {
    openCancelDialog(row, afterLifecycle);
  }

  function afterLifecycle() {
    void refresh(true);
    void onSearch();
  }

  return {
    ...workspace,
    canEdit,
    canDelete,
    canCancel,
    canComplete,
    progress,
    checking,
    checkProgress,
    stateBlocked,
    stateTip,
    statusMeta,
    statusOptions,
    activityTypes,
    typeName,
    editActivity,
    handleDelete,

    handleComplete,
    handleCancel
  };
}
