<script setup lang="ts">
import { ref, computed, watch } from "vue";
import dayjs from "dayjs";
import { hasPerms } from "@/utils/auth";
import { message } from "@/utils/message";
import { bizErrorMessage } from "@/api/srvf-error";
import { SrvfFlowSteps } from "@/srvf-kit";
import { getMember } from "@/api/srvf-member";
import {
  getMemberOptions,
  previewPositionAssignment,
  createPositionAssignment,
  type MemberOptionItem,
  type PositionAssignmentViolation
} from "@/api/srvf-position-assignment";
import { getOrgOptions, type OrgOptionItem } from "@/api/srvf-organization";
import {
  getPositionOptions,
  type PositionOptionItem
} from "@/api/srvf-position";
import {
  getRoleOptions,
  assignUserRbacRole,
  type RoleOptionItem
} from "@/api/srvf-role";

defineOptions({
  name: "SrvfGrantWizard"
});

/**
 * 授权向导（UX 升级蓝图 §4.5-D,W3 走查的解法）:把「任命职务 /
 * 授予全局业务角色」两个高频授权任务包成 选人 → 选场景 → 预演确认 三步。
 * 向导只是「翻译器」——底层调的仍是任命和用户角色端点,
 * 任命提交前经后端 preview 预演(dry-run),违规信息用后端返回的中文原文。
 * 专业字段全集仍在「队务设置 → 角色绑定」的高级表单里,本向导不取代它。
 */
const props = defineProps<{
  /** 入口预置的队员（如队员档案页头进入）;传入即锁定第一步 */
  presetMember?: { id: string; label: string };
  /** 入口预置的组织（如组织架构行内进入,预填场景 A 的组织） */
  presetOrgId?: string;
}>();

const visible = defineModel<boolean>({ required: true });
const emit = defineEmits<{ (e: "granted"): void }>();

/** 三个场景各自的写权限码（真实 RBAC 码,与对应页面/端点一致） */
const canAppoint = hasPerms("position-assignment.create.record");
const canAssignGlobal = hasPerms("rbac.user-role.create");

const WIZARD_STEPS = [
  { title: "选人", description: "要授权给谁" },
  { title: "选场景", description: "想让 TA 做什么" },
  { title: "预演确认", description: "系统先检查再提交" }
];
const step = ref(1);
const submitting = ref(false);

/* ----------------------------- 第 1 步 · 选人 ----------------------------- */
const memberOptions = ref<MemberOptionItem[]>([]);
const memberSearching = ref(false);
const memberId = ref("");
const memberLabel = ref("");
let memberSearchRequest = 0;

watch(
  memberId,
  id => {
    memberLabel.value =
      memberOptions.value.find(m => m.id === id)?.label ??
      (props.presetMember?.id === id ? props.presetMember.label : "");
  },
  { flush: "sync" }
);
/** 场景 B 需要队员关联的登录账号（getMember 补 userId;失败不阻塞 A/B） */
const memberAccount = ref<{ memberId: string; userId: string | null } | null>(
  null
);
const memberUserId = computed(() => {
  const account = memberAccount.value;
  return account?.memberId === memberId.value ? account.userId : null;
});
let memberDetailRequest = 0;
const memberDetailLoaded = ref(false);

async function searchMembers(q: string) {
  const request = ++memberSearchRequest;
  memberSearching.value = true;
  try {
    const { code, data } = await getMemberOptions({ q, limit: 20 });
    if (request === memberSearchRequest && code === 0)
      memberOptions.value = data.items;
  } catch {
    if (request === memberSearchRequest) memberOptions.value = [];
  } finally {
    if (request === memberSearchRequest) memberSearching.value = false;
  }
}

async function loadMemberDetail() {
  const request = ++memberDetailRequest;
  const requestedMemberId = memberId.value;
  const isCurrent = () =>
    visible.value &&
    request === memberDetailRequest &&
    requestedMemberId === memberId.value;
  memberDetailLoaded.value = false;
  memberAccount.value = null;
  if (!requestedMemberId) return;
  try {
    const { code, data } = await getMember(requestedMemberId);
    if (isCurrent() && code === 0) {
      memberAccount.value = {
        memberId: requestedMemberId,
        userId: data.userId ?? null
      };
    }
  } catch {
    // 拿不到详情只影响场景 B 的账号提示,不阻塞
  } finally {
    if (isCurrent()) memberDetailLoaded.value = true;
  }
}

