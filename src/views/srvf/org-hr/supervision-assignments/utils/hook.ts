import { bizErrorMessage } from "@/api/srvf-error";
import dayjs from "dayjs";
import { h, ref } from "vue";
import { useRouter } from "vue-router";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { useSrvfList } from "@/srvf-kit";
import { formatVisibleMember } from "@/srvf-kit/utils/member-label";
import { getMemberOptions } from "@/api/srvf-position-assignment";
import { getOrgOptions, type OrgOptionItem } from "@/api/srvf-organization";
import { resolveLabels } from "@/api/srvf-meta";
import {
  getSupervisionAssignmentsPage,
  createSupervisionAssignment,
  revokeSupervisionAssignment,
  previewSupervisionCoverage,
  SCOPE_MODE_LABEL,
  SUPERVISION_STATUS_LABEL,
  SUPERVISION_STATUS_TAG,
  type SupervisionAssignmentItem,
  type SupervisionScopeMode,
  type SupervisionStatus,
  type SupervisionListQuery
} from "@/api/srvf-supervision";
import type { MemberOptionItem } from "@/api/srvf-position-assignment";
import SupervisionForm, { type SupervisionFormModel } from "../form.vue";

/**
 * 督导（分管）总表：跨组织跨队员横扫，与职务正交（不要求分管人持职务）。
 * `coverage-preview` 是展示型预演，不是校验型预检——直接建，无二段式阻塞流程。
 */
