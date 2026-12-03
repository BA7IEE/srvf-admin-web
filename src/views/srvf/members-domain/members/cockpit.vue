<script setup lang="ts">
import {
  formatVisibleMember,
  visibleMemberName
} from "@/srvf-kit/utils/member-label";
import { bizErrorMessage } from "@/api/srvf-error";
import { ref, computed, onMounted, nextTick, watch, h } from "vue";
import { useRoute, useRouter } from "vue-router";
import { memberListName, memberListQuery } from "./utils/list-context";
import dayjs from "dayjs";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { useMediaQuery } from "@vueuse/core";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { PureTableBar } from "@/components/RePureTableBar";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import { SrvfStatusTag, SrvfDetailShell, SrvfPermEmpty } from "@/srvf-kit";
import GrantWizard from "@/views/srvf/components/grant-wizard.vue";
import {
  MEMBERSHIP_STATUS_LABEL,
  MEMBERSHIP_STATUS_TAG,
  ASSIGNMENT_STATUS_LABEL,
  ASSIGNMENT_STATUS_TAG
} from "@/api/srvf-labels";
import {
  getMember,
  getMemberOffboardImpact,
  offboardBlockingReasonText,
  offboardMember,
  memberOffboardBizErrorMessage,
  type MemberOffboardImpact,
  grantMemberAccount,
  bindMemberAccount,
  unbindMemberAccount,
  reopenMemberAccount,
  updateMemberAccountStatus,
  type MemberItem
} from "@/api/srvf-member";
import { getUserAccount } from "@/api/srvf-user";
import AccountBindForm, {
  type AccountBindFormModel
} from "./account-bind-form.vue";
import { useCertificates } from "../certificates/utils/hook";
import { useMemberInsurances } from "../insurances/utils/hook";
import { useEmergencyContacts } from "../emergency-contacts/utils/hook";
import { useMemberMemberships } from "../memberships/utils/hook";
import { useMemberPositionAssignments } from "../position-assignments/utils/hook";
import { useMemberSupervisionScope } from "../supervision-scope/utils/hook";
import { useMemberProfile } from "../profile/utils/hook";
import {
  useMemberRegistrations,
  useMemberAttendanceRecords,
  useMemberContribution
} from "../participation/utils/hook";

import Delete from "~icons/ep/delete";
import EditPen from "~icons/ep/edit-pen";
import AddFill from "~icons/ri/add-circle-line";

defineOptions({
  name: "SrvfMemberCockpit"
});

/** 实体 id 来自路由参数（该路由不入 keepAlive → 每次进来重新挂载，setup 取一次即可靠） */
const route = useRoute();
const router = useRouter();
const memberId = route.params.id as string;
const narrow = useMediaQuery("(max-width: 640px)");

/** 共享字典：队员等级 member_grade code → 中文（证书 tab 的 cert_status 由 useCertificates 预热同一 store） */
const dict = useSrvfDictStoreHook();
dict.ensureTypes(["member_grade"]);

type CockpitSection =
  | "certificates"
  | "insurances"
  | "emergency-contacts"
  | "memberships"
  | "position-assignments"
  | "supervision-scope"
  | "profile"
  | "account"
  | "registrations-history"
  | "attendance-records"
  | "contribution";
type CockpitTab =
  | "overview"
  | "organization"
  | "qualifications"
  | "activities"
  | "account";

const cockpitSections: Record<CockpitSection, CockpitTab> = {
  profile: "overview",
  "emergency-contacts": "overview",
  memberships: "organization",
  "position-assignments": "organization",
  "supervision-scope": "organization",
  certificates: "qualifications",
  insurances: "qualifications",
  contribution: "activities",
  "registrations-history": "activities",
  "attendance-records": "activities",
  account: "account"
};

const linkedSection = computed(() => {
  const tab = route.query.tab;
  return typeof tab === "string" && Object.hasOwn(cockpitSections, tab)
    ? (tab as CockpitSection)
    : undefined;
});
const activeTab = ref<CockpitTab>(
  linkedSection.value ? cockpitSections[linkedSection.value] : "overview"
);
const qualificationPanel = ref<string[]>([]);

async function openSection(section: CockpitSection) {
  activeTab.value = cockpitSections[section];
  await nextTick();
  requestAnimationFrame(() => {
    if (activeTab.value !== cockpitSections[section]) return;
    document.getElementById(`member-section-${section}`)?.focus();
  });
}

const { membershipListSource, selectedMembershipId } =
  router.options.history.state;

function returnFromCockpit() {
  const { back: previousRoute, memberListSource } =
    router.options.history.state;
  if (membershipListSource !== true) {
    if (
      typeof previousRoute === "string" &&
      previousRoute === memberListSource &&
      router.resolve(previousRoute).name === memberListName
    ) {
      router.back();
      return;
    }
    return router.push({
      name: memberListName,
      query: memberListQuery(route.query)
    });
  }
  if (
    typeof previousRoute === "string" &&
    router.resolve(previousRoute).name === "SrvfMemberships"
  ) {
    router.back();
    return;
  }
  return router.push({ name: "SrvfMemberships" });
}

function membershipRowClass({ row }: { row: { id: string } }) {
  return row.id === selectedMembershipId ? "selected-membership-row" : "";
}

/* ----------------------------- 头部：队员基本信息 ----------------------------- */
const detail = ref<MemberItem | null>(null);
const detailLoading = ref(false);

/** 授权向导（任一授权类写码即可见;向导内部再按场景细分门控） */
const grantWizardVisible = ref(false);
const canOpenGrantWizard =
  hasPerms("position-assignment.create.record") ||
  hasPerms("role-binding.create.record") ||
  hasPerms("rbac.user-role.create");

/** 拉队员详情（GET /members/{id}，rbac member.read.record；404 / 无权 → 头部退化为空态提示） */
async function fetchDetail() {
  detailLoading.value = true;
  try {
    const { code, data } = await getMember(memberId);
    if (code === 0) detail.value = data;
  } catch (error: any) {
    message(bizErrorMessage(error, "加载队员详情失败"), {
      type: "error"
    });
  } finally {
    detailLoading.value = false;
  }
  fetchLinkedAccountDetail();
}

/**
 * 已开通账号时补拉「最近登录」（GET /users/{id}，rbac user.read.account——与队员管理不同码族，
 * 无权限时静默保持空，账号 tab 退化为不显示该行）。
 * 契约未暴露手机号 / 微信绑定状态字段（仅 app/v1/me/* 自助端点有，属账号本人视角），故只做最近登录。
 */
const linkedAccountLastLoginAt = ref<string | null>(null);
async function fetchLinkedAccountDetail() {
  linkedAccountLastLoginAt.value = null;
  if (!detail.value?.userId) return;
  try {
    const { code, data } = await getUserAccount(detail.value.userId);
    if (code === 0) linkedAccountLastLoginAt.value = data.lastLoginAt;
  } catch {
    // 无 user.read.account 权限 / 后端不可达 → 静默保持空
  }
}

/* --------------- Tab：账号（队员账号闭环；字段随 fetchDetail 一并到手，无需单独 GET） --------------- */
/** 开号/退号重开码（绑 ops-admin，与本页其余按钮的 biz-admin 归属不同，单独判显隐） */
const canGrantAccount = hasPerms("member.grant.account");
/** 绑定/解绑码（同上绑 ops-admin） */
const canBindAccount = hasPerms("member.bind.account");
/** 启停关联账号码（复用既有用户管理码） */
const canUpdateAccountStatus = hasPerms("user.update.status");
/** 「查看授权」跳转目标（角色绑定页）的读码——与角色绑定页 canRead 同码，保证跳过去看得到东西 */
const canViewAccountAuthz = hasPerms("role-binding.read.record");
/** 当前账号状态下是否有任一可用操作（启停码只在已开通时才算数，启停码与开号码不总是同归属） */
const canManageAccountInCurrentState = computed(
  () =>
    canGrantAccount ||
    canBindAccount ||
    (!!detail.value?.hasAccount && canUpdateAccountStatus)
);