/* ----------------------------- 第 2 步 · 选场景 ----------------------------- */
type Scenario = "appoint" | "global-role";
const scenario = ref<Scenario | "">("");

const scenarioCards = computed(() => [
  {
    key: "appoint" as const,
    title: "任命职务",
    desc: "让 TA 担任某个队/组的职务（如中队长、组长）",
    enabled: canAppoint,
    disabledReason: "您没有发起任命的权限"
  },
  {
    key: "global-role" as const,
    title: "授予业务角色",
    desc: "让 TA 获得一组全队范围的操作权限（如业务管理员）",
    enabled: canAssignGlobal,
    disabledReason: "您没有分配系统角色的权限"
  }
]);

/* --------- 场景 A · 任命职务 --------- */
const orgOptions = ref<OrgOptionItem[]>([]);
const positionOptions = ref<PositionOptionItem[]>([]);
const appointForm = ref({
  organizationId: props.presetOrgId ?? "",
  positionId: "",
  startedAt: dayjs().format("YYYY-MM-DD"),
  isConcurrent: false
});

async function ensureAppointOptions() {
  if (!orgOptions.value.length) {
    try {
      const { code, data } = await getOrgOptions({ limit: 100 });
      if (code === 0) orgOptions.value = data.items;
    } catch {
      orgOptions.value = [];
    }
  }
  if (!positionOptions.value.length) {
    try {
      const { code, data } = await getPositionOptions({ limit: 100 });
      if (code === 0) positionOptions.value = data.items;
    } catch {
      positionOptions.value = [];
    }
  }
}

/* --------- 场景 B · 全局业务角色 --------- */
/** 经「职务→角色 policy」推导的派生角色:向导面向新手,直接从可选项剔除
 *  （高级表单仍可绑,那里有软提示;handoff §2.6:手工全局绑定绕开推导设计） */
const DERIVED_ROLE_CODES = [
  "org-admin",
  "group-manager",
  "org-supervisor",
  "attendance-final-reviewer"
];
const roleOptions = ref<RoleOptionItem[]>([]);
const globalForm = ref({ roleCode: "" });

async function ensureRoleOptions() {
  if (roleOptions.value.length) return;
  try {
    const { code, data } = await getRoleOptions({ limit: 100 });
    if (code === 0) {
      roleOptions.value = data.items.filter(
        r => !DERIVED_ROLE_CODES.includes(r.code)
      );
    }
  } catch {
    roleOptions.value = [];
  }
}

const selectedRole = computed(() =>
  roleOptions.value.find(r => r.code === globalForm.value.roleCode)
);

/* ----------------------------- 第 3 步 · 预演确认 ----------------------------- */
const previewLoading = ref(false);
const previewRan = ref(false);
const previewValid = ref(false);
const previewIssues = ref<PositionAssignmentViolation[]>([]);
let previewRequest = 0;

const summaryText = computed(() => {
  if (scenario.value === "appoint") {
    const org = orgOptions.value.find(
      o => o.id === appointForm.value.organizationId
    );
    const pos = positionOptions.value.find(
      p => p.id === appointForm.value.positionId
    );
    return `将任命 ${memberLabel.value} 为「${org?.label ?? ""} · ${pos?.label ?? ""}」，自 ${appointForm.value.startedAt} 起${appointForm.value.isConcurrent ? "（兼任）" : ""}。`;
  }
  if (scenario.value === "global-role") {
    return `将授予 ${memberLabel.value} 的登录账号「${selectedRole.value?.label ?? globalForm.value.roleCode}」角色，全队范围生效。`;
  }
  return "";
});

async function runPreview() {
  const request = ++previewRequest;
  previewLoading.value = true;
  previewRan.value = false;
  previewValid.value = false;
  previewIssues.value = [];
  try {
    if (scenario.value === "appoint") {
      const { code, data } = await previewPositionAssignment({
        organizationId: appointForm.value.organizationId,
        positionId: appointForm.value.positionId,
        memberId: memberId.value,
        startedAt: appointForm.value.startedAt,
        isConcurrent: appointForm.value.isConcurrent
      });
      if (request !== previewRequest) return;
      if (code === 0) {
        previewValid.value = data.valid;
        previewIssues.value = data.violations;
      }
    } else {
      // 场景 B 无预演端点(user-roles 直绑,重复绑定等由后端在提交时裁决)
      previewValid.value = true;
    }
    previewRan.value = true;
  } catch (error: any) {
    if (request !== previewRequest) return;
    previewValid.value = false;
    previewRan.value = true;
    previewIssues.value = [
      { bizCode: null, message: bizErrorMessage(error, "预演失败，请重试") }
    ];
  } finally {
    if (request === previewRequest) previewLoading.value = false;
  }
}

