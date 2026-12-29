<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import { isCurrentSessionEpoch, recentSessionEpoch } from "@/utils/auth";
import { message } from "@/utils/message";
import {
  getPositionAssignments,
  type PositionAssignmentItem
} from "@/api/srvf-position-assignment";
import {
  getUserRbacRoles,
  revokeUserRbacRole,
  roleBizErrorMessage,
  type UserRoleItem
} from "@/api/srvf-role";
import {
  getRoleBindingsPage,
  PRINCIPAL_TYPE_LABEL,
  ROLE_BINDING_EFFECTIVE_META,
  roleBindingEffectiveState,
  type RoleBindingItem
} from "@/api/srvf-role-binding";
import { forEachVisible } from "@/srvf-kit/utils/page-reads";
import { openAppointment } from "../base-data/organizations/appointment";
import { globalAllowed } from "@/views/srvf/menu-access";
import type { AccessSubject } from "./access";
import {
  readAllPages,
  accessPrincipals,
  withoutDuplicateGlobals
} from "./access-data";
import GlobalRoleForm from "./global-role-form.vue";
import { useBindingScopeLabels } from "../org-hr/role-bindings/utils/scope-labels";
import {
  useBindingCreation,
  type BindingTarget
} from "../org-hr/role-bindings/utils/create-binding";

const { subject } = defineProps<{ subject: AccessSubject }>();
const emit = defineEmits<{ assigned: []; dismiss: [] }>();
const positions = ref<PositionAssignmentItem[]>([]);
const roles = ref<UserRoleItem[]>([]);
const bindings = ref<RoleBindingItem[]>([]);
const loading = ref(false);
const failed = ref<string[]>([]);
const granting = ref(false);
const revoking = ref(false);
const canReadPositions = globalAllowed("position-assignment.read.record");
const canReadGlobal = globalAllowed("rbac.user-role.read");
const canReadBindings = globalAllowed("role-binding.read.record");
const canManageScopes =
  canReadBindings && globalAllowed("role-binding.create.record");
const canGrantGlobal =
  !!subject.userId && globalAllowed("rbac.user-role.create");
const canGrant = canGrantGlobal || canManageScopes;
const extraRoles = computed(() =>
  withoutDuplicateGlobals(bindings.value, roles.value)
);
const epoch = recentSessionEpoch.value;
let generation = 0;
let disposed = false;
const active = () => !disposed && isCurrentSessionEpoch(epoch);
watch(recentSessionEpoch, () => {
  disposed = true;
  emit("dismiss");
});
onBeforeUnmount(() => {
  disposed = true;
});

const { loadLabels, clearLabels, bindingScopeLabel } = useBindingScopeLabels();
const { openCreateDialog, opening } = useBindingCreation(active, () => {
  granting.value = false;
  void load();
});
const targets = computed<BindingTarget[]>(() => {
  const options: BindingTarget[] = [];
  if (subject.memberId)
    options.push({
      type: "MEMBER",
      id: subject.memberId,
      label: subject.label
    });
  if (subject.userId)
    options.push({ type: "USER", id: subject.userId, label: subject.label });
  for (const item of positions.value) {
    if (item.position?.name && item.organization?.name)
      options.push({
        type: "POSITION_ASSIGNMENT",
        id: item.id,
        label:
          subject.label +
          " · " +
          item.organization.name +
          " / " +
          item.position.name
      });
  }
  return options;
});
function principalText(item: RoleBindingItem) {
  if (item.principalType !== "POSITION_ASSIGNMENT")
    return PRINCIPAL_TYPE_LABEL[item.principalType];
  const position = positions.value.find(p => p.id === item.principalId);
  return position?.position?.name ?? "任职";
}