export function useSupervisionAssignments() {
  const router = useRouter();
  const canRead = hasPerms("supervision-assignment.read.record");
  const canReadMember = hasPerms("member.read.record");
  const canCreate = hasPerms("supervision-assignment.create.record");
  const canRevoke = hasPerms("supervision-assignment.revoke.record");

  const scopeModeFilter = ref<"" | SupervisionScopeMode>("");
  const statusFilter = ref<"" | SupervisionStatus>("ACTIVE");
  const keyword = ref("");
  const formRef = ref();
  const preparingForm = ref(false);
  const {
    dataList,
    loading,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<SupervisionAssignmentItem, SupervisionListQuery>({
    fetch: getSupervisionAssignmentsPage,
    buildParams: () => ({
      expand: "supervisor,organization",
      ...(scopeModeFilter.value ? { scopeMode: scopeModeFilter.value } : {}),
      ...(statusFilter.value ? { status: statusFilter.value } : {}),
      ...(keyword.value.trim() ? { q: keyword.value.trim() } : {})
    }),
    errorMessage: "加载分管总表失败",
    canRead
  });

  const scopeModeOptions = [
    { value: "", label: "全部覆盖范围" },
    ...Object.keys(SCOPE_MODE_LABEL).map(code => ({
      value: code,
      label: SCOPE_MODE_LABEL[code]
    }))
  ];
  const statusOptions = [
    { value: "", label: "全部（含历史）" },
    ...Object.keys(SUPERVISION_STATUS_LABEL).map(code => ({
      value: code,
      label: SUPERVISION_STATUS_LABEL[code]
    }))
  ];

  const memberOptions = ref<MemberOptionItem[]>([]);
  const orgOptions = ref<OrgOptionItem[]>([]);
  let formOptionsResolved = false;
  async function ensureFormOptions() {
    if (formOptionsResolved) return;
    const [members, organizations] = await Promise.allSettled([
      getMemberOptions({ limit: 100 }),
      getOrgOptions({ limit: 100 })
    ]);
    const hasMembers =
      members.status === "fulfilled" && members.value.code === 0;
    const hasOrganizations =
      organizations.status === "fulfilled" && organizations.value.code === 0;
    if (hasMembers) memberOptions.value = members.value.data.items;
    if (hasOrganizations) orgOptions.value = organizations.value.data.items;
    formOptionsResolved = hasMembers && hasOrganizations;
  }

  const columns: TableColumnList = [
    {
      label: "分管人",
      prop: "supervisor",
      minWidth: 178,
      align: "left",
      slot: "supervisor"
    },
    {
      label: "分管组织",
      prop: "organization",
      minWidth: 180,
      align: "left",
      formatter: (row: SupervisionAssignmentItem) => rowOrg(row)
    },
    { label: "覆盖范围", prop: "scopeMode", minWidth: 110, slot: "scopeMode" },
    { label: "状态", prop: "status", minWidth: 90, slot: "status" },
    {
      label: "起始",
      prop: "startedAt",
      minWidth: 122,
      align: "left",
      formatter: ({ startedAt }) =>
        startedAt ? dayjs(startedAt).format("YYYY-MM-DD") : "—"
    },
    {
      label: "结束",
      prop: "endedAt",
      minWidth: 122,
      align: "left",
      formatter: ({ endedAt }) =>
        endedAt ? dayjs(endedAt).format("YYYY-MM-DD") : "—"
    },
    ...((canCreate && canReadMember) || canRevoke
      ? [
          {
            label: "操作",
            fixed: "right" as const,
            width: 120,
            slot: "operation"
          }
        ]
      : [])
  ];

  function scopeModeLabel(code: string) {
    return SCOPE_MODE_LABEL[code] ?? code;
  }
  function statusMeta(code: string) {
    return {
      text: SUPERVISION_STATUS_LABEL[code] ?? code,
      type: SUPERVISION_STATUS_TAG[code] ?? ("info" as const)
    };
  }

  /** 新建：coverage-preview 是展示型,写回同一份 options.props,不阻塞提交。 */
  async function openCreateDialog(row?: SupervisionAssignmentItem) {
    if (!canCreate || preparingForm.value) return;
    preparingForm.value = true;
    let supervisor: MemberOptionItem | undefined;
    try {
      await ensureFormOptions();
      if (row) {
        supervisor = memberOptions.value.find(
          option => option.id === row.supervisorMemberId
        );
        if (!supervisor && row.supervisor?.memberNo) {
          const result = await getMemberOptions({
            q: row.supervisor.memberNo,
            limit: 20
          });
          if (result.code === 0) {
            supervisor = result.data.items.find(
              option => option.id === row.supervisorMemberId
            );
          }
        }
        if (!supervisor) {
          message("当前无法选择这位分管人。请重新核对后再试。", {
            type: "warning"
          });
          return;
        }
      }
    } catch {
      message("暂时无法读取分管人选项，请重试。", { type: "warning" });
      return;
    } finally {
      preparingForm.value = false;
    }
    const initial: SupervisionFormModel = {
      supervisorMemberId: supervisor?.id ?? "",
      organizationId: "",
      scopeMode: "TREE",
      startedAt: dayjs().format("YYYY-MM-DD"),
      endedAt: "",
      note: ""
    };
    let coverageRequest = 0;
    async function refreshCoveragePreview(options: any) {
      const request = ++coverageRequest;
      const cur = options.props.formInline as SupervisionFormModel;
      options.props.coveragePreview = null;
      options.props.coverageLoading = !!cur.organizationId;
      if (!cur.organizationId) return;
      try {
        const { code, data } = await previewSupervisionCoverage({
          organizationId: cur.organizationId,
          scopeMode: cur.scopeMode
        });
        if (request !== coverageRequest || code !== 0) return;
        const ids = data.expandedOrganizationIds;
        if (!ids.length) {
          options.props.coveragePreview = [];
          return;
        }
        const res = await resolveLabels({
          refs: ids.map(id => ({ type: "organization" as const, id }))
        });
        if (request === coverageRequest && res.code === 0) {
          options.props.coveragePreview = ids.map(
            id => res.data.organization?.[id]?.label ?? "组织名称不可见"
          );
        }
      } catch {
        // 范围预览失败不阻塞办理，先保留表单中已选的范围。
      } finally {
        if (request === coverageRequest) options.props.coverageLoading = false;
      }
    }
    addDialog({
      title: "新建分管",
      width: "800px",
      top: "5vh",
      class: "srvf-form-dialog",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: initial,
        memberOptions:
          supervisor &&
          !memberOptions.value.some(option => option.id === supervisor.id)
            ? [supervisor, ...memberOptions.value]
            : memberOptions.value,
        orgOptions: orgOptions.value,
        coveragePreview: null,
        coverageLoading: false
      },
      contentRenderer: ({ options }) =>
        h(SupervisionForm, {
          ref: formRef,
          onPreviewCoverage: () => refreshCoveragePreview(options)
        }),
      beforeSure: (done, { options, closeLoading }) => {
        const curData = options.props.formInline as SupervisionFormModel;
        formRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          try {
            await createSupervisionAssignment({
              supervisorMemberId: curData.supervisorMemberId,
              organizationId: curData.organizationId,
              scopeMode: curData.scopeMode,
              startedAt: curData.startedAt,
              ...(curData.endedAt ? { endedAt: curData.endedAt } : {}),
              ...(curData.note ? { note: curData.note } : {})
            });
            message("新建成功", { type: "success" });
            done();
            onSearch();
          } catch (error: any) {
            message(bizErrorMessage(error, "新建失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  function rowSubject(row: SupervisionAssignmentItem) {
    return row.supervisor
      ? formatVisibleMember({
          nickname: row.supervisor.displayName,
          memberNo: row.supervisor.memberNo
        })
      : "分管人资料不可见";
  }
  function rowOrg(row: SupervisionAssignmentItem) {
    return row.organization?.name || "组织资料不可见";
  }

  function handleRevoke(row: SupervisionAssignmentItem) {
    ElMessageBox.confirm(
      `确定撤销「${rowSubject(row)}」对「${rowOrg(row)}」（${scopeModeLabel(row.scopeMode)}）的分管吗？`,
      "撤销分管",
      {
        confirmButtonText: "确定撤销",
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await revokeSupervisionAssignment(row.id);
          message("撤销成功", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, "撤销失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  function goMember(row: SupervisionAssignmentItem) {
    if (!canReadMember || !row.supervisor) return;
    router.push(`/srvf/members-domain/members/${row.supervisorMemberId}`);
  }

  return {
    canRead,
    canReadMember,
    preparingForm,
    canCreate,
    canRevoke,
    loading,
    scopeModeFilter,
    scopeModeOptions,
    statusFilter,
    statusOptions,
    keyword,
    columns,
    dataList,
    pagination,
    scopeModeLabel,
    statusMeta,
    onSearch,
    onFilterChange,
    openCreateDialog,
    handleRevoke,
    rowSubject,
    goMember,
    handleSizeChange,
    handleCurrentChange
  };
}
