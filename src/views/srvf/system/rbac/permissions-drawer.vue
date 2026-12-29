<script setup lang="ts">
import { getPermissionCatalogLabels } from "../permissions/utils/catalog";
import { businessMessage, bizErrorMessage } from "@/api/srvf-error";
import { ElMessageBox } from "element-plus";
import { computed, onBeforeUnmount, ref, onMounted } from "vue";
import { message } from "@/utils/message";
import { globalAllowed } from "@/views/srvf/menu-access";
import { recentSessionEpoch } from "@/utils/auth";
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
const labels = ref<Awaited<ReturnType<typeof getPermissionCatalogLabels>>>();
const targetKeys = ref<string[]>([]);
const canReadCatalog = computed(() => globalAllowed("rbac.permission.read"));
const mayEditRole = computed(
  () =>
    snapshot.value?.editPolicy.canEdit &&
    ROLE_PERMISSION_WRITE_CODES.every(globalAllowed)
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
    return "系统自带的角色权限不能在这里修改。";
  }
  if (!snapshot.value?.editPolicy.canEdit) return "该角色的权限只能查看。";
  if (!mayEditRole.value) return "修改须同时具备授予权限和撤销权限的资格。";
  if (!canReadCatalog.value) return "无权读取权限清单，仅可查看已分配权限。";
  return "权限清单加载失败，仅可查看已分配权限。请重新打开抽屉重试。";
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
    if (code !== 0) throw new Error("读取权限清单失败");
    codes.push(...data.items.map(item => item.code));
    if (data.items.length < PAGE_SIZE || codes.length >= data.total)
      return codes;
  }
}

async function loadSnapshot() {
  snapshot.value = undefined;
  const result = await getRolePermissionSet(props.role.id);
  if (result.code !== 0) throw new Error("读取角色权限失败");
  snapshot.value = result.data;
  targetKeys.value = [...result.data.permissionCodes];
}

async function loadData() {
  loading.value = true;
  try {
    await loadSnapshot();
    if (canReadCatalog.value) {
      // 名称只用于展示。无目录权限时仍可读取既有授权，不改变可编辑范围。
      const [names, codes] = await Promise.all([
        getPermissionCatalogLabels().catch(() => undefined),
        mayEditRole.value ? fetchCatalogCodes() : undefined
      ]);
      labels.value = names;
      catalogCodes.value = codes;
    }
  } catch (error) {
    message(bizErrorMessage(error, "加载权限失败"), { type: "error" });
  } finally {
    loading.value = false;
  }
}

// 现有权限即使不在目录中也不能被静默丢掉。
const allCodes = computed(() => [
  ...new Set([
    ...(catalogCodes.value ?? []),
    ...(snapshot.value?.permissionCodes ?? [])
  ])
]);

function describe(code: string) {
  const item = labels.value?.get(code);
  if (item?.displayName) {
    return [item.displayName, item.businessDescription]
      .filter(Boolean)
      .join("，");
  }
  const index = allCodes.value.indexOf(code);
  return index < 0
    ? "权限名称暂不可用"
    : `第 ${index + 1} 项权限（名称暂不可用）`;
}

const transferData = computed(() =>
  allCodes.value.map(code => ({
    key: code,
    label: describe(code),
    disabled: loading.value || saving.value
  }))
);

async function handleRejection(code: number | undefined, detail: string) {
  if (code === 30111) {
    try {
      await loadSnapshot();
      message("其他人刚修改了权限，已刷新。请重新核对并选择后再提交。", {
        type: "warning"
      });
    } catch {
      message("其他人刚修改了权限，刷新失败，请关闭抽屉后重新打开。", {
        type: "error"
      });
    }
    return;
  }
  message(
    code === STEP_UP_INVALID || code === STEP_UP_REQUIRED
      ? "本次身份验证已失效，请重新验证后再保存。"
      : businessMessage(code, detail, "无法保存权限，请核对后重试"),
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
    message("最多可以选择 100 项权限，请调整后重试。", { type: "error" });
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
        message("身份验证没有成功，请重新验证。", { type: "error" });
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
        `新增：${added.map(item => describe(item.code)).join("\n") || "无"}`,
        `撤销：${removed.map(item => describe(item.code)).join("\n") || "无"}`,
        `该角色当前有 ${impact.totalGrantCount} 条生效中的授权记录。`
      ].join("\n"),
      "确认权限变更",
      {
        confirmButtonText: "保存",
        cancelButtonText: "取消",
        type: "warning",
        customStyle: {
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          maxHeight: "80vh",
          overflowY: "auto"
        }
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
    message("权限已保存", { type: "success" });
    return true;
  } catch (error) {
    if (stillCurrent()) {
      await handleRejection(
        errorCode(error),
        roleBizErrorMessage(error, "保存权限失败")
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
        filter-placeholder="搜索权限名称或说明"
      >
        <template #default="{ option }"
          ><span :title="option.label">{{ option.label }}</span></template
        >
      </el-transfer>
      <template v-else>
        <ul v-if="snapshot.permissionCodes.length">
          <li v-for="code in snapshot.permissionCodes" :key="code">
            {{ describe(code) }}
          </li>
        </ul>
        <el-empty
          v-else
          class="srvf-empty-compact"
          description="还没有分配权限"
        />
      </template>
      <details v-if="transferData.length" class="mt-3">
        <summary>技术详情（仅排查用）</summary>
        <div v-for="item in transferData" :key="item.key">
          {{ item.label }} · <code>{{ item.key }}</code>
        </div>
      </details>
    </template>
  </div>
</template>

<style scoped>
:deep(.el-transfer) {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 10px;
  align-items: center;
}

:deep(.el-transfer-panel) {
  width: 100%;
}

:deep(.el-transfer__buttons) {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0;
}

:deep(.el-transfer__buttons .el-button) {
  margin: 0;
}

@media (width > 640px) {
  :deep(.el-transfer) {
    --el-transfer-panel-body-height: clamp(278px, 60vh, 640px);
  }
}

@media (width <= 640px) {
  :deep(.el-transfer) {
    grid-template-columns: minmax(0, 1fr);
  }

  :deep(.el-transfer__buttons) {
    flex-direction: row;
    justify-content: center;
  }

  :deep(.el-transfer__buttons .el-icon) {
    transform: rotate(90deg);
  }
}

:deep(.el-transfer-panel__item.el-checkbox) {
  height: auto;
  padding-block: 6px;
}

:deep(.el-transfer-panel__item.el-checkbox .el-checkbox__label) {
  line-height: 1.5;
  white-space: normal;
}
</style>