async function load() {
  const round = ++generation;
  const current = () => active() && round === generation;
  loading.value = true;
  clearLabels();
  failed.value = [];
  roles.value = [];
  bindings.value = [];
  positions.value = [];
  async function readPositions() {
    if (!subject.memberId || !canReadPositions) return;
    const memberId = subject.memberId;
    try {
      const items = await readAllPages(
        page =>
          getPositionAssignments({
            memberId,
            page,
            pageSize: 100,
            effectiveOnly: true,
            expand: "position,organization"
          }),
        current
      );
      if (current())
        positions.value = items.filter(row => row.memberId === memberId);
    } catch {
      if (current()) failed.value.push("在任职务");
    }
  }
  async function readGlobal() {
    if (!subject.userId || !canReadGlobal) return;
    try {
      const result = await getUserRbacRoles(subject.userId);
      if (result.code !== 0 || !Array.isArray(result.data)) throw Error();
      if (current()) roles.value = result.data;
    } catch {
      if (current()) failed.value.push("账号角色");
    }
  }
  await Promise.all([readPositions(), readGlobal()]);
  if (current() && canReadBindings) {
    const principals = accessPrincipals(subject, positions.value);
    await forEachVisible(principals, current, async ({ type, id }) => {
      try {
        const list = await readAllPages(
          page =>
            getRoleBindingsPage({
              principalType: type,
              principalId: id,
              page,
              pageSize: 100,
              expand: "role"
            }),
          current
        );
        if (current())
          bindings.value.push(
            ...list.filter(
              item => item.principalType === type && item.principalId === id
            )
          );
      } catch {
        if (current() && !failed.value.includes("范围角色"))
          failed.value.push("范围角色");
      }
    });
  }
  if (current()) {
    loading.value = false;
    loadLabels(extraRoles.value, current);
  }
}

function appoint() {
  if (!subject.memberId || !active()) return;
  openAppointment({
    member: { id: subject.memberId, label: subject.label },
    onAssigned: () => {
      if (!active()) return;
      emit("assigned");
      void load();
    }
  });
}
function grant() {
  granting.value = !granting.value;
}

function scopedLink(type: "USER" | "MEMBER", id: string) {
  return {
    path: "/srvf/org-hr/role-bindings",
    query: { principalType: type, principalId: id }
  };
}

async function revoke(row: UserRoleItem) {
  if (
    !subject.userId ||
    revoking.value ||
    !globalAllowed("rbac.user-role.delete")
  )
    return;
  revoking.value = true;
  try {
    const confirmed = await ElMessageBox.confirm(
      "确认撤销「" +
        subject.label +
        "」的全队角色「" +
        row.roleDisplayName +
        "」？",
      "撤销角色",
      {
        confirmButtonText: "确认撤销",
        cancelButtonText: "取消",
        type: "warning"
      }
    ).then(
      () => true,
      () => false
    );
    if (!confirmed || !active()) return;
    const result = await revokeUserRbacRole(subject.userId, row.roleId);
    if (!active()) return;
    if (result.code !== 0) throw Error();
    message("已撤销角色", { type: "success" });
    await load();
  } catch (error: unknown) {
    message(roleBizErrorMessage(error, "撤销失败"), { type: "error" });
  } finally {
    revoking.value = false;
  }
}
onMounted(load);
</script>