const accountFormRef = ref();

async function copyAccountId() {
  const accountId = detail.value?.userId;
  if (!accountId) return;
  try {
    await navigator.clipboard.writeText(accountId);
    message("已复制账号标识", { type: "success" });
  } catch {
    message("无法复制账号标识，请检查浏览器剪贴板权限", { type: "warning" });
  }
}

function handleAccountCommand(command: "toggle" | "reopen" | "unbind") {
  if (command === "toggle") handleToggleAccountStatus();
  if (command === "reopen") handleReopenAccount();
  if (command === "unbind") handleUnbindAccount();
}

/** 开通账号 / 退号重开共用的手机号输入弹窗（11 位手机号校验规则、错误文案统一在此维护） */
function promptForPhone(title: string, tip: string): Promise<string | null> {
  return ElMessageBox.prompt(tip, title, {
    confirmButtonText: "确定",
    cancelButtonText: "取消",
    inputPlaceholder: "如 13800001234",
    inputPattern: /^1[3-9]\d{9}$/,
    inputErrorMessage: "请输入11位手机号"
  })
    .then(({ value }) => value)
    .catch(() => null);
}

/** 开通账号（prompt 输入手机号；后端建 User 绑手机验证码登录，不设密码） */
async function handleGrantAccount() {
  const phone = await promptForPhone(
    "开通账号",
    "为该队员开通登录账号（手机验证码登录，不设密码），请输入手机号："
  );
  if (!phone) return;
  try {
    const { data } = await grantMemberAccount(memberId, phone);
    message(`开通成功，登录用户名：${data.username}`, { type: "success" });
    fetchDetail();
  } catch (error: any) {
    message(bizErrorMessage(error, "开通失败"), { type: "error" });
  }
}

/** 绑定既有悬空账号（弹窗内自带远程搜索，已绑定他人的账号由后端拒绝） */
function openBindAccountDialog() {
  addDialog({
    title: "绑定既有账号",
    width: "32%",
    draggable: true,
    fullscreen: deviceDetection(),
    closeOnClickModal: false,
    sureBtnLoading: true,
    props: {
      formInline: { userId: "" } as AccountBindFormModel
    },
    contentRenderer: () => h(AccountBindForm, { ref: accountFormRef }),
    beforeSure: (done, { options, closeLoading }) => {
      const cur = options.props.formInline as AccountBindFormModel;
      if (!cur.userId) {
        message("请选择要绑定的账号", { type: "warning" });
        closeLoading();
        return;
      }
      (async () => {
        try {
          await bindMemberAccount(memberId, cur.userId);
          message("绑定成功", { type: "success" });
          done();
          fetchDetail();
        } catch (error: any) {
          message(bizErrorMessage(error, "绑定失败"), { type: "error" });
          closeLoading();
        }
      })();
    }
  });
}

/** 解绑账号（只断链，账号回落悬空 ACTIVE，不顺手停用/删除） */
function handleUnbindAccount() {
  ElMessageBox.confirm(
    `解绑后，账号将解除与「${formatVisibleMember(detail.value)}」的关联，账号仍保留原状态。`,
    "解绑账号",
    { confirmButtonText: "确认解绑", cancelButtonText: "取消", type: "warning" }
  )
    .then(async () => {
      try {
        await unbindMemberAccount(memberId);
        message("已解绑", { type: "success" });
        fetchDetail();
      } catch (error: any) {
        message(bizErrorMessage(error, "解绑失败"), { type: "error" });
      }
    })
    .catch(() => {});
}

/** 退号重开（软删旧号 + 新手机号开新号，须与旧号不同） */
async function handleReopenAccount() {
  const phone = await promptForPhone(
    "作废旧账号并重新开通",
    `「${formatVisibleMember(detail.value)}」的旧账号将作废。请输入用于重新开通的新手机号（须与原手机号不同）。`
  );
  if (!phone) return;
  try {
    const { data } = await reopenMemberAccount(memberId, phone);
    message(`已重新开通，登录用户名：${data.username}`, { type: "success" });
    fetchDetail();
  } catch (error: any) {
    message(bizErrorMessage(error, "重新开通失败"), { type: "error" });
  }
}

/** 启用 / 停用关联账号（后端禁止对自己绑定的账号操作，拒绝时走 bizErrorMessage 兜底文案） */
function handleToggleAccountStatus() {
  if (!detail.value) return;
  const next = detail.value.accountStatus === "ACTIVE" ? "DISABLED" : "ACTIVE";
  const action = next === "ACTIVE" ? "启用" : "停用";
  const member = formatVisibleMember(detail.value);
  const effect = next === "ACTIVE" ? "可以重新登录" : "将无法登录";
  ElMessageBox.confirm(
    `确认${action}「${member}」的账号？${action}后，该队员${effect}。`,
    `${action}账号`,
    {
      confirmButtonText: `确认${action}`,
      cancelButtonText: "取消",
      type: "warning"
    }
  )
    .then(async () => {
      try {
        await updateMemberAccountStatus(memberId, next);
        message(`${action}成功`, { type: "success" });
        fetchDetail();
      } catch (error: any) {
        message(bizErrorMessage(error, `${action}失败`), { type: "error" });
      }
    })
    .catch(() => {});
}

/**
 * 查看该关联账号的全部授权（含 scoped 绑定）：跳「角色绑定」页并按 principalId 精确预筛。
 * 只在已开通账号时可用（授权绑定挂在 USER 主体，没有 userId 无从查起）。
 */
function goAccountAuthz() {
  if (!detail.value?.userId) return;
  router.push({
    path: "/srvf/org-hr/role-bindings",
    query: {
      principalType: "USER",
      principalId: detail.value.userId,
      principalLabel: formatVisibleMember(detail.value)
    }
  });
}

/* --------------- Tab：证书（复用既有 hook，memberId 由路由参数注入；无队员下拉） --------------- */
const {
  canRead: certCanRead,
  canCreate: certCanCreate,
  canUpdate: certCanUpdate,
  canDelete: certCanDelete,
  canVerify: certCanVerify,
  canReject: certCanReject,
  loading: certLoading,
  columns: certColumns,
  dataList: certDataList,
  certStatusTagType,
  onSearch: certOnSearch,
  openDialog: certOpenDialog,
  handleDelete: certHandleDelete,
  handleVerify: certHandleVerify,
  handleReject: certHandleReject,
  qualCheckType,
  qualCheckCode,
  qualCriterionOptions,
  qualCheckLoading,
  qualCheckFailed,
  qualCheckResult,
  checkQualification
} = useCertificates(memberId);

/* --------------- Tab：保险（只读，复用 hook，memberId 由路由参数注入；无队员下拉） --------------- */
const {
  canRead: insCanRead,
  canReview: insCanReview,
  summary: insSummary,
  asOfDate: insAsOfDate,
  selfPurchased: insSelfPurchased,
  teamProvided: insTeamProvided,
  selfColumns: insSelfColumns,
  teamColumns: insTeamColumns,
  reviewingId: insReviewingId,
  dateStatusMeta: insDateStatusMeta,
  reviewStatusMeta: insReviewStatusMeta,
  canReviewRow: insCanReviewRow,
  handleReview: insHandleReview,
  loading: insLoading,
  onSearch: insOnSearch
} = useMemberInsurances(memberId);

