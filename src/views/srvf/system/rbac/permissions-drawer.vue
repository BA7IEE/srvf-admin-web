<script setup lang="ts">
import { bizErrorMessage } from "@/api/srvf-error";
import { ElMessageBox } from "element-plus";
import { computed, onBeforeUnmount, ref, onMounted } from "vue";
import { message } from "@/utils/message";
import { hasPerms, recentSessionEpoch } from "@/utils/auth";
import { getPermissions } from "@/api/srvf-permission";
import {
  confirmRolePermissionChange,
  getRolePermissionSet,
  previewRolePermissionSet,
  replaceRolePermissionSet,
  roleBizErrorMessage,
  ROLE_PERMISSION_WRITE_CODES,
  type ReplaceRolePermissionsBody,
  type RoleItem,
  type RolePermissionSet
} from "@/api/srvf-role";

defineOptions({ name: "SrvfRolePermissionsDrawer" });

const props = defineProps<{ role: RoleItem }>();
const loading = ref(false);
const saving = ref(false);
const snapshot = ref<RolePermissionSet>();
const catalogCodes = ref<string[]>();
const targetKeys = ref<string[]>([]);
const canReadCatalog = computed(() => hasPerms("rbac.permission.read"));
const mayEditRole = computed(
  () =>
    snapshot.value?.editPolicy.canEdit && hasPerms(ROLE_PERMISSION_WRITE_CODES)
);
const canEdit = computed(
  () =>
    mayEditRole.value &&
    canReadCatalog.value &&
    catalogCodes.value !== undefined
);
const readOnlyReason = computed(() => {
  if (
    snapshot.value?.editPolicy.readOnlyReason ===
    "SYSTEM_ROLE_PERMISSION_SET_RELEASE_MANAGED"
  ) {
    return "内置角色的权限随版本发布维护，不可在此修改。";
  }
  if (!snapshot.value?.editPolicy.canEdit) return "该角色的权限集只读。";
  if (!mayEditRole.value) return "修改须同时具备权限点分配和撤销权限。";
  if (!canReadCatalog.value) return "无权读取权限点目录，仅可查看已分配权限。";
  return "权限点目录加载失败，仅可查看已分配权限。请重新打开抽屉重试。";
});

const PAGE_SIZE = 100;
const MAX_TARGET_SIZE = 100;
const STEP_UP_REQUIRED = 30112;
const STEP_UP_INVALID = 10008;
let disposed = false;

function errorCode(error: unknown) {
  return (error as { response?: { data?: { code?: number } } })?.response?.data
    ?.code;
}

async function fetchCatalogCodes() {
  const codes: string[] = [];
  for (let page = 1; ; page++) {
    const { code, data } = await getPermissions({ page, pageSize: PAGE_SIZE });
    if (code !== 0) throw new Error("读取权限点目录失败");
    codes.push(...data.items.map(item => item.code));
    if (data.items.length < PAGE_SIZE || codes.length >= data.total)
      return codes;
  }
}

async function loadSnapshot() {
  snapshot.value = undefined;
  const result = await getRolePermissionSet(props.role.id);
  if (result.code !== 0) throw new Error("读取角色权限集失败");
  snapshot.value = result.data;
  targetKeys.value = [...result.data.permissionCodes];
}

async function loadData() {
  loading.value = true;
  try {
    await loadSnapshot();
    if (mayEditRole.value && canReadCatalog.value) {
      catalogCodes.value = await fetchCatalogCodes();
    }
  } catch (error) {
    message(bizErrorMessage(error, "加载权限点数据失败"), { type: "error" });
  } finally {
    loading.value = false;
  }
}

// 现有权限即使不在目录中也不能被静默丢掉。
const transferData = computed(() =>
  [
    ...new Set([
      ...(catalogCodes.value ?? []),
      ...(snapshot.value?.permissionCodes ?? [])
    ])
  ].map(code => ({
    key: code,
    label: code,
    disabled: loading.value || saving.value
  }))
);

async function handleRejection(code: number | undefined, detail: string) {
  if (code === 30111) {
    try {
      await loadSnapshot();
      message(
        "权限集发生版本冲突，已读取最新权限。请重新核对并选择后再提交。",
        {
          type: "warning"
        }
      );
    } catch {
      message("权限集发生版本冲突，读取最新权限失败，请关闭抽屉后重新打开。", {
        type: "error"
      });
    }
    return;
  }
  message(
    code === STEP_UP_INVALID || code === STEP_UP_REQUIRED
      ? "本次身份验证已失效，请重新验证后再保存。"
      : detail,
    { type: "error" }
  );
}

