import { bizErrorMessage } from "@/api/srvf-error";
import {
  ref,
  computed,
  h,
  watch,
  onBeforeUnmount,
  onDeactivated,
  onActivated,
  type Ref
} from "vue";
import {
  beijingText,
  consentText,
  editProfileRequest,
  newProfileRequest,
  lockedProfile,
  maskedContact,
  profileChanges,
  profileForm,
  profileInputProblem,
  type ProfileFormModel
} from "./fields";
import { isAxiosError } from "axios";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import {
  hasPerms,
  isCurrentSessionEpoch,
  recentSessionEpoch
} from "@/utils/auth";
import type { MemberItem } from "@/api/srvf-member";
import { addDialog, dialogStore } from "@/components/ReDialog";
import ProfileForm from "../form.vue";
import {
  getMemberProfile,
  createMemberProfile,
  updateMemberProfile,
  type MemberProfileItem
} from "@/api/srvf-member-profile";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";

/**
 * 档案各字典字段 → 字典 typeCode 映射（与后端 `/api/docs-json` 字段描述逐项核对一致）。
 * 单选字段直接经 `dict.label` 翻中文；两个多选数组（exerciseMethods / firstAidSkills）
 * 的 typeCode 为单数 `exercise_method` / `first_aid_skill`（docs-json 字段描述明示）。
 * 这些类型读 / 写共用：读 → label 回显；写 → 下拉 options（T2 表单）。
 */
export const PROFILE_DICT_TYPES = [
  "gender",
  "document_type",
  "ethnicity",
  "political_status",
  "marital_status",
  "education",
  "work_nature",
  "blood_type",
  "exercise_frequency",
  "exercise_sport",
  "first_aid_knowledge",
  "exercise_method",
  "first_aid_skill",
  "medical_condition_category"
] as const;

/** 档案只读展示行（label + 已解析中文 value；span 控制 el-descriptions 跨列） */
export type ProfileDisplayRow = { label: string; value: string; span?: number };

/**
 * 队员扩展档案（1:1 子资源：按真实资料建档、补录或清空）。
 *
 * @param externalMemberId 档案隶属队员 id（必传，来自队员作战室路由参数）。
 *   作战室是唯一消费方（不开独立菜单页 / 不放队员下拉），故固定该队员、无页内下拉。
 *
 * 敏感字段（证件号 / 手机 / 身高体重等）按后端返回原样展示；可见级由后端 RBAC 裁决，
 * 无档案（`data: null`）→ 渲染空态（非「请先选择」）。
 */