/* ----------------------------- 头部危险区：一键离队 ----------------------------- */
const canOffboard = hasPerms("member.offboard.record");
const offboarding = ref(false);

/** 把预检结果画成人话清单（只列有内容的那几组，避免一屏全是「0 条」） */
function impactLines(impact: MemberOffboardImpact) {
  const lines: string[] = [];
  const n = (arr: unknown[]) => arr.length;
  if (n(impact.draftInitiatedActivities))
    lines.push(`发起且仍是草稿的活动 ${n(impact.draftInitiatedActivities)} 个`);
  if (n(impact.activeOwnerActivities))
    lines.push(`仍担任负责人的活动 ${n(impact.activeOwnerActivities)} 个`);
  if (n(impact.activeCollaboratorActivities))
    lines.push(
      `仍担任协办的活动 ${n(impact.activeCollaboratorActivities)} 个（仅供知情，不影响离队）`
    );
  if (n(impact.futureRegistrations))
    lines.push(`当前或未来的报名 ${n(impact.futureRegistrations)} 条`);
  if (n(impact.historicalRegistrationsWithEvidence))
    lines.push(
      `有参与记录的历史报名 ${n(impact.historicalRegistrationsWithEvidence)} 条（仅供知情，不影响离队）`
    );
  return lines;
}

/**
 * 一键离队。
 *
 * 先调预检做**真预演**——后端会算出这个人还挂着哪些活动责任与报名，
 * 并直接给出能不能离队（`canOffboard`）。不能离队时只展示原因、不给确定按钮，
 * 而不是让人点下去再吃一个 15037 / 15038。
 * 老后端没有这个预检端点时（404）退化成静态后果清单，仍可继续。
 */
async function handleOffboard() {
  if (!canOffboard || !detail.value) return;

  let impact: MemberOffboardImpact | null = null;
  try {
    const { code, data } = await getMemberOffboardImpact(memberId);
    if (code === 0) impact = data;
  } catch {
    // 预检端点不可用时退化为静态后果清单，不阻断离队本身
  }

  const consequences = h("div", { class: "leading-6" }, [
    impact && impactLines(impact).length
      ? h("div", { class: "mb-2" }, [
          h("p", { class: "font-medium" }, "这个人目前还挂着："),
          h(
            "ul",
            { class: "mt-1 pl-4 list-disc text-xs" },
            impactLines(impact).map(t => h("li", t))
          )
        ])
      : null,
    impact && !impact.canOffboard
      ? h("div", { class: "offboard-block" }, [
          h("p", { class: "font-medium" }, "现在还不能离队："),
          h(
            "ul",
            { class: "mt-1 pl-4 list-disc text-xs" },
            (impact.blockingReasons.length
              ? impact.blockingReasons.map(offboardBlockingReasonText)
              : ["后端未给出具体原因，请联系管理员"]
            ).map(t => h("li", t))
          ),
          h(
            "p",
            { class: "mt-2 text-xs" },
            "按上面每条的做法处理完，再回来办离队。"
          )
        ])
      : h("div", {}, [
          h("p", { class: "font-medium" }, "确认离队后会立刻发生："),
          h("ul", { class: "mt-1 pl-4 list-disc text-xs" }, [
            h("li", "队员状态置为停用"),
            h("li", "结束全部在编的部门 / 小组归属"),
            h("li", "停用关联的登录账号，并让已登录的会话立即失效"),
            h("li", "撤销全部任职与分管"),
            h("li", "结束直接授予的角色绑定")
          ]),
          h("p", { class: "mt-2 font-medium" }, "会保留："),
          h("ul", { class: "mt-1 pl-4 list-disc text-xs" }, [
            h("li", "全部历史记录：报名、考勤、贡献值、证书都不动")
          ]),
          h(
            "p",
            { class: "mt-2 text-xs" },
            "注意：以后重新启用这名队员，只会恢复队员状态，归属、账号、任职不会自动回来，需要重新配。"
          )
        ])
  ]);

  if (impact && !impact.canOffboard) {
    ElMessageBox.alert(consequences, "暂时不能离队", {
      confirmButtonText: "知道了",
      type: "warning"
    }).catch(() => {});
    return;
  }

  try {
    await ElMessageBox.confirm(
      consequences,
      `一键离队 · ${formatVisibleMember(detail.value)}`,
      {
        confirmButtonText: "确定离队",
        cancelButtonText: "再想想",
        type: "warning"
      }
    );
  } catch {
    return;
  }

  offboarding.value = true;
  try {
    const { code, data } = await offboardMember(memberId);
    if (code === 0) {
      // 逐腿计数展示:哪几件事真发生了、各多少条。该操作幂等,失败可原样重试。
      ElMessageBox.alert(
        h("div", { class: "leading-6" }, [
          h("p", "离队已完成，这次实际做了："),
          h("ul", { class: "mt-1 pl-4 list-disc text-xs" }, [
            h(
              "li",
              `队员状态：${data.memberDeactivated ? "已置为停用" : "本来就已停用，未改动"}`
            ),
            h("li", `结束在编归属：${data.membershipsEnded} 条`),
            h(
              "li",
              `登录账号：${data.accountDisabled ? "已停用" : data.linkedUserId ? "本来就已停用" : "没有关联账号"}`
            ),
            h("li", `失效登录凭证：${data.refreshTokensRevoked} 条`)
          ]),
          data.residualActivePositionAssignments > 0 ||
          data.residualActiveSupervisions > 0
            ? h(
                "p",
                { class: "mt-2 text-xs offboard-residual" },
                `注意：仍有 ${data.residualActivePositionAssignments} 条任职、${data.residualActiveSupervisions} 条分管没被收干净，请联系管理员核查。`
              )
            : null
        ]),
        "离队结果",
        { confirmButtonText: "知道了", type: "success" }
      ).catch(() => {});
      fetchDetail();
    }
  } catch (error: any) {
    message(memberOffboardBizErrorMessage(error, "离队失败"), {
      type: "error",
      duration: 8000
    });
  } finally {
    offboarding.value = false;
  }
}

/* --------------- Tab：紧急联系人（CRUD，复用 hook，memberId 由路由参数注入；无队员下拉） --------------- */
const {
  canRead: ecCanRead,
  canCreate: ecCanCreate,
  canUpdate: ecCanUpdate,
  canDelete: ecCanDelete,
  loading: ecLoading,
  columns: ecColumns,
  dataList: ecDataList,
  onSearch: ecOnSearch,
  openDialog: ecOpenDialog,
  handleDelete: ecHandleDelete
} = useEmergencyContacts(memberId);

/* --------------- Tab：组织归属（memberships 多归属，含新增/编辑/结束/迁移写操作;
   旧「部门」tab（deprecated 单值端点 /department）已于 C 档摘除,handoff:「新面一律用 memberships」 --------------- */
const {
  canRead: msCanRead,
  canSet: msCanSet,
  canEnd: msCanEnd,
  canTransfer: msCanTransfer,
  loading: msLoading,
  columns: msColumns,
  dataList: msDataList,
  orgLabel: msOrgLabel,
  typeLabel: msTypeLabel,
  onSearch: msOnSearch,
  openDialog: msOpenDialog,
  handleEnd: msHandleEnd,
  openTransferDialog: msOpenTransferDialog
} = useMemberMemberships(memberId);

/* --------------- Tab：任职（队员轴,双轴子资源只读端;任命/撤销在组织架构页「在任职务」面板） --------------- */
const {
  canRead: paCanRead,
  loading: paLoading,
  columns: paColumns,
  dataList: paDataList,
  positionLabel: paPositionLabel,
  orgLabel: paOrgLabel,
  onSearch: paOnSearch
} = useMemberPositionAssignments(memberId);

