import { recoverEmptyPage } from "@/srvf-kit/utils/page-reads";
import { bizErrorMessage } from "@/api/srvf-error";
import dayjs from "dayjs";
import { h, ref, computed } from "vue";
import { useRouter } from "vue-router";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { useSrvfList } from "@/srvf-kit";
import { getOrganizations } from "@/api/srvf-organization";
import {
  getTeamJoinApplications,
  getTeamJoinApplication,
  markGate,
  evaluateTeamJoinApplication,
  withdrawTeamJoinEvaluation,
  joinTeam,
  teamJoinBizErrorMessage,
  TJ_APP_STATUS_LABEL,
  TJ_APP_STATUS_TAG,
  type TeamJoinApplication,
  type TjApplicationListQuery
} from "@/api/srvf-team-join";
import GateForm, { type GateFormModel } from "../gate-form.vue";
import JoinForm, { type JoinFormModel } from "../join-form.vue";
import WithdrawForm, { type WithdrawFormModel } from "../withdraw-form.vue";

/** 可标 gate 态(后端:joining/pending_evaluation) */
const GATE_EDITABLE_STATUS = ["joining", "pending_evaluation"];
/** 可综合评估态(后端:pending_evaluation) */
const EVALUATE_STATUS = ["pending_evaluation"];
/** 可一键入队态(后端:approved=综合评估通过待入队) */
const JOIN_STATUS = ["approved"];

/**
 * @param cycleId 入队轮 id（来自入队作战室路由参数）。申请按 cycleId 过滤,无页内轮次下拉。
 */