<template>
  <div class="access-panel">
    <h2 class="srvf-section-title">{{ subject.label }}</h2>
    <div class="flex flex-wrap items-center gap-2">
      <el-button
        v-if="globalAllowed('position-assignment.create.record')"
        type="primary"
        :disabled="!subject.memberId || !canReadPositions"
        @click="appoint"
        >任命职务</el-button
      >
      <el-button
        v-if="canGrant"
        type="primary"
        plain
        :aria-expanded="granting"
        @click="grant"
        >授予角色</el-button
      >
      <el-button link :loading="loading" @click="load">刷新</el-button>
    </div>
    <p v-if="!subject.memberId">此账号尚未关联队员，请先关联队员再任命职务。</p>
    <p
      v-else-if="
        globalAllowed('position-assignment.create.record') && !canReadPositions
      "
    >
      需要任职读取权限才能预检任命。
    </p>
    <p v-if="!subject.userId">尚未开通登录账号，无法授予账号的全队角色。</p>
    <div v-if="granting">
      <GlobalRoleForm
        v-if="canGrantGlobal && subject.userId"
        :user-id="subject.userId"
        :label="subject.label"
        @granted="
          granting = false;
          load();
        "
      />
      <div v-if="canManageScopes">
        <p>
          只管理指定组织、活动或其他范围时，选择授权对象，再设置范围和任期。
        </p>
        <div class="mt-2 flex flex-wrap gap-2">
          <el-button
            v-for="target in targets"
            :key="target.type + target.id"
            :loading="opening"
            @click="openCreateDialog(target)"
          >
            {{
              target.type === "POSITION_ASSIGNMENT"
                ? target.label
                : target.type === "USER"
                  ? "按账号授权"
                  : "按队员授权"
            }}
          </el-button>
        </div>
      </div>
    </div>
    <el-alert
      v-if="failed.length"
      :title="failed.join('、') + '读取失败，请刷新核对'"
      type="warning"
      :closable="false"
    />
    <div v-loading="loading">
      <section>
        <h3 class="srvf-subtitle">当前任职</h3>
        <el-empty
          v-if="!canReadPositions"
          class="srvf-empty-compact"
          description="没有查看任职的权限"
        />
        <el-empty
          v-else-if="
            !positions.length && !failed.includes('在任职务') && !loading
          "
          class="srvf-empty-compact"
          description="暂无在任职务"
        />
        <div v-for="row in positions" :key="row.id" class="access-row">
          <strong>{{ row.position?.name || "职务名称不可用" }}</strong>
          <span>{{ row.organization?.name || "组织名称不可用" }}</span>
          <el-tag v-if="row.isConcurrent" size="small">兼任</el-tag>
        </div>
      </section>
      <section>
        <h3 class="srvf-subtitle">已授业务角色</h3>
        <el-empty
          v-if="!canReadBindings && !canReadGlobal"
          class="srvf-empty-compact"
          description="没有查看角色的权限"
        />
        <el-empty
          v-else-if="
            !roles.length && !extraRoles.length && !failed.length && !loading
          "
          class="srvf-empty-compact"
          description="暂无可见业务角色"
        />
        <div v-for="row in roles" :key="row.id" class="access-row">
          <strong>{{ row.roleDisplayName }}</strong
          ><span>账号 · 全队</span>
          <el-button
            v-if="globalAllowed('rbac.user-role.delete')"
            link
            type="danger"
            :disabled="revoking"
            @click="revoke(row)"
            >撤销</el-button
          >
        </div>
        <div v-for="row in extraRoles" :key="row.id" class="access-row">
          <strong>{{ row.role?.displayName || "角色名称不可用" }}</strong>
          <span>{{ principalText(row) }} · {{ bindingScopeLabel(row) }}</span>
          <el-tag
            v-if="ROLE_BINDING_EFFECTIVE_META[roleBindingEffectiveState(row)]"
            type="info"
          >
            {{
              ROLE_BINDING_EFFECTIVE_META[roleBindingEffectiveState(row)]?.text
            }}
          </el-tag>
        </div>
        <p v-if="canReadBindings && subject.memberId && !canReadPositions">
          没有任职读取权限，未列出随职务授予的角色。
        </p>
        <p v-if="canReadGlobal && !canReadBindings">
          仅显示当前可读的全队角色。
        </p>
      </section>
    </div>
    <div v-if="canReadBindings" class="flex flex-wrap items-center gap-4">
      <span>队务设置 · 角色绑定</span>
      <RouterLink
        v-if="subject.userId"
        class="srvf-list-link"
        :to="scopedLink('USER', subject.userId)"
        @click="emit('dismiss')"
        >账号授权范围</RouterLink
      >
      <RouterLink
        v-if="subject.memberId"
        class="srvf-list-link"
        :to="scopedLink('MEMBER', subject.memberId)"
        @click="emit('dismiss')"
        >队员授权范围</RouterLink
      >
    </div>
  </div>
</template>

<style scoped>
.access-panel {
  display: grid;
  gap: 16px;
}

.access-panel h3 {
  margin-bottom: 8px;
}

.access-panel section {
  padding: 16px 0;
  border-top: 1px solid var(--el-border-color-lighter);
}

.access-panel p {
  color: var(--el-text-color-secondary);
}

.access-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  padding: 5px 0;
}

.access-row strong {
  min-width: 140px;
}
</style>