export function useMemberProfile(
  externalMemberId: string,
  member: Ref<MemberItem | null>
) {
  /** 读 / 写权限（后端真实 RBAC 码）；canCreate / canUpdate 供作战室按钮门（按钮在 T2 接入） */
  const canRead = hasPerms("member-profile.read.record");
  const canCreate = hasPerms("member-profile.create.record");
  const canUpdate = hasPerms("member-profile.update.record");
  const canReadSensitive = hasPerms("member-profile.read.sensitive");

  /** 共享字典：档案字典类型预热（读回显 + T2 下拉共用；查不到 / 无权 → 退化原 code） */
  const dict = useSrvfDictStoreHook();
  dict.ensureTypes([...PROFILE_DICT_TYPES, "join_source"]);

  /** 隶属队员 id：由作战室经路由参数注入并固定 */
  const memberId = ref<string>(externalMemberId);
  /** 当前档案（无档案 → null） */
  const profile = ref<MemberProfileItem | null>(null);
  const readStatus = ref<"idle" | "loading" | "ready" | "forbidden" | "failed">(
    "idle"
  );
  const loading = computed(() => readStatus.value === "loading");
  const formRef = ref();
  const renderForm = () => h(ProfileForm, { ref: formRef });
  const session = recentSessionEpoch.value;
  let active = true;
  let sequence = 0;
  let stopSaving: (() => void) | undefined;
  const validView = (ticket = sequence) =>
    active && ticket === sequence && isCurrentSessionEpoch(session);
  const ownDialog = () =>
    dialogStore.value.findIndex(
      item => item.visible && item.contentRenderer === renderForm
    );

  // 普通续签保留登录代次。换人、登出或离开此队员时，废弃慢响应和仅属于本页的档案弹窗。
  function invalidate() {
    active = false;
    sequence++;
    profile.value = null;
    readStatus.value = isCurrentSessionEpoch(session) ? "idle" : "forbidden";
    const index = ownDialog();
    if (index >= 0) {
      stopSaving?.();
      dialogStore.value.splice(index, 1);
    }
    stopSaving = undefined;
  }
  watch(recentSessionEpoch, invalidate, { flush: "sync" });
  onBeforeUnmount(invalidate);
  onDeactivated(invalidate);
  onActivated(() => {
    if (active || !isCurrentSessionEpoch(session)) return;
    active = true;
    void onSearch();
  });

  /* ----------------------------- 展示格式化助手 ----------------------------- */
  const txt = (v: string | null | undefined) => (v ? v : "未填写");
  const bool = (v: boolean | null | undefined) =>
    v === null || v === undefined ? "未填写" : v ? "是" : "否";
  const num = (v: number | null | undefined, unit: string) =>
    v === null || v === undefined ? "未填写" : `${v} ${unit}`;
  const date = (v: string | null | undefined) => beijingText(v) || "未填写";
  const datetime = (v: string | null | undefined) =>
    beijingText(v, true) || "未填写";
  /** 单选字典 code → 中文（空 → 「未填写」；缺少中文名称时不展示内部编号） */
  const d = (type: string, code: string | null | undefined) => {
    if (!code) return "未填写";
    const name = dict.label(type, code);
    if (type === "gender" && code === "male") return "男";
    if (type === "gender" && code === "female") return "女";
    if (name !== code || /[\p{Script=Han}]/u.test(name)) return name;
    return "选项名称暂不可用";
  };
  /** 多选字典 codes → 中文，顿号连接（空数组 → 「未填写」） */
  const dArr = (type: string, codes: string[] | null | undefined) => {
    const list = (codes ?? []).map(c => d(type, c));
    return list.length ? list.join("、") : "未填写";
  };

  /**
   * 只读展示行（读响应式 `profile` + `dict.byType`，字典异步加载完成后自动重渲染）。
   * 顺序与 T2 表单分区一致：基础资料 → 个人 → 工作居住 → 联系 → 身体 → 车辆 → 运动急救 → 声明其它 → 元信息。
   */
  const displayRows = computed<ProfileDisplayRow[]>(() => {
    const p = profile.value;
    if (!p) return [];
    const locked = lockedProfile(p, canReadSensitive);
    const privateText = (text: string) => (locked ? "无权查看" : text);
    const maskedText = (text?: string | null) =>
      locked ? maskedContact(text) || "无权查看" : txt(text);
    const notes = Array.isArray(p.medicalNotes)
      ? p.medicalNotes
          .map(item =>
            [d("medical_condition_category", item?.categoryCode), item?.note]
              .filter(Boolean)
              .join(" · ")
          )
          .join("、")
      : "";
    return [
      // 队员身份从主档读取。
      { label: "真实姓名", value: txt(member.value?.realName) },
      { label: "发号日期", value: date(member.value?.memberSinceDate) },
      {
        label: "加入来源",
        value: d("join_source", member.value?.memberOriginCode)
      },
      { label: "义工号", value: txt(p.volunteerNo) },
      { label: "性别", value: d("gender", p.genderCode) },
      { label: "出生日期", value: privateText(date(p.birthDate)) },
      { label: "证件类型", value: d("document_type", p.documentTypeCode) },
      { label: "证件号", value: maskedText(p.documentNumber) },
      { label: "联系电话", value: maskedText(p.mobile) },
      { label: "邮箱", value: privateText(txt(p.email)) },
      { label: "隐私授权", value: consentText(p.privacyConsentSigned) },
      {
        label:
          p.privacyConsentSigned !== true && p.privacyConsentSignedAt
            ? "原授权日期（待核实）"
            : "授权日期",
        value: date(p.privacyConsentSignedAt)
      },
      // 个人
      { label: "民族", value: d("ethnicity", p.ethnicityCode) },
      {
        label: "政治面貌",
        value: d("political_status", p.politicalStatusCode)
      },
      { label: "退伍军人", value: bool(p.isVeteran) },
      { label: "婚姻状况", value: d("marital_status", p.maritalStatusCode) },
      { label: "学历", value: d("education", p.educationCode) },
      { label: "专业", value: txt(p.major) },
      // 工作 / 居住
      { label: "工作性质", value: d("work_nature", p.workNatureCode) },
      { label: "居住区", value: txt(p.residenceArea) },
      { label: "工作区", value: txt(p.workArea) },
      // 联系
      { label: "座机", value: privateText(txt(p.landline)) },
      { label: "QQ", value: privateText(txt(p.qq)) },
      { label: "微信", value: privateText(txt(p.wechat)) },
      // 身体（高敏感医疗）
      { label: "身高", value: privateText(num(p.heightCm, "厘米")) },
      { label: "体重", value: privateText(num(p.weightKg, "公斤")) },
      { label: "血型", value: privateText(d("blood_type", p.bloodTypeCode)) },
      { label: "视力", value: privateText(txt(p.eyesight)) },
      { label: "过往病史", value: privateText(txt(notes)), span: 2 },
      // 车辆
      { label: "拥有车辆", value: bool(p.hasVehicle) },
      { label: "车辆类型", value: txt(p.vehicleType) },
      // 运动 / 急救
      {
        label: "运动频率",
        value: d("exercise_frequency", p.exerciseFrequencyCode)
      },
      { label: "主运动项目", value: d("exercise_sport", p.exerciseSportCode) },
      { label: "运动方式", value: dArr("exercise_method", p.exerciseMethods) },
      {
        label: "急救知识等级",
        value: d("first_aid_knowledge", p.firstAidKnowledgeCode)
      },
      { label: "急救技能", value: dArr("first_aid_skill", p.firstAidSkills) },
      { label: "其他特长", value: txt(p.otherSkills), span: 2 },
      // 声明 / 其它
      { label: "无犯罪声明", value: bool(p.noCriminalRecordSigned) },
      // 元信息
      { label: "建档时间", value: datetime(p.createdAt) },
      { label: "更新时间", value: datetime(p.updatedAt) }
    ];
  });

  /**
   * 新建 / 编辑档案弹窗（memberId 由作战室固定；编辑按读响应字段回填，日期归一为选择器格式）。
   * 字典先 `ensureTypes` 确保下拉就绪后再开弹窗（查不到 → 单选退化文本 / 多选退化 allow-create）。
   */
  async function openDialog(
    title: "新建" | "编辑",
    current?: MemberProfileItem
  ) {
    if (
      !validView() ||
      !memberId.value ||
      readStatus.value !== "ready" ||
      ownDialog() >= 0
    )
      return;
    const isEdit = title === "编辑";
    if (isEdit ? !current || !canUpdate : !canCreate) return;
    const locked = !!current && lockedProfile(current, canReadSensitive);
    const ticket = ++sequence;
    await dict.ensureTypes([...PROFILE_DICT_TYPES]);
    if (!validView(ticket)) return;
    let refreshOnClose = false;
    const dictOptions: Record<string, { label: string; value: string }[]> = {};
    for (const t of PROFILE_DICT_TYPES) dictOptions[t] = dict.options(t);
    addDialog({
      title: `${title}队员档案`,
      width: "min(920px, calc(100vw - 32px))",
      top: "5vh",
      class: "srvf-form-dialog",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      sureBtnLoading: true,
      props: {
        formInline: profileForm(current, locked),
        saveIssue: "",
        dictOptions,
        sensitiveLocked: locked,
        documentTypeLocked: locked && !!current?.documentNumber,
        originalConsent: current?.privacyConsentSigned ?? null
      },
      contentRenderer: renderForm,
      closeCallBack: () => {
        stopSaving?.();
        stopSaving = undefined;
        if (refreshOnClose && validView(ticket)) void onSearch();
      },
      beforeSure: (done, { options, closeLoading }) => {
        const stillOpen = () =>
          validView(ticket) &&
          options.visible &&
          dialogStore.value.includes(options);
        if (!stillOpen()) {
          closeLoading();
          return;
        }
        stopSaving = () => closeLoading();
        // 保留当前弹窗供人工核对，关闭才重新读档。不自动重试，也不把表单写到浏览器存储。
        const keepDraft = (reason: string) => {
          options.props.saveIssue = reason;
          refreshOnClose = true;
          options.footerButtons = [
            {
              label: "核对后关闭并重新读取",
              type: "primary",
              btnClick: () => {
                if (stillOpen()) done();
              }
            }
          ];
          closeLoading();
        };
        const formComp = formRef.value;
        const curData = options.props.formInline as ProfileFormModel;
        formComp.getRef().validate(async (valid: boolean) => {
          if (!stillOpen()) return;
          if (!valid) {
            closeLoading();
            return;
          }
          const problem = profileInputProblem(
            curData,
            current,
            canReadSensitive
          );
          if (problem) {
            message(problem, { type: "warning" });
            closeLoading();
            return;
          }
          const body = profileChanges(curData, current, canReadSensitive);
          if (!Object.keys(body).length) {
            message("资料没有变化", { type: "info" });
            done();
            return;
          }
          try {
            if (isEdit && current) {
              const request = editProfileRequest(body, current);
              if (!request) {
                keepDraft("档案版本不明，本次未保存。核对后请刷新页面。");
                return;
              }
              await updateMemberProfile(memberId.value, request);
            } else {
              await createMemberProfile(
                memberId.value,
                newProfileRequest(body)
              );
            }
            if (!stillOpen()) return;
            message(isEdit ? "修改成功" : "新建成功", { type: "success" });
            refreshOnClose = true;
            done();
          } catch (error) {
            if (!stillOpen()) return;
            const reason = bizErrorMessage(error, "保存失败");
            const status = isAxiosError(error)
              ? error.response?.status
              : undefined;
            if (status === 409) {
              keepDraft(reason);
              return;
            }
            message(reason, { type: "error" });
            if (status === 401) {
              profile.value = null;
              readStatus.value = "forbidden";
              done();
              return;
            }
            if (status === 403) {
              // 编辑期间被撤权，关闭明文表单并按当前权限重新读取。
              refreshOnClose = true;
              done();
              return;
            }
            closeLoading();
          }
        });
      }
    });
  }

  /** 读当前档案（无 canRead / 无 memberId → 空，不请求；无档案 → data:null → 空态） */
  async function onSearch() {
    if (!validView() || !canRead || !memberId.value || loading.value) return;
    const ticket = ++sequence;
    readStatus.value = "loading";
    profile.value = null;
    try {
      const { code, data } = await getMemberProfile(memberId.value);
      if (!validView(ticket)) return;
      if (code === 0 && (data === null || data?.id)) {
        profile.value = data;
        readStatus.value = "ready";
      } else {
        readStatus.value = "failed";
      }
    } catch (error) {
      if (!validView(ticket)) return;
      readStatus.value =
        isAxiosError(error) && error.response?.status === 403
          ? "forbidden"
          : "failed";
    }
  }

  return {
    canRead,
    canCreate,
    canUpdate,
    canReadSensitive,
    loading,
    readStatus,
    profile,
    displayRows,
    onSearch,
    openDialog
  };
}