async function submit() {
  const userId = memberUserId.value;
  if (
    !visible.value ||
    step.value !== 3 ||
    submitting.value ||
    !previewRan.value ||
    !previewValid.value
  )
    return;
  if (!scenario.value || (scenario.value === "global-role" && !userId)) return;
  submitting.value = true;
  try {
    if (scenario.value === "appoint") {
      await createPositionAssignment(appointForm.value.organizationId, {
        positionId: appointForm.value.positionId,
        memberId: memberId.value,
        startedAt: appointForm.value.startedAt,
        isConcurrent: appointForm.value.isConcurrent
      });
      message("任命成功", { type: "success" });
    } else if (scenario.value === "global-role" && userId) {
      await assignUserRbacRole(userId, globalForm.value.roleCode);
      message(
        "角色已授予；如需立即生效，请到「角色权限」页点「使权限立即生效」",
        { type: "success" }
      );
    }
    emit("granted");
    visible.value = false;
  } catch (error: any) {
    message(bizErrorMessage(error, "提交失败"), { type: "error" });
  } finally {
    submitting.value = false;
  }
}

/* ----------------------------- 步骤流转 ----------------------------- */
const canNext = computed(() => {
  if (step.value === 1) return !!memberId.value;
  if (step.value === 2) {
    if (scenario.value === "appoint")
      return !!(
        appointForm.value.organizationId &&
        appointForm.value.positionId &&
        appointForm.value.startedAt
      );
    if (scenario.value === "global-role")
      return !!(globalForm.value.roleCode && memberUserId.value);
    return false;
  }
  return false;
});

async function next() {
  if (step.value === 1) {
    loadMemberDetail();
    step.value = 2;
    return;
  }
  if (step.value === 2) {
    step.value = 3;
    await runPreview();
  }
}

function back() {
  previewRequest++;
  previewLoading.value = false;
  if (step.value > 1) step.value -= 1;
}

async function onScenarioChange(key: Scenario) {
  scenario.value = key;
  if (key === "appoint") await ensureAppointOptions();
  if (key === "global-role") await ensureRoleOptions();
}

function resetAll() {
  step.value = 1;
  scenario.value = "";
  memberId.value = props.presetMember?.id ?? "";
  memberAccount.value = null;
  memberDetailLoaded.value = false;
  appointForm.value = {
    organizationId: props.presetOrgId ?? "",
    positionId: "",
    startedAt: dayjs().format("YYYY-MM-DD"),
    isConcurrent: false
  };
  globalForm.value = { roleCode: "" };
  previewRan.value = false;
  previewIssues.value = [];
}

watch(
  visible,
  open => {
    memberDetailRequest++;
    memberSearchRequest++;
    memberSearching.value = false;
    previewRequest++;
    previewLoading.value = false;
    if (open) {
      resetAll();
      if (props.presetMember) {
        memberOptions.value = [
          {
            id: props.presetMember.id,
            label: props.presetMember.label,
            memberNo: "",
            gradeCode: null
          }
        ];
        memberId.value = props.presetMember.id;
      } else {
        searchMembers("");
      }
    }
  },
  { flush: "sync" }
);
</script>