export function useTeamJoinApplications(cycleId: string) {
  const router = useRouter();

  const canRead = hasPerms("team-join-application.read.record");
  const canMarkGate = hasPerms("team-join-application.mark.gate");
  const canEvaluate = hasPerms("team-join-application.evaluate.assessment");
  const canJoin = hasPerms("team-join-application.join.member");
  const canReadOrganizations = hasPerms("org.read.node");

  const statusFilter = ref<string>("");
  const withdrawFormRef = ref();

  const {
    dataList,
    loading,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<TeamJoinApplication, TjApplicationListQuery>({
    fetch: getTeamJoinApplications,
    buildParams: () => ({
      cycleId,
      ...(statusFilter.value ? { statusCode: statusFilter.value } : {})
    }),
    clearRowsOnLoad: true,
    onLoaded: items => recoverEmptyPage(items, pagination, onSearch),
    errorMessage: "加载入队申请失败",
    canRead: canRead && Boolean(cycleId)
  });

  const detailVisible = ref(false);
  const detailLoading = ref(false);
  const detailData = ref<TeamJoinApplication | null>(null);

  const gateFormRef = ref();
  const joinFormRef = ref();

  const statusOptions = computed(() => [
    { value: "", label: "全部状态" },
    ...Object.keys(TJ_APP_STATUS_LABEL).map(code => ({
      value: code,
      label: TJ_APP_STATUS_LABEL[code]
    }))
  ]);

  const columns: TableColumnList = [
    {
      label: "队员",
      prop: "memberDisplayName",
      minWidth: 140,
      formatter: ({ memberDisplayName, memberNo, memberId }) =>
        memberDisplayName ?? memberNo ?? memberId
    },
    {
      label: "队员编号",
      prop: "memberNo",
      minWidth: 130,
      formatter: ({ memberNo }) => memberNo ?? "—"
    },
    { label: "状态", prop: "statusCode", minWidth: 130, slot: "statusCode" },
    {
      label: "通用门槛",
      prop: "generalGatesSatisfied",
      minWidth: 100,
      formatter: ({ generalGatesSatisfied }) =>
        generalGatesSatisfied ? "已满足" : "未满足"
    },
    {
      label: "贡献值",
      prop: "contributionPoints",
      minWidth: 100,
      formatter: ({ contributionPoints }) => contributionPoints ?? "—"
    },
    {
      label: "申请时间",
      prop: "createdAt",
      minWidth: 165,
      formatter: ({ createdAt }) =>
        createdAt ? dayjs(createdAt).format("YYYY-MM-DD HH:mm") : "—"
    },
    { label: "操作", fixed: "right" as const, width: 145, slot: "operation" }
  ];

  function statusMeta(code: string) {
    return {
      text: TJ_APP_STATUS_LABEL[code] ?? code,
      type: TJ_APP_STATUS_TAG[code] ?? ("info" as const)
    };
  }

  function rowSubject(row: TeamJoinApplication) {
    return row.memberDisplayName ?? row.memberNo ?? row.memberId;
  }

  function canDoGate(row: TeamJoinApplication) {
    return canMarkGate && GATE_EDITABLE_STATUS.includes(row.statusCode);
  }
  function canDoEvaluate(row: TeamJoinApplication) {
    return canEvaluate && EVALUATE_STATUS.includes(row.statusCode);
  }
  function canDoJoin(row: TeamJoinApplication) {
    return canJoin && JOIN_STATUS.includes(row.statusCode);
  }

  function canWithdrawEvaluation(row: TeamJoinApplication) {
    return canEvaluate && row.statusCode === "approved";
  }

  /** 查看详情（drawer 内 gates 实况 + 贡献值 + 候选/选定部门） */
  let detailRequest = 0;
  async function openDetail(row: TeamJoinApplication) {
    const request = ++detailRequest;
    detailVisible.value = true;
    detailLoading.value = true;
    detailData.value = null;
    try {
      const { code, data } = await getTeamJoinApplication(row.id);
      if (request !== detailRequest || !detailVisible.value) return;
      if (code !== 0 || data?.id !== row.id || data.cycleId !== cycleId)
        throw Error();
      detailData.value = data;
    } catch (error: unknown) {
      if (request !== detailRequest || !detailVisible.value) return;
      message(bizErrorMessage(error, "加载申请详情失败"), {
        type: "error"
      });
    } finally {
      if (request === detailRequest) detailLoading.value = false;
    }
  }

  function refreshAfterWrite(row: TeamJoinApplication) {
    void onSearch();
    if (detailVisible.value && detailData.value?.id === row.id)
      void openDetail(row);
  }

  /** 标 gate（dialog 选考核项 + 结果 + 完成日；幂等；末次 8 通用全过 + 贡献值≥5 自动推进） */
  function openGateDialog(row: TeamJoinApplication) {
    addDialog({
      title: `标记考核 · ${rowSubject(row)}`,
      width: "600px",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: {
          gateCode: "",
          passed: true,
          completionDate: "",
          extendedUntil: ""
        } as GateFormModel
      },
      contentRenderer: () => h(GateForm, { ref: gateFormRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const curData = options.props.formInline as GateFormModel;
        gateFormRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            await markGate(row.id, {
              gateCode: curData.gateCode,
              passed: curData.passed,
              completionDate: curData.completionDate,
              ...(curData.extendedUntil
                ? { extendedUntil: curData.extendedUntil }
                : {})
            });
            message("已标记", { type: "success" });
            done();
            refreshAfterWrite(row);
          } catch (error: any) {
            message(bizErrorMessage(error, "标记失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  /** 综合评估（pending_evaluation；通过→待入队 / 淘汰→未通过；note 淘汰必填） */
  function handleEvaluate(row: TeamJoinApplication, approved: boolean) {
    const title = approved ? "评定通过" : "评定淘汰";
    ElMessageBox.prompt(
      approved
        ? `确定评定通过「${rowSubject(row)}」吗？通过后待入队。可填写备注（可空）。`
        : `确定淘汰「${rowSubject(row)}」吗？请填写淘汰理由（必填）。`,
      title,
      {
        confirmButtonText: `确定${title}`,
        cancelButtonText: "返回",
        type: approved ? "info" : "warning",
        inputType: "textarea",
        inputPlaceholder: approved
          ? "评估备注（可空；≤ 500）"
          : "淘汰理由（必填；≤ 500）",
        inputValidator: (val: string) => {
          if (!approved && (!val || !val.trim())) return "淘汰理由为必填项";
          if (val && val.length > 500) return "不能超过 500 字";
          return true;
        }
      }
    )
      .then(async ({ value }) => {
        try {
          const result = await evaluateTeamJoinApplication(row.id, {
            approved,
            expectedUpdatedAt: row.updatedAt,
            ...(value ? { note: value } : {})
          });
          if (
            result.code !== 0 ||
            result.data?.id !== row.id ||
            result.data.cycleId !== cycleId
          )
            throw Error();
          message(approved ? "已评定通过" : "已淘汰", { type: "success" });
          refreshAfterWrite(row);
        } catch (error: any) {
          message(bizErrorMessage(error, `${title}失败`), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  function openWithdrawEvaluation(
    row: TeamJoinApplication,
    openOrganizationIds: string[],
    maxTargetOrgs: number
  ) {
    const form: WithdrawFormModel = {
      reason: "",
      replaceTargets: false,
      targetOrganizationIds: []
    };
    addDialog({
      title: `撤回评定 · ${rowSubject(row)}`,
      width: "600px",
      closeOnClickModal: false,
      sureBtnLoading: true,
      contentRenderer: () =>
        h(WithdrawForm, {
          ref: withdrawFormRef,
          formInline: form,
          canReadOrganizations,
          openOrganizationIds,
          maxTargetOrgs
        }),
      beforeSure: (done, { closeLoading }) => {
        withdrawFormRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            await withdrawTeamJoinEvaluation(row.id, {
              expectedUpdatedAt: row.updatedAt,
              reason: form.reason.trim(),
              ...(form.replaceTargets
                ? { targetOrganizationIds: form.targetOrganizationIds }
                : {})
            });
            message("已撤回评定，请核对后重新评定", { type: "success" });
            done();
            refreshAfterWrite(row);
          } catch (error: any) {
            message(teamJoinBizErrorMessage(error, "撤回评定失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  /** 一键入队（approved；从候选部门选定单一 org → 设部门 + level-1 → joined） */
  async function openJoinDialog(row: TeamJoinApplication) {
    // 候选部门 id → 名称（解析失败退化为 id）
    let orgOptions = row.targetOrganizationIds.map(id => ({
      label: id,
      value: id
    }));
    if (canReadOrganizations)
      try {
        const { code, data } = await getOrganizations({
          status: "ACTIVE",
          pageSize: 100
        });
        if (code === 0) {
          const nameMap = new Map(data.items.map(o => [o.id, o.name]));
          orgOptions = row.targetOrganizationIds.map(id => ({
            label: nameMap.get(id) ?? id,
            value: id
          }));
        }
      } catch {
        // 无 org 读权限 / 不可达 → 保持 id 退化展示
      }
    addDialog({
      title: `办理入队 · ${rowSubject(row)}`,
      width: "600px",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: {
          organizationId: row.selectedOrganizationId ?? ""
        } as JoinFormModel,
        orgOptions
      },
      contentRenderer: () => h(JoinForm, { ref: joinFormRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const curData = options.props.formInline as JoinFormModel;
        joinFormRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            const result = await joinTeam(row.id, {
              organizationId: curData.organizationId,
              expectedUpdatedAt: row.updatedAt
            });
            if (
              result.code !== 0 ||
              result.data?.id !== row.id ||
              result.data.cycleId !== cycleId ||
              result.data.statusCode !== "joined"
            )
              throw Error();
            message("入队成功", { type: "success" });
            done();
            refreshAfterWrite(row);
          } catch (error: any) {
            // 26031（入队日无有效保险）等入队域码要说清「查的是入队当天」
            message(teamJoinBizErrorMessage(error, "入队失败"), {
              type: "error",
              duration: 8000
            });
            closeLoading();
          }
        });
      }
    });
  }

  /** 已入队 → 跳队员作战室查看该 Member */
  function goMember(row: TeamJoinApplication) {
    if (row.memberId) {
      router.push(`/srvf/members-domain/members/${row.memberId}`);
    }
  }

  return {
    canRead,
    loading,
    statusFilter,
    statusOptions,
    columns,
    dataList,
    pagination,
    statusMeta,
    detailVisible,
    detailLoading,
    detailData,
    onSearch,
    onFilterChange,
    canDoGate,
    canDoEvaluate,
    canDoJoin,
    canWithdrawEvaluation,
    openWithdrawEvaluation,
    openDetail,
    openGateDialog,
    handleEvaluate,
    openJoinDialog,
    goMember,
    handleSizeChange,
    handleCurrentChange
  };
}
