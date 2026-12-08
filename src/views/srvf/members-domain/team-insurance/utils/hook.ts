import { bizErrorMessage } from "@/api/srvf-error";
import { h, ref, reactive } from "vue";
import dayjs from "dayjs";
import type { PaginationProps } from "@pureadmin/table";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { formatVisibleMember } from "@/srvf-kit/utils/member-label";
import { getMembers } from "@/api/srvf-member";
import PolicyForm, { type PolicyFormModel } from "../policy-form.vue";
import AddMemberForm, { type AddMemberFormModel } from "../add-member-form.vue";
import {
  getTeamInsurancePolicies,
  createTeamInsurancePolicy,
  updateTeamInsurancePolicy,
  deleteTeamInsurancePolicy,
  getCoverageMembers,
  addCoverageMember,
  addAllActiveCoverage,
  removeCoverageMember,
  type TeamInsurancePolicy,
  type CoverageMember
} from "@/api/srvf-team-insurance";

type MemberOption = { label: string; value: string };

export function coverageName(row: CoverageMember): string {
  const name =
    row.memberRealName === undefined
      ? row.memberDisplayName
      : row.memberRealName;
  return name?.trim() ? name : "";
}

export function useTeamInsurancePolicies() {
  const canRead = hasPerms("team-insurance-policy.read.record");
  const canCreate = hasPerms("team-insurance-policy.create.record");
  const canUpdate = hasPerms("team-insurance-policy.update.record");
  const canDelete = hasPerms("team-insurance-policy.delete.record");
  const canAddMember = hasPerms("team-insurance-policy.add.member");
  const canRemoveMember = hasPerms("team-insurance-policy.remove.member");
  const canReadMember = hasPerms("member.read.record");

  const dataList = ref<TeamInsurancePolicy[]>([]);
  const loading = ref(false);
  const formRef = ref();
  const pagination = reactive<PaginationProps>({
    total: 0,
    pageSize: 10,
    currentPage: 1,
    background: true
  });

  /* ----------------------------- 覆盖名单 drawer ----------------------------- */
  const coverageVisible = ref(false);
  const coveragePolicy = ref<TeamInsurancePolicy | null>(null);
  const coverageList = ref<CoverageMember[]>([]);
  const coverageLoading = ref(false);
  const coverageError = ref("");
  let coverageRequest = 0;
  let addingSingle = false;
  let addingAll = false;
  const coveragePagination = reactive<PaginationProps>({
    total: 0,
    pageSize: 10,
    currentPage: 1,
    background: true
  });
  const memberOptions = ref<MemberOption[]>([]);
  let memberOptionsResolved = false;

  const columns: TableColumnList = [
    {
      label: "保单号",
      align: "left",
      prop: "policyNumber",
      minWidth: 160,
      slot: "policyNumber"
    },
    { label: "保险公司", align: "left", prop: "insurerName", minWidth: 160 },
    {
      label: "起保日",
      align: "left",
      prop: "coverageStart",
      minWidth: 120,
      formatter: ({ coverageStart }) =>
        coverageStart ? dayjs(coverageStart).format("YYYY-MM-DD") : "—"
    },
    {
      label: "到期日",
      align: "left",
      prop: "coverageEnd",
      minWidth: 120,
      formatter: ({ coverageEnd }) =>
        coverageEnd ? dayjs(coverageEnd).format("YYYY-MM-DD") : "—"
    },
    {
      label: "备注",
      align: "left",
      prop: "note",
      minWidth: 160,
      formatter: ({ note }) => note ?? "—"
    },
    {
      label: "操作",
      fixed: "right",
      width: 130,
      slot: "operation",
      hide: !canUpdate && !canDelete
    }
  ];

  async function onSearch() {
    if (!canRead) {
      dataList.value = [];
      return;
    }
    loading.value = true;
    try {
      const {
        code,
        data,
        message: reason
      } = await getTeamInsurancePolicies({
        page: pagination.currentPage,
        pageSize: pagination.pageSize
      });
      if (code === 0) {
        dataList.value = data.items;
        pagination.total = data.total;
        pagination.pageSize = data.pageSize;
        pagination.currentPage = data.page;
      } else {
        message(reason || "加载队保单失败", { type: "error" });
      }
    } catch (error: any) {
      message(bizErrorMessage(error, "加载队保单失败"), {
        type: "error"
      });
    } finally {
      loading.value = false;
    }
  }

  function handleSizeChange(val: number) {
    pagination.pageSize = val;
    onSearch();
  }
  function handleCurrentChange(val: number) {
    pagination.currentPage = val;
    onSearch();
  }

  /** 新建 / 编辑队保单 */
  function openDialog(title: "新建" | "编辑", row?: TeamInsurancePolicy) {
    const isEdit = title === "编辑";
    addDialog({
      title: `${title}队保单`,
      width: "600px",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: {
          isEdit,
          insurerName: row?.insurerName ?? "",
          policyNumber: row?.policyNumber ?? "",
          coverageStart: row?.coverageStart
            ? dayjs(row.coverageStart).format("YYYY-MM-DD")
            : "",
          coverageEnd: row?.coverageEnd
            ? dayjs(row.coverageEnd).format("YYYY-MM-DD")
            : "",
          note: row?.note ?? ""
        } as PolicyFormModel
      },
      contentRenderer: () => h(PolicyForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const curData = options.props.formInline as PolicyFormModel;
        formRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          const payload = {
            insurerName: curData.insurerName,
            policyNumber: curData.policyNumber,
            coverageStart: curData.coverageStart,
            coverageEnd: curData.coverageEnd,
            note: curData.note
          };
          try {
            if (isEdit && row) {
              await updateTeamInsurancePolicy(row.id, payload);
              message("修改成功", { type: "success" });
            } else {
              await createTeamInsurancePolicy(payload);
              message("新建成功", { type: "success" });
            }
            done();
            onSearch();
          } catch (error: any) {
            message(bizErrorMessage(error, "保存失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  function handleDelete(row: TeamInsurancePolicy) {
    ElMessageBox.confirm(
      `确定删除队保单「${row.insurerName} · ${row.policyNumber}」吗？覆盖名单不级联删除。`,
      "删除队保单",
      {
        confirmButtonText: "确定删除",
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await deleteTeamInsurancePolicy(row.id);
          message("删除成功", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, "删除失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /* ----------------------------- 覆盖名单操作 ----------------------------- */

  async function coverageSearch() {
    const policy = coveragePolicy.value;
    if (!policy) return;
    const request = ++coverageRequest;
    coverageLoading.value = true;
    try {
      const {
        code,
        data,
        message: reason
      } = await getCoverageMembers(policy.id, {
        page: coveragePagination.currentPage,
        pageSize: coveragePagination.pageSize
      });
      if (request !== coverageRequest) return;
      if (code === 0 && Array.isArray(data?.items)) {
        coverageError.value = "";
        coverageList.value = data.items;
        coveragePagination.total = data.total;
        coveragePagination.pageSize = data.pageSize;
        coveragePagination.currentPage = data.page;
      } else {
        coverageError.value = reason || "加载覆盖名单失败";
      }
    } catch (error) {
      if (request === coverageRequest) {
        coverageError.value = bizErrorMessage(error, "加载覆盖名单失败");
      }
    } finally {
      if (request === coverageRequest) coverageLoading.value = false;
    }
  }

  function coverageSizeChange(val: number) {
    coveragePagination.pageSize = val;
    coverageSearch();
  }
  function coverageCurrentChange(val: number) {
    coveragePagination.currentPage = val;
    coverageSearch();
  }

  /** 打开某保单的覆盖名单 drawer */
  function openCoverage(row: TeamInsurancePolicy) {
    coveragePolicy.value = row;
    coverageVisible.value = true;
    coveragePagination.currentPage = 1;
    coveragePagination.total = 0;
    coverageError.value = "";
    coverageList.value = [];
    coverageSearch();
  }

  /** 复用现有单加选择器；不为覆盖名单额外查人。 */
  async function ensureMemberOptions() {
    if (memberOptionsResolved) return true;
    const {
      code,
      data,
      message: reason
    } = await getMembers({
      status: "ACTIVE",
      pageSize: 100
    });
    if (code !== 0 || !Array.isArray(data?.items)) {
      message(reason || "加载可选队员失败", { type: "error" });
      return false;
    }
    memberOptions.value = data.items.map(m => ({
      label: formatVisibleMember(m),
      value: m.id
    }));
    memberOptionsResolved = true;
    return true;
  }

  /** 单加队员(弹队员选择) */
  async function handleAddMember() {
    const policy = coveragePolicy.value;
    if (
      !policy ||
      !canAddMember ||
      coverageLoading.value ||
      coverageError.value ||
      addingSingle
    )
      return;
    if (!canReadMember) {
      message("没有查看可选队员的权限，无法单加", { type: "error" });
      return;
    }
    addingSingle = true;
    try {
      if (!(await ensureMemberOptions())) return;
    } catch (error) {
      message(bizErrorMessage(error, "加载可选队员失败"), { type: "error" });
      return;
    } finally {
      addingSingle = false;
    }
    if (!coverageVisible.value || coveragePolicy.value !== policy) return;
    addDialog({
      title: "覆盖名单 · 单加队员",
      width: "600px",
      draggable: true,
      fullscreen: deviceDetection(),
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: { memberId: "" } as AddMemberFormModel,
        memberOptions: memberOptions.value
      },
      contentRenderer: () => h(AddMemberForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const curData = options.props.formInline as AddMemberFormModel;
        formRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            const { code, message: reason } = await addCoverageMember(
              policy.id,
              curData.memberId
            );
            if (code !== 0) {
              message(reason || "加入失败", { type: "error" });
              closeLoading();
              return;
            }
            message("已加入名单", { type: "success" });
            done();
            coverageSearch();
          } catch (error: any) {
            message(bizErrorMessage(error, "加入失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  /** 全体在册一键加(仅 ACTIVE,幂等) */
  async function handleAddAll() {
    const policy = coveragePolicy.value;
    if (
      !policy ||
      !canAddMember ||
      coverageLoading.value ||
      coverageError.value ||
      addingAll
    )
      return;
    addingAll = true;
    try {
      try {
        await ElMessageBox.confirm(
          `将全队在册且未删除的队员加入「${policy.insurerName} · ${policy.policyNumber}」的覆盖名单，不限于当前页；已在名单的队员会跳过。`,
          "确认全体在册一键加",
          {
            confirmButtonText: "确认批量加入",
            cancelButtonText: "取消",
            type: "warning"
          }
        );
      } catch {
        return;
      }
      const {
        code,
        data,
        message: reason
      } = await addAllActiveCoverage(policy.id);
      if (code !== 0) {
        message(reason || "批量加入失败", { type: "error" });
        return;
      }
      if (Number.isSafeInteger(data?.addedCount) && data.addedCount >= 0) {
        message(`本次加入 ${data.addedCount} 人`, { type: "success" });
      } else {
        message("无法确认本次加入人数，请核对覆盖名单", { type: "warning" });
      }
      coverageSearch();
    } catch (error) {
      message(bizErrorMessage(error, "批量加入失败"), { type: "error" });
    } finally {
      addingAll = false;
    }
  }

  /** 移除覆盖队员 */
  function handleRemoveMember(row: CoverageMember) {
    const policy = coveragePolicy.value;
    if (!policy) return;
    const target =
      [coverageName(row), row.memberNo?.trim() ? row.memberNo : ""]
        .filter(Boolean)
        .join(" · ") || "姓名和编号不可用";
    ElMessageBox.confirm(`确定从覆盖名单移除「${target}」吗？`, "移除覆盖", {
      confirmButtonText: "确定移除",
      cancelButtonText: "取消",
      type: "warning"
    })
      .then(async () => {
        try {
          const { code, message: reason } = await removeCoverageMember(
            policy.id,
            row.memberId
          );
          if (code !== 0) {
            message(reason || "移除失败", { type: "error" });
            return;
          }
          message("已移除", { type: "success" });
          coverageSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, "移除失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  return {
    canRead,
    canCreate,
    canUpdate,
    canDelete,
    canAddMember,
    canRemoveMember,
    canReadMember,
    loading,
    columns,
    dataList,
    pagination,
    onSearch,
    openDialog,
    handleDelete,
    openCoverage,
    handleSizeChange,
    handleCurrentChange,
    // 覆盖名单 drawer
    coverageVisible,
    coveragePolicy,
    coverageList,
    coverageLoading,
    coverageError,
    coveragePagination,
    coverageSearch,
    coverageSizeChange,
    coverageCurrentChange,
    handleAddMember,
    handleAddAll,
    handleRemoveMember
  };
}