/* --------------- Tab：分管范围（该队员若是分管人,只读展示;新建/撤销在分管总表页） --------------- */
const {
  canRead: ssCanRead,
  loading: ssLoading,
  columns: ssColumns,
  dataList: ssDataList,
  scopeModeLabel: ssScopeModeLabel,
  expandedLabels: ssExpandedLabels,
  onSearch: ssOnSearch
} = useMemberSupervisionScope(memberId);

/* --------------- Tab：档案（1:1 子资源：读 + 新建/编辑，memberId 由路由参数注入；无队员下拉） --------------- */
const {
  canRead: profileCanRead,
  canCreate: profileCanCreate,
  canUpdate: profileCanUpdate,
  loading: profileLoading,
  readStatus: profileReadStatus,
  profile: profileData,
  displayRows: profileDisplayRows,
  onSearch: profileOnSearch,
  openDialog: profileOpenDialog
} = useMemberProfile(memberId);

/* --------------- Tab：活动履历（队员跨活动报名,只读;沿队员轴下钻,memberId 由路由参数注入） --------------- */
const {
  canRead: regCanRead,
  loading: regLoading,
  statusFilter: regStatusFilter,
  statusOptions: regStatusOptions,
  columns: regColumns,
  dataList: regDataList,
  pagination: regPagination,
  statusMeta: regStatusMeta,
  onSearch: regOnSearch,
  onFilterChange: regOnFilterChange,
  handleSizeChange: regHandleSizeChange,
  handleCurrentChange: regHandleCurrentChange
} = useMemberRegistrations(memberId);

/* --------------- Tab：考勤记录（仅 approved sheet 内 records,只读） --------------- */
const {
  canRead: arecCanRead,
  loading: arecLoading,
  columns: arecColumns,
  dataList: arecDataList,
  pagination: arecPagination,
  onSearch: arecOnSearch,
  handleSizeChange: arecHandleSizeChange,
  handleCurrentChange: arecHandleCurrentChange
} = useMemberAttendanceRecords(memberId);

/* --------------- Tab：贡献值与参与汇总 --------------- */
const {
  canRead: contribCanRead,
  loading: contribLoading,
  contributionPoints: contribPoints,
  partialRead: contribPartialRead,
  participation: contribParticipation,
  onSearch: contribOnSearch
} = useMemberContribution(memberId);

const recentRegistrationTitle = ref("");

const contribEmpty = computed(() => {
  const summary = contribParticipation.value;
  // 只有完整汇总可以判空；单独读到 0 分不能说明没有记录。
  return (
    summary !== null &&
    summary.recordCount === 0 &&
    summary.activityCount === 0 &&
    Number(summary.totalServiceHours) === 0 &&
    Number(summary.contributionPoints) === 0
  );
});

const sectionAccess: Record<CockpitSection, boolean> = {
  profile: profileCanRead,
  "emergency-contacts": ecCanRead,
  memberships: msCanRead,
  "position-assignments": paCanRead,
  "supervision-scope": ssCanRead,
  "registrations-history": regCanRead,
  "attendance-records": arecCanRead,
  contribution: contribCanRead,
  certificates: certCanRead,
  insurances: insCanRead,
  account: true
};
function showsSection(section: CockpitSection) {
  return sectionAccess[section] || linkedSection.value === section;
}

function showsTab(tab: CockpitTab) {
  return Object.keys(cockpitSections).some(section => {
    const key = section as CockpitSection;
    return cockpitSections[key] === tab && showsSection(key);
  });
}

watch(
  [() => detail.value?.id, linkedSection],
  ([loadedMemberId, section]) => {
    if (loadedMemberId && section) void openSection(section);
  },
  { flush: "post" }
);

function editProfile() {
  if (profileData.value) {
    profileOpenDialog("编辑", profileData.value);
  } else {
    profileOpenDialog("新建");
  }
}

function handleMemberCommand(command: "grant" | "offboard") {
  if (command === "grant") grantWizardVisible.value = true;
  if (command === "offboard") handleOffboard();
}

const canSeeMemberActions = computed(
  () => canOpenGrantWizard || (canOffboard && detail.value?.status === "ACTIVE")
);
const canChangeLinkedAccount = computed(
  () =>
    canUpdateAccountStatus ||
    canBindAccount ||
    (canGrantAccount && detail.value?.status === "ACTIVE")
);

/** 头部概览：主属部门 / 在任职务（复用组织归属、任职两 tab 已加载的数据与标签解析,零额外请求） */
const primaryOrgName = computed(() => {
  const hit = msDataList.value.find(
    m => m.status === "ACTIVE" && m.membershipType === "PRIMARY"
  );
  return hit ? msOrgLabel(hit.organizationId) : "";
});
const activePositionsText = computed(() =>
  paDataList.value
    .filter(a => a.status === "ACTIVE")
    .map(
      a =>
        `${paPositionLabel(a.positionId)} @ ${paOrgLabel(a.organizationId)}${a.isConcurrent ? "（兼）" : ""}`
    )
    .join("、")
);

onMounted(() => {
  fetchDetail();
  // onSearch 自带 canRead + memberId 守卫；memberId 已由路由注入，有读码即加载对应子资源
  certOnSearch();
  insOnSearch();
  ecOnSearch();
  msOnSearch();
  paOnSearch();
  ssOnSearch();
  profileOnSearch();
  void regOnSearch().then(() => {
    recentRegistrationTitle.value = regDataList.value[0]?.activityTitle ?? "";
  });
  arecOnSearch();
  contribOnSearch();
});
</script>