<template>
  <el-dialog
    v-model="visible"
    title="授权向导"
    width="800px"
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    destroy-on-close
  >
    <SrvfFlowSteps :steps="WIZARD_STEPS" :active="step - 1" class="mb-4" />

    <!-- 第 1 步 · 选人 -->
    <div v-if="step === 1">
      <el-form label-width="96px">
        <el-form-item label="队员" required>
          <el-select
            v-model="memberId"
            filterable
            remote
            :remote-method="searchMembers"
            :loading="memberSearching"
            :disabled="!!presetMember"
            placeholder="输入姓名或编号搜索"
            class="w-full"
          >
            <el-option
              v-for="m in memberOptions"
              :key="m.id"
              :label="m.label"
              :value="m.id"
            />
          </el-select>
        </el-form-item>
      </el-form>
    </div>

    <!-- 第 2 步 · 选场景 -->
    <div v-else-if="step === 2">
      <div class="scenario-list">
        <div
          v-for="card in scenarioCards"
          :key="card.key"
          class="scenario-card"
          :class="{
            'is-active': scenario === card.key,
            'is-disabled': !card.enabled
          }"
          @click="card.enabled && onScenarioChange(card.key)"
        >
          <div class="scenario-card__title">{{ card.title }}</div>
          <div class="scenario-card__desc">
            {{ card.enabled ? card.desc : card.disabledReason }}
          </div>
        </div>
      </div>

      <!-- A · 任命职务 -->
      <el-form v-if="scenario === 'appoint'" label-width="96px" class="mt-4">
        <el-form-item label="组织" required>
          <el-select
            v-model="appointForm.organizationId"
            filterable
            placeholder="选择队/组"
            class="w-full"
          >
            <el-option
              v-for="o in orgOptions"
              :key="o.id"
              :label="o.label"
              :value="o.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="职务" required>
          <el-select
            v-model="appointForm.positionId"
            filterable
            placeholder="选择职务（在「队务设置 → 职务定义」维护）"
            class="w-full"
          >
            <el-option
              v-for="p in positionOptions"
              :key="p.id"
              :label="p.label"
              :value="p.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="任期开始" required>
          <el-date-picker
            v-model="appointForm.startedAt"
            type="date"
            value-format="YYYY-MM-DD"
            class="w-full"
          />
        </el-form-item>
        <el-form-item label="兼任">
          <el-switch v-model="appointForm.isConcurrent" />
          <span class="form-hint">TA 已有其他职务、此为兼任时打开</span>
        </el-form-item>
      </el-form>

      <div v-else-if="scenario === 'global-role'" class="mt-4">
        <el-alert
          v-if="memberDetailLoaded && !memberUserId"
          type="warning"
          show-icon
          :closable="false"
          title="该队员还没有登录账号——业务角色授予的是登录账号。请先到其档案页开通账号，再回来授权。"
        />
        <el-form v-else label-width="96px">
          <el-form-item label="业务角色" required>
            <el-select
              v-model="globalForm.roleCode"
              filterable
              placeholder="选择要授予的角色"
              class="w-full"
            >
              <el-option
                v-for="r in roleOptions"
                :key="r.id"
                :label="r.label"
                :value="r.code"
              />
            </el-select>
          </el-form-item>
        </el-form>
      </div>
    </div>

    <!-- 第 3 步 · 预演确认 -->
    <div v-else>
      <el-skeleton v-if="previewLoading" animated :rows="3" />
      <template v-else-if="previewRan">
        <el-alert
          v-if="previewValid"
          type="success"
          show-icon
          :closable="false"
          title="系统检查通过，可以提交"
          class="mb-3"
        />
        <el-alert
          v-else
          type="error"
          show-icon
          :closable="false"
          title="系统检查发现问题，暂不能提交"
          class="mb-3"
        />
        <p class="summary-line">{{ summaryText }}</p>
        <ul v-if="previewIssues.length" class="issue-list">
          <li v-for="(issue, i) in previewIssues" :key="i">
            {{ issue.message }}
          </li>
        </ul>
        <el-alert
          v-if="scenario === 'appoint'"
          type="info"
          show-icon
          :closable="false"
          class="mt-3"
          title="任命生效后，TA 会按「职务 → 角色」规则自动获得对应管理权限；换届撤销任命即自动失权。"
        />
      </template>
    </div>

    <template #footer>
      <el-button v-if="step > 1" :disabled="submitting" @click="back">
        上一步
      </el-button>
      <el-button
        v-if="step < 3"
        type="primary"
        :disabled="!canNext"
        @click="next"
      >
        下一步
      </el-button>
      <el-button
        v-else
        type="primary"
        :loading="submitting"
        :disabled="!previewRan || !previewValid"
        @click="submit"
      >
        确认授权
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped lang="scss">
.scenario-list {
  display: flex;
  gap: 10px;
}

.scenario-card {
  flex: 1;
  padding: 12px;
  cursor: pointer;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  transition: border-color 0.15s;

  &.is-active {
    background: var(--el-color-primary-light-9);
    border-color: var(--el-color-primary);
  }

  &.is-disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  .scenario-card__title {
    font-size: 14px;
    font-weight: 600;
  }

  .scenario-card__desc {
    margin-top: 4px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--el-text-color-secondary);
  }
}

.form-hint {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.summary-line {
  margin: 0 0 8px;
  font-size: 14px;
  line-height: 1.7;
}

.issue-list {
  padding-left: 18px;
  margin: 4px 0;

  li {
    margin: 4px 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--el-color-error);
    list-style: disc;
  }
}
</style>