/** true = 已保存，false = 无改动或只读，undefined = 保持抽屉打开。 */
async function save(): Promise<boolean | undefined> {
  const current = snapshot.value;
  if (!current || loading.value || saving.value) return;
  if (!canEdit.value) return false;

  const permissionCodes = [...new Set(targetKeys.value)].sort();
  if (
    permissionCodes.length === current.permissionCodes.length &&
    permissionCodes.every(code => current.permissionCodes.includes(code))
  )
    return false;
  if (permissionCodes.length > MAX_TARGET_SIZE) {
    message("目标权限集最多可包含 100 项，请调整后重试。", { type: "error" });
    return;
  }

  const body: ReplaceRolePermissionsBody = {
    permissionCodes,
    expectedRevision: current.permissionRevision
  };
  const roleId = props.role.id;
  const session = recentSessionEpoch.value;
  const stillCurrent = () =>
    !disposed &&
    session === recentSessionEpoch.value &&
    props.role.id === roleId &&
    snapshot.value === current &&
    canEdit.value;

  saving.value = true;
  try {
    let preview = await previewRolePermissionSet(roleId, body);
    if (!stillCurrent()) return;

    let proofExpiresAt: number | undefined;
    if (
      preview.data?.blockingIssues?.[0]?.bizCode === STEP_UP_REQUIRED ||
      preview.code === STEP_UP_REQUIRED
    ) {
      const prompt = await ElMessageBox.prompt(
        "此权限变更需确认身份。请输入当前登录账号的密码。",
        "验证当前密码",
        {
          inputType: "password",
          inputPlaceholder: "当前密码",
          inputValidator: value => value.length > 0 || "请输入当前密码",
          confirmButtonText: "验证",
          cancelButtonText: "取消",
          closeOnClickModal: false,
          type: "warning"
        }
      ).catch(() => undefined);
      if (!prompt || !stillCurrent()) return;

      const proof = await confirmRolePermissionChange(
        roleId,
        body,
        prompt.value
      ).catch(error => {
        if (stillCurrent()) {
          const detail =
            errorCode(error) === STEP_UP_INVALID
              ? "当前密码验证未通过，请重新输入密码。"
              : bizErrorMessage(error, "身份验证失败");
          message(detail, { type: "error" });
        }
      });
      if (!proof || !stillCurrent()) return;
      proofExpiresAt = Date.parse(proof.data?.expiresAt);
      if (
        proof.code !== 0 ||
        !proof.data?.stepUpToken ||
        !Number.isFinite(proofExpiresAt)
      ) {
        message("未取得有效的身份验证凭据，请重新验证。", { type: "error" });
        return;
      }
      body.stepUpToken = proof.data.stepUpToken;
      preview = await previewRolePermissionSet(roleId, body);
      if (!stillCurrent()) return;
    }

    if (preview.code !== 0 || !preview.data?.valid || !preview.data?.outcome) {
      const issue = preview.data?.blockingIssues?.[0];
      await handleRejection(
        issue?.bizCode ?? preview.code,
        issue?.message ?? "权限变更预览失败"
      );
      return;
    }
    const { added, removed, impact } = preview.data.outcome;
    const confirmed = await ElMessageBox.confirm(
      [
        `新增：${added.map(item => item.code).join("、") || "无"}`,
        `撤销：${removed.map(item => item.code).join("、") || "无"}`,
        `该角色当前有 ${impact.totalGrantCount} 条有效授予。`
      ].join("\n"),
      "确认权限变更",
      {
        confirmButtonText: "保存",
        cancelButtonText: "取消",
        type: "warning",
        customStyle: { whiteSpace: "pre-wrap", overflowWrap: "anywhere" }
      }
    ).then(
      () => true,
      () => false
    );
    if (!confirmed || !stillCurrent()) return;
    if (proofExpiresAt !== undefined && Date.now() >= proofExpiresAt) {
      await handleRejection(STEP_UP_INVALID, "");
      return;
    }

    const result = await replaceRolePermissionSet(roleId, body);
    if (!stillCurrent()) return;
    if (result.code !== 0) {
      await handleRejection(result.code, result.message);
      return;
    }
    message("权限点已保存", { type: "success" });
    return true;
  } catch (error) {
    if (stillCurrent()) {
      await handleRejection(
        errorCode(error),
        roleBizErrorMessage(error, "保存权限点失败")
      );
    }
  } finally {
    saving.value = false;
  }
}

defineExpose({ save, saving });

onMounted(loadData);
onBeforeUnmount(() => {
  disposed = true;
});
</script>

<template>
  <div v-loading="loading || saving">
    <template v-if="snapshot">
      <el-alert
        v-if="!canEdit && !loading"
        class="mb-3"
        type="info"
        show-icon
        :closable="false"
        :description="readOnlyReason"
      />
      <el-transfer
        v-if="canEdit"
        v-model="targetKeys"
        :data="transferData"
        :titles="['未分配', '已分配']"
        filterable
        filter-placeholder="搜索权限标识"
      />
      <template v-else>
        <ul v-if="snapshot.permissionCodes.length">
          <li v-for="code in snapshot.permissionCodes" :key="code">
            {{ code }}
          </li>
        </ul>
        <p v-else>未分配权限点</p>
      </template>
    </template>
  </div>
</template>