<template>
  <div class="main">
    <!-- 头部：队员基本信息 -->
    <SrvfDetailShell
      :loading="detailLoading"
      :found="!!detail"
      not-found-text="未找到该队员或无权查看"
      :back-text="membershipListSource ? '返回归属总表' : '返回队员列表'"
      wrap
      @back="returnFromCockpit"
    >
      <template #title>
        <span class="cockpit-header__name">
          {{ visibleMemberName(detail) || formatVisibleMember(detail) }}
        </span>
        <span
          v-if="detail.memberNo && visibleMemberName(detail)"
          class="member-number"
        >
          {{ detail.memberNo }}
        </span>
        <el-tag :type="detail.status === 'ACTIVE' ? 'success' : 'info'">
          {{ detail.status === "ACTIVE" ? "在队" : "离队" }}
        </el-tag>
      </template>
      <template #actions>
        <el-button
          v-if="
            profileCanRead &&
            profileReadStatus === 'ready' &&
            (profileData ? profileCanUpdate : profileCanCreate)
          "
          type="primary"
          @click="editProfile"
        >
          {{ profileData ? "编辑档案" : "完善档案" }}
        </el-button>
        <el-dropdown
          v-if="canSeeMemberActions"
          trigger="click"
          @command="handleMemberCommand"
        >
          <el-button :loading="offboarding">更多操作</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-if="canOpenGrantWizard" command="grant">
                授权
              </el-dropdown-item>
              <el-dropdown-item
                v-if="canOffboard && detail.status === 'ACTIVE'"
                :divided="canOpenGrantWizard"
                command="offboard"
              >
                办理离队
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </template>

      <el-tabs v-if="detail" v-model="activeTab" class="cockpit-tabs">
        <el-tab-pane label="概览" name="overview">
          <el-descriptions :column="narrow ? 2 : 4" border class="mt-3">
            <el-descriptions-item label="等级">
              {{ dict.label("member_grade", detail.gradeCode) }}
            </el-descriptions-item>
            <el-descriptions-item label="主属部门">
              {{ primaryOrgName || "—" }}
            </el-descriptions-item>
            <el-descriptions-item label="在任职务" :span="2">
              {{ activePositionsText || "—" }}
            </el-descriptions-item>
          </el-descriptions>
          <dl
            v-if="certCanRead || insCanRead || contribCanRead || regCanRead"
            class="member-overview"
          >
            <div v-if="certCanRead">
              <dt>证书</dt>
              <dd>
                <span v-if="certLoading">读取中</span>
                <span v-else-if="certDataList.length">
                  {{ certDataList.length }} 张
                </span>
                <el-button
                  link
                  type="primary"
                  @click="openSection('certificates')"
                >
                  查看证书
                </el-button>
              </dd>
            </div>
            <div v-if="insCanRead">
              <dt>保险</dt>
              <dd>
                <span v-if="insLoading">读取中</span>
                <span v-else-if="insSummary">
                  {{
                    insSummary.hasConfirmedCoverage
                      ? "已有确认的保险来源"
                      : "暂无确认的保险来源"
                  }}
                </span>
                <el-button
                  link
                  type="primary"
                  @click="openSection('insurances')"
                >
                  查看保险
                </el-button>
              </dd>
            </div>
            <div v-if="contribCanRead">
              <dt>累计贡献值</dt>
              <dd>
                <span v-if="contribLoading">读取中</span>
                <span v-else-if="contribPoints !== null">
                  {{ Number(contribPoints).toFixed(2) }} 分
                </span>
                <el-button
                  link
                  type="primary"
                  @click="openSection('contribution')"
                >
                  查看参与汇总
                </el-button>
              </dd>
            </div>
            <div v-if="regCanRead">
              <dt>最近报名</dt>
              <dd>
                <span v-if="regLoading">读取中</span>
                <span v-else-if="recentRegistrationTitle">
                  {{ recentRegistrationTitle }}
                </span>
                <el-button
                  link
                  type="primary"
                  @click="openSection('registrations-history')"
                >
                  查看履历
                </el-button>
              </dd>
            </div>
          </dl>
          <section
            v-if="showsSection('profile')"
            id="member-section-profile"
            class="member-section"
            tabindex="-1"
          >
            <h2 class="member-section__heading">档案</h2>
            <template v-if="profileCanRead">
              <el-card v-loading="profileLoading" shadow="never">
                <template v-if="profileData">
                  <el-descriptions :column="2" border>
                    <el-descriptions-item
                      v-for="row in profileDisplayRows"
                      :key="row.label"
                      :label="row.label"
                      :span="row.span ?? 1"
                    >
                      {{ row.value }}
                    </el-descriptions-item>
                  </el-descriptions>
                </template>
                <p
                  v-else-if="profileReadStatus === 'forbidden'"
                  class="profile-pane__read-state"
                  role="alert"
                >
                  您没有查看该队员档案的权限
                </p>
                <div
                  v-else-if="profileReadStatus === 'failed'"
                  class="profile-pane__read-state"
                  role="alert"
                >
                  <span>暂时无法读取队员档案</span>
                  <el-button link type="primary" @click="profileOnSearch">
                    重试
                  </el-button>
                </div>
                <div
                  v-else-if="profileReadStatus === 'ready'"
                  class="profile-pane__read-state"
                >
                  <span>该队员尚未填写扩展档案</span>
                </div>
              </el-card>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看队员档案"
              code="member-profile.read.record"
            />
          </section>
          <section
            v-if="showsSection('emergency-contacts')"
            id="member-section-emergency-contacts"
            class="member-section"
            tabindex="-1"
          >
            <h2 class="member-section__heading">紧急联系人</h2>
            <template v-if="ecCanRead">
              <PureTableBar
                title="紧急联系人"
                :columns="ecColumns"
                @refresh="ecOnSearch"
              >
                <template #buttons>
                  <el-button
                    v-if="ecCanCreate"
                    type="primary"
                    :icon="useRenderIcon(AddFill)"
                    @click="ecOpenDialog('新建')"
                  >
                    新建
                  </el-button>
                </template>
                <template v-slot="{ size, dynamicColumns }">
                  <pure-table
                    row-key="id"
                    adaptive
                    :adaptiveConfig="{ offsetBottom: 108 }"
                    align-whole="left"
                    table-layout="auto"
                    :loading="ecLoading"
                    :size="size"
                    :data="ecDataList"
                    :columns="dynamicColumns"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                  >
                    <template #operation="{ row }">
                      <el-button
                        v-if="ecCanUpdate"
                        class="reset-margin"
                        link
                        :size="size"
                        :icon="useRenderIcon(EditPen)"
                        @click="ecOpenDialog('编辑', row)"
                      >
                        编辑
                      </el-button>
                      <el-button
                        v-if="ecCanDelete"
                        class="reset-margin"
                        link
                        type="danger"
                        :size="size"
                        :icon="useRenderIcon(Delete)"
                        @click="ecHandleDelete(row)"
                      >
                        删除
                      </el-button>
                    </template>
                  </pure-table>
                </template>
              </PureTableBar>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看紧急联系人"
              code="emergency-contact.read.record"
            />
          </section>
        </el-tab-pane>
        <el-tab-pane
          v-if="showsTab('organization')"
          label="组织与任职"
          name="organization"
        >
          <section
            v-if="showsSection('memberships')"
            id="member-section-memberships"
            class="member-section"
            tabindex="-1"
          >
            <h2 class="member-section__heading">组织归属</h2>
            <template v-if="msCanRead">
              <PureTableBar
                title="组织归属（多归属）"
                :columns="msColumns"
                @refresh="msOnSearch"
              >
                <template #buttons>
                  <el-button
                    v-if="msCanSet"
                    type="primary"
                    :icon="useRenderIcon(AddFill)"
                    @click="msOpenDialog('新增')"
                  >
                    新增归属
                  </el-button>
                </template>
                <template v-slot="{ size, dynamicColumns }">
                  <pure-table
                    row-key="id"
                    adaptive
                    :adaptiveConfig="{ offsetBottom: 108 }"
                    align-whole="left"
                    table-layout="auto"
                    :loading="msLoading"
                    :size="size"
                    :data="msDataList"
                    :columns="dynamicColumns"
                    :row-class-name="membershipRowClass"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                  >
                    <template #organization="{ row }">
                      {{ msOrgLabel(row.organizationId) }}
                    </template>
                    <template #membershipType="{ row }">
                      <el-tag
                        :type="
                          row.membershipType === 'PRIMARY' ? 'primary' : 'info'
                        "
                      >
                        {{ msTypeLabel(row.membershipType) }}
                      </el-tag>
                    </template>
                    <template #status="{ row }">
                      <SrvfStatusTag
                        :value="row.status"
                        :label-dict="MEMBERSHIP_STATUS_LABEL"
                        :tag-dict="MEMBERSHIP_STATUS_TAG"
                      />
                    </template>
                    <template #operation="{ row }">
                      <el-button
                        v-if="msCanSet"
                        class="reset-margin"
                        link
                        :size="size"
                        :icon="useRenderIcon(EditPen)"
                        @click="msOpenDialog('编辑', row)"
                      >
                        编辑
                      </el-button>
                      <el-button
                        v-if="msCanTransfer && row.status === 'ACTIVE'"
                        class="reset-margin"
                        link
                        type="warning"
                        :size="size"
                        @click="msOpenTransferDialog(row)"
                      >
                        迁移
                      </el-button>
                      <el-button
                        v-if="msCanEnd && row.status === 'ACTIVE'"
                        class="reset-margin"
                        link
                        type="danger"
                        :size="size"
                        @click="msHandleEnd(row)"
                      >
                        结束
                      </el-button>
                    </template>
                  </pure-table>
                </template>
              </PureTableBar>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看组织归属"
              code="membership.list.record"
            />
          </section>
          <section
            v-if="showsSection('position-assignments')"
            id="member-section-position-assignments"
            class="member-section"
            tabindex="-1"
          >
            <h2 class="member-section__heading">任职</h2>
            <template v-if="paCanRead">
              <PureTableBar
                title="任职记录"
                :columns="paColumns"
                @refresh="paOnSearch"
              >
                <template v-slot="{ size, dynamicColumns }">
                  <pure-table
                    row-key="id"
                    adaptive
                    :adaptiveConfig="{ offsetBottom: 108 }"
                    align-whole="left"
                    table-layout="auto"
                    :loading="paLoading"
                    :size="size"
                    :data="paDataList"
                    :columns="dynamicColumns"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                  >
                    <template #position="{ row }">
                      {{ paPositionLabel(row.positionId) }}
                    </template>
                    <template #organization="{ row }">
                      {{ paOrgLabel(row.organizationId) }}
                    </template>
                    <template #status="{ row }">
                      <SrvfStatusTag
                        :value="row.status"
                        :label-dict="ASSIGNMENT_STATUS_LABEL"
                        :tag-dict="ASSIGNMENT_STATUS_TAG"
                      />
                    </template>
                    <template #isConcurrent="{ row }">
                      <el-tag :type="row.isConcurrent ? 'warning' : 'info'">
                        {{ row.isConcurrent ? "是" : "否" }}
                      </el-tag>
                    </template>
                  </pure-table>
                </template>
              </PureTableBar>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看任职"
              code="position-assignment.read.record"
            />
          </section>
          <section
            v-if="showsSection('supervision-scope')"
            id="member-section-supervision-scope"
            class="member-section"
            tabindex="-1"
          >
            <h2 class="member-section__heading">分管范围</h2>
            <template v-if="ssCanRead">
              <PureTableBar
                title="分管范围"
                :columns="ssColumns"
                @refresh="ssOnSearch"
              >
                <template v-slot="{ size, dynamicColumns }">
                  <pure-table
                    row-key="supervisionAssignmentId"
                    adaptive
                    :adaptiveConfig="{ offsetBottom: 108 }"
                    align-whole="left"
                    table-layout="auto"
                    :loading="ssLoading"
                    :size="size"
                    :data="ssDataList"
                    :columns="dynamicColumns"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                  >
                    <template #scopeMode="{ row }">
                      <el-tag
                        :type="row.scopeMode === 'TREE' ? 'primary' : 'info'"
                      >
                        {{ ssScopeModeLabel(row.scopeMode) }}
                      </el-tag>
                    </template>
                  </pure-table>
                  <p v-if="ssDataList.length" class="ss-expanded-hint">
                    <template
                      v-for="(row, i) in ssDataList"
                      :key="row.supervisionAssignmentId"
                    >
                      展开覆盖：{{ ssExpandedLabels(row)
                      }}<template v-if="i < ssDataList.length - 1"
                        ><br
                      /></template>
                    </template>
                  </p>
                </template>
              </PureTableBar>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看分管范围"
              code="supervision-assignment.read.record"
            />
          </section>
        </el-tab-pane>
        <el-tab-pane
          v-if="showsTab('qualifications')"
          label="资质与保险"
          name="qualifications"
        >
          <section
            v-if="showsSection('certificates')"
            id="member-section-certificates"
            class="member-section"
            tabindex="-1"
          >
            <h2 class="member-section__heading">证书</h2>
            <template v-if="certCanRead">
              <el-collapse v-model="qualificationPanel" class="qual-check">
                <el-collapse-item title="核查证书是否有效" name="qualification">
                  <div class="qual-check-row">
                    <el-select
                      v-model="qualCheckType"
                      aria-label="核查方式"
                      class="qual-check-type"
                      :disabled="qualCheckLoading"
                    >
                      <el-option label="按证书类别" value="category" />
                      <el-option label="按具体标准" value="standard" />
                    </el-select>
                    <el-select
                      v-model="qualCheckCode"
                      aria-label="选择要核查的证书类别或标准"
                      filterable
                      clearable
                      :disabled="qualCheckLoading"
                      :placeholder="
                        qualCheckType === 'category'
                          ? '选择证书类别'
                          : '选择证书标准'
                      "
                      no-data-text="暂无可选项"
                      class="qual-check-criterion"
                    >
                      <el-option
                        v-for="opt in qualCriterionOptions"
                        :key="opt.value"
                        :label="opt.label"
                        :value="opt.value"
                      />
                    </el-select>
                    <el-button
                      type="primary"
                      :loading="qualCheckLoading"
                      :disabled="!qualCheckCode"
                      @click="checkQualification"
                    >
                      核查
                    </el-button>
                  </div>
                  <p
                    v-if="qualCheckFailed"
                    class="qual-check-feedback"
                    role="alert"
                  >
                    暂时无法核查。请确认所选类别或标准仍可用，再试一次。
                  </p>
                  <p
                    v-else-if="qualCheckResult"
                    class="qual-check-feedback"
                    role="status"
                  >
                    <template v-if="qualCheckResult.qualified">
                      <strong>有符合条件的有效证书</strong>
                      <span>
                        {{
                          qualCheckResult.expiredAt
                            ? `有效期至 ${qualCheckResult.expiredAt.slice(0, 10)}`
                            : "长期有效"
                        }}
                      </span>
                    </template>
                    <strong v-else>未找到符合条件的有效证书</strong>
                  </p>
                </el-collapse-item>
              </el-collapse>
              <PureTableBar
                title="队员证书"
                :columns="certColumns"
                @refresh="certOnSearch"
              >
                <template #buttons>
                  <el-button
                    v-if="certCanCreate"
                    type="primary"
                    :icon="useRenderIcon(AddFill)"
                    @click="certOpenDialog('新建')"
                  >
                    新建
                  </el-button>
                </template>
                <template v-slot="{ size, dynamicColumns }">
                  <pure-table
                    row-key="id"
                    adaptive
                    :adaptiveConfig="{ offsetBottom: 108 }"
                    align-whole="left"
                    table-layout="auto"
                    :loading="certLoading"
                    :size="size"
                    :data="certDataList"
                    :columns="dynamicColumns"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                  >
                    <template #certStatusCode="{ row }">
                      <el-tag :type="certStatusTagType(row.certStatusCode)">
                        {{ dict.label("cert_status", row.certStatusCode) }}
                      </el-tag>
                    </template>
                    <template #operation="{ row }">
                      <el-button
                        v-if="certCanUpdate"
                        class="reset-margin"
                        link
                        :size="size"
                        :icon="useRenderIcon(EditPen)"
                        @click="certOpenDialog('编辑', row)"
                      >
                        编辑
                      </el-button>
                      <el-button
                        v-if="certCanVerify && row.certStatusCode === 'pending'"
                        class="reset-margin"
                        link
                        type="success"
                        :size="size"
                        @click="certHandleVerify(row)"
                      >
                        核验通过
                      </el-button>
                      <el-button
                        v-if="certCanReject && row.certStatusCode === 'pending'"
                        class="reset-margin"
                        link
                        type="warning"
                        :size="size"
                        @click="certHandleReject(row)"
                      >
                        核验驳回
                      </el-button>
                      <el-button
                        v-if="certCanDelete"
                        class="reset-margin"
                        link
                        type="danger"
                        :size="size"
                        :icon="useRenderIcon(Delete)"
                        @click="certHandleDelete(row)"
                      >
                        删除
                      </el-button>
                    </template>
                  </pure-table>
                </template>
              </PureTableBar>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看证书"
              code="certificate.read.record"
            />
          </section>
          <section
            v-if="showsSection('insurances')"
            id="member-section-insurances"
            class="member-section"
            tabindex="-1"
          >
            <h2 class="member-section__heading">保险</h2>
            <template v-if="insCanRead">
              <el-card v-loading="insLoading" shadow="never" class="mb-4">
                <template #header>
                  <div class="ins-head">
                    <span>保险概览</span>
                    <el-tag
                      v-if="insSummary"
                      :type="
                        insSummary.hasConfirmedCoverage ? 'success' : 'info'
                      "
                    >
                      {{
                        insSummary.hasConfirmedCoverage
                          ? "已有确认的保险来源"
                          : "暂无确认的保险来源"
                      }}
                    </el-tag>
                  </div>
                </template>
                <div v-if="insSummary" class="ins-summary">
                  <el-statistic
                    title="自购·日期有效"
                    :value="insSummary.dateActiveSelfPurchasedCount"
                  />
                  <el-statistic
                    title="自购·已确认"
                    :value="insSummary.confirmedActiveSelfPurchasedCount"
                  />
                  <el-statistic
                    title="队内覆盖·日期有效"
                    :value="insSummary.dateActiveTeamProvidedCount"
                  />
                </div>
                <div class="ins-note">
                  按 {{ insAsOfDate || "今日" }} 计算。
                  <template v-if="insSummary?.confirmedCoverageThrough">
                    已确认的保险最晚覆盖到
                    {{
                      dayjs(insSummary.confirmedCoverageThrough).format(
                        "YYYY-MM-DD"
                      )
                    }}。
                  </template>
                  <strong
                    >这只是保险资料的核对结果，不能替代活动审批或入队时的资格判定。</strong
                  >
                </div>
              </el-card>

              <PureTableBar
                title="个人自购"
                :columns="insSelfColumns"
                @refresh="insOnSearch"
              >
                <template v-slot="{ size, dynamicColumns }">
                  <pure-table
                    row-key="id"
                    align-whole="left"
                    table-layout="auto"
                    :loading="insLoading"
                    :size="size"
                    :data="insSelfPurchased"
                    :columns="dynamicColumns"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                  >
                    <template #empty>
                      <el-empty description="该队员没有自己买的保险记录" />
                    </template>
                    <template #dateStatus="{ row }">
                      <el-tag :type="insDateStatusMeta(row.dateStatus).type">
                        {{ insDateStatusMeta(row.dateStatus).text }}
                      </el-tag>
                    </template>
                    <template #reviewStatus="{ row }">
                      <el-tag
                        :type="insReviewStatusMeta(row.reviewStatusCode).type"
                      >
                        {{ insReviewStatusMeta(row.reviewStatusCode).text }}
                      </el-tag>
                    </template>
                    <template #operation="{ row, size: btnSize }">
                      <!-- 只有待核验的行才给动作;其余状态后端只会返 26012 -->
                      <template v-if="insCanReviewRow(row)">
                        <el-button
                          class="reset-margin"
                          link
                          type="success"
                          :size="btnSize"
                          :loading="insReviewingId === row.id"
                          @click="insHandleReview(row, 'verified')"
                        >
                          核验通过
                        </el-button>
                        <el-button
                          class="reset-margin"
                          link
                          type="danger"
                          :size="btnSize"
                          :loading="insReviewingId === row.id"
                          @click="insHandleReview(row, 'rejected')"
                        >
                          驳回
                        </el-button>
                      </template>
                      <span v-else class="ins-muted">已审核</span>
                    </template>
                  </pure-table>
                </template>
              </PureTableBar>

              <PureTableBar
                title="队内统一投保"
                :columns="insTeamColumns"
                class="mt-4"
                @refresh="insOnSearch"
              >
                <template v-slot="{ size, dynamicColumns }">
                  <pure-table
                    row-key="coverageId"
                    align-whole="left"
                    table-layout="auto"
                    :loading="insLoading"
                    :size="size"
                    :data="insTeamProvided"
                    :columns="dynamicColumns"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                  >
                    <template #empty>
                      <el-empty
                        description="该队员不在任何队内统一保单的覆盖名单里"
                      />
                    </template>
                    <template #dateStatus="{ row }">
                      <el-tag :type="insDateStatusMeta(row.dateStatus).type">
                        {{ insDateStatusMeta(row.dateStatus).text }}
                      </el-tag>
                    </template>
                  </pure-table>
                </template>
              </PureTableBar>
              <div class="ins-note mt-2">
                队内统一投保这一块是只读投影：这里不显示保单号与备注，也没有审核动作。
                保单明细与覆盖名单请到「队员 → 队保单」维护。
              </div>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看保险"
              code="member-insurance.read.other"
            />
          </section>
        </el-tab-pane>
        <el-tab-pane
          v-if="showsTab('activities')"
          label="活动与考勤"
          name="activities"
        >
          <section
            v-if="showsSection('contribution')"
            id="member-section-contribution"
            class="member-section"
            tabindex="-1"
          >
            <h2 class="member-section__heading">贡献值</h2>
            <template v-if="contribCanRead">
              <el-card v-loading="contribLoading" shadow="never">
                <template #header>参与汇总</template>
                <p class="contribution-scope">
                  这里显示该队员截至目前的累计数据，不限活动或日期。贡献值按已生效的计分记录和适用规则统计。
                </p>
                <p v-if="contribEmpty" role="status">暂无已生效的参与记录</p>
                <div
                  v-else-if="contribPoints !== null || contribParticipation"
                  class="participation-summary"
                >
                  <el-statistic
                    v-if="contribPoints !== null"
                    title="累计贡献值"
                    :value="Number(contribPoints)"
                    :precision="2"
                    suffix="分"
                  />
                  <template v-if="contribParticipation">
                    <el-statistic
                      title="服务时长（小时）"
                      :value="Number(contribParticipation.totalServiceHours)"
                      :precision="2"
                    />
                    <el-statistic
                      title="参与活动数"
                      :value="contribParticipation.activityCount"
                    />
                    <el-statistic
                      title="参与记录数"
                      :value="contribParticipation.recordCount"
                    />
                  </template>
                </div>
                <div
                  v-if="!contribLoading && contribPartialRead"
                  class="contribution-hint"
                  role="alert"
                >
                  {{
                    contribPoints !== null
                      ? "暂时读不到服务时长和参与记录。"
                      : "暂时读不到参与汇总。"
                  }}
                  <el-button link type="primary" @click="contribOnSearch">
                    重试
                  </el-button>
                </div>
              </el-card>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看贡献值"
              code="attendance.read.sheet"
            />
          </section>
          <section
            v-if="showsSection('registrations-history')"
            id="member-section-registrations-history"
            class="member-section"
            tabindex="-1"
          >
            <h2 class="member-section__heading">活动履历</h2>
            <template v-if="regCanRead">
              <PureTableBar
                title="活动履历"
                :columns="regColumns"
                @refresh="regOnSearch"
              >
                <template #buttons>
                  <el-select
                    v-model="regStatusFilter"
                    class="w-40!"
                    placeholder="按状态过滤"
                    @change="regOnFilterChange"
                  >
                    <el-option
                      v-for="opt in regStatusOptions"
                      :key="opt.value"
                      :label="opt.label"
                      :value="opt.value"
                    />
                  </el-select>
                </template>
                <template v-slot="{ size, dynamicColumns }">
                  <pure-table
                    row-key="id"
                    adaptive
                    :adaptiveConfig="{ offsetBottom: 108 }"
                    align-whole="left"
                    table-layout="auto"
                    :loading="regLoading"
                    :size="size"
                    :data="regDataList"
                    :columns="dynamicColumns"
                    :pagination="
                      regPagination.total ? regPagination : undefined
                    "
                    :paginationSmall="size === 'small' ? true : false"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                    @page-size-change="regHandleSizeChange"
                    @page-current-change="regHandleCurrentChange"
                  >
                    <template #statusCode="{ row }">
                      <el-tag :type="regStatusMeta(row.statusCode).type">
                        {{ regStatusMeta(row.statusCode).text }}
                      </el-tag>
                    </template>
                  </pure-table>
                </template>
              </PureTableBar>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看活动履历"
              code="activity-registration.read.record"
            />
          </section>
          <section
            v-if="showsSection('attendance-records')"
            id="member-section-attendance-records"
            class="member-section"
            tabindex="-1"
          >
            <h2 class="member-section__heading">考勤记录</h2>
            <template v-if="arecCanRead">
              <PureTableBar
                title="考勤记录（仅已生效）"
                :columns="arecColumns"
                @refresh="arecOnSearch"
              >
                <template v-slot="{ size, dynamicColumns }">
                  <pure-table
                    row-key="id"
                    adaptive
                    :adaptiveConfig="{ offsetBottom: 108 }"
                    align-whole="left"
                    table-layout="auto"
                    :loading="arecLoading"
                    :size="size"
                    :data="arecDataList"
                    :columns="dynamicColumns"
                    :pagination="
                      arecPagination.total ? arecPagination : undefined
                    "
                    :paginationSmall="size === 'small' ? true : false"
                    :header-cell-style="{
                      background: 'var(--el-fill-color-light)',
                      color: 'var(--el-text-color-primary)'
                    }"
                    @page-size-change="arecHandleSizeChange"
                    @page-current-change="arecHandleCurrentChange"
                  />
                </template>
              </PureTableBar>
            </template>
            <SrvfPermEmpty
              v-else
              action="查看考勤记录"
              code="attendance.read.sheet"
            />
          </section>
        </el-tab-pane>
        <el-tab-pane v-if="showsTab('account')" label="账号" name="account">
          <section
            v-if="showsSection('account')"
            id="member-section-account"
            class="member-section"
            tabindex="-1"
          >
            <el-card v-loading="detailLoading" shadow="never">
              <template v-if="detail">
                <el-descriptions :column="1" border>
                  <el-descriptions-item label="账号状态">
                    <el-tag v-if="!detail.hasAccount" type="info"
                      >未开通</el-tag
                    >
                    <el-tag
                      v-else
                      :type="
                        detail.accountStatus === 'ACTIVE' ? 'success' : 'danger'
                      "
                    >
                      {{
                        detail.accountStatus === "ACTIVE"
                          ? "已开通 · 正常"
                          : "已开通 · 已停用"
                      }}
                    </el-tag>
                    <span v-if="detail.userId" class="account-id-caption">
                      <el-button link type="primary" @click="copyAccountId">
                        复制账号标识
                      </el-button>
                    </span>
                  </el-descriptions-item>
                  <el-descriptions-item
                    v-if="detail.hasAccount && linkedAccountLastLoginAt"
                    label="最近登录"
                  >
                    {{
                      dayjs(linkedAccountLastLoginAt).format("YYYY-MM-DD HH:mm")
                    }}
                  </el-descriptions-item>
                </el-descriptions>
                <div class="account-actions">
                  <template v-if="!detail.hasAccount">
                    <el-button
                      v-if="canGrantAccount && detail.status === 'ACTIVE'"
                      type="primary"
                      @click="handleGrantAccount"
                    >
                      开通账号
                    </el-button>
                    <el-button
                      v-if="canBindAccount"
                      @click="openBindAccountDialog"
                    >
                      绑定既有账号
                    </el-button>
                  </template>
                  <template v-else>
                    <el-button
                      v-if="canViewAccountAuthz"
                      type="primary"
                      plain
                      @click="goAccountAuthz"
                    >
                      查看授权
                    </el-button>
                    <el-dropdown
                      v-if="canChangeLinkedAccount"
                      trigger="click"
                      @command="handleAccountCommand"
                    >
                      <el-button>账号操作</el-button>
                      <template #dropdown>
                        <el-dropdown-menu>
                          <el-dropdown-item
                            v-if="canUpdateAccountStatus"
                            command="toggle"
                          >
                            {{
                              detail.accountStatus === "ACTIVE"
                                ? "停用账号"
                                : "启用账号"
                            }}
                          </el-dropdown-item>
                          <el-dropdown-item
                            v-if="canGrantAccount && detail.status === 'ACTIVE'"
                            command="reopen"
                          >
                            作废并重新开通
                          </el-dropdown-item>
                          <el-dropdown-item
                            v-if="canBindAccount"
                            command="unbind"
                          >
                            解绑账号
                          </el-dropdown-item>
                        </el-dropdown-menu>
                      </template>
                    </el-dropdown>
                  </template>
                </div>
                <p v-if="!canManageAccountInCurrentState" class="account-hint">
                  如需办理账号变更，请联系账号管理员。
                </p>
              </template>
              <el-empty
                v-else-if="!detailLoading"
                description="未找到该队员或无权查看"
              />
            </el-card>
          </section>
        </el-tab-pane>
      </el-tabs>
    </SrvfDetailShell>

    <GrantWizard
      v-if="detail"
      v-model="grantWizardVisible"
      :preset-member="{ id: memberId, label: formatVisibleMember(detail) }"
    />
  </div>
</template>

<style scoped lang="scss">
:deep(.selected-membership-row) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}

.main {
  margin: 24px 24px 0 !important;
}

.qual-check {
  padding: 8px 12px;
  margin-bottom: 12px;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-border-radius-base);
}

.qual-check-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 12px;
}

.qual-check-type {
  width: 136px;
  max-width: 100%;
}

.qual-check-criterion {
  width: 224px;
  max-width: 100%;
}

.qual-check-feedback {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.cockpit-header__name {
  font-size: 18px;
  font-weight: 600;
}

@media (width <= 640px) {
  :deep(.cockpit-header__title) {
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }
}

.profile-pane__read-state {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
  color: var(--el-text-color-secondary);
}

.member-number {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.member-overview {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
  gap: 12px 20px;
  padding: 12px 0;
  margin: 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.member-overview dt {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.member-overview dd {
  display: flex;
  flex-wrap: wrap;
  gap: 0 8px;
  align-items: center;
  margin: 4px 0 0;
}

.member-section {
  padding-block: 12px;
  scroll-margin-top: 72px;
}

.member-section:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}

.member-section + .member-section {
  border-top: 1px solid var(--el-border-color-lighter);
}

.member-section__heading {
  margin: 0 0 8px;
  font-size: 15px;
  font-weight: 600;
}

.account-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 16px;
}

.account-hint {
  margin-top: 12px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.account-id-caption {
  margin-left: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.contribution-hint {
  margin-top: 12px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.contribution-scope {
  margin: 0 0 16px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.ins-head {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.ins-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 32px;
}

.ins-note {
  margin-top: 12px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.ins-muted {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.participation-summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

@media (width <= 640px) {
  .participation-summary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.offboard-block {
  padding: 8px 10px;
  margin-top: 4px;
  background: var(--el-color-warning-light-9);
  border-radius: 4px;
}

.offboard-residual {
  color: var(--el-color-warning);
}
</style>
