import { h, reactive, ref, toRaw, watch, onScopeDispose } from "vue";
import { deviceDetection } from "@pureadmin/utils";
import { formatVisibleMember } from "@/srvf-kit/utils/member-label";
import { hasPerms, recentSessionEpoch } from "@/utils/auth";
import { message } from "@/utils/message";
import {
  createRoleBinding,
  previewRoleBinding,
  roleBindingBizErrorMessage,
  type PrincipalType,
  type CreateRoleBindingBody
} from "@/api/srvf-role-binding";
import {
  addDialog,
  dialogStore,
  type DialogOptions
} from "@/components/ReDialog";
import { getRoleOptions, type RoleOptionItem } from "@/api/srvf-role";
import { getUserOptions } from "@/api/srvf-user";
import { getPositionAssignments } from "@/api/srvf-position-assignment";
import {
  getOrgOptions,
  getOrgTreeOptions,
  type OrgOptionItem
} from "@/api/srvf-organization";
import {
  collectOrganizationNames,
  organizationOptionLabel
} from "./role-binding-view";
import {
  getActivityOptions,
  type ActivityOptionItem
} from "@/api/srvf-activity";
import RoleBindingForm, { type RoleBindingFormModel } from "../form.vue";

type PrincipalOption = { id: string; label: string };

async function findPrincipals(
  type: PrincipalType,
  q?: string
): Promise<PrincipalOption[]> {
  if (type === "USER") {
    const { code, data } = await getUserOptions({ q, limit: 20 });
    if (code !== 0) throw new Error("读取账号失败");
    return data.items.map(({ id, label, username }) => ({
      id,
      label: label === username ? label : `${label}（${username}）`
    }));
  }
  if (type !== "POSITION_ASSIGNMENT") return [];
  const { code, data } = await getPositionAssignments({
    q,
    status: "ACTIVE",
    pageSize: 20,
    expand: "member,position,organization"
  });
  if (code !== 0) throw new Error("读取任职失败");
  return data.items.map(it => ({
    id: it.id,
    label: `${formatVisibleMember(it.member)} · ${it.position?.name ?? "职务名称暂不可用"} · ${it.organization?.name ?? "组织名称暂不可用"}`
  }));
}

/** 每个弹窗或抽屉独立查询，换对象类型或关键词后丢弃旧结果。 */
export function createPrincipalSearch(active: () => boolean) {
  const state = reactive({
    options: [] as PrincipalOption[],
    loading: false,
    failed: false
  });
  let generation = 0;
  function reset() {
    generation++;
    state.options = [];
    state.loading = state.failed = false;
  }
  async function search(type: PrincipalType, query: string) {
    if (!active()) return;
    const request = ++generation;
    const current = () => request === generation && active();
    state.loading = true;
    state.failed = false;
    try {
      const items = await findPrincipals(type, query.trim() || undefined);
      if (current()) state.options = items;
    } catch {
      if (current()) {
        state.options = [];
        state.failed = true;
      }
    } finally {
      if (current()) state.loading = false;
    }
  }
  return { state, reset, search };
}

export type BindingTarget = {
  type: "MEMBER" | "USER" | "POSITION_ASSIGNMENT";
  id: string;
  label: string;
};

export function bindingBody(
  form: RoleBindingFormModel,
  target?: BindingTarget
): CreateRoleBindingBody {
  const principalType = target?.type ?? form.principalType;
  const scopeType = form.scopeType;
  return {
    principalType,
    ...(principalType !== "SYSTEM"
      ? { principalId: target?.id ?? form.principalId }
      : {}),
    roleId: form.roleId,
    scopeType,
    ...(scopeType === "ORGANIZATION" || scopeType === "ORGANIZATION_TREE"
      ? { scopeOrgId: form.scopeOrgId }
      : {}),
    ...(scopeType === "ACTIVITY"
      ? { scopeActivityId: form.scopeActivityId }
      : {}),
    ...(scopeType === "RESOURCE"
      ? {
          scopeResourceType: form.scopeResourceType,
          scopeResourceId: form.scopeResourceId
        }
      : {}),
    ...(form.startedAt ? { startedAt: form.startedAt } : {}),
    ...(form.endedAt ? { endedAt: form.endedAt } : {}),
    ...(form.note ? { note: form.note } : {})
  };
}

export function useBindingCreation(
  isCurrentSession: () => boolean,
  onCreated: () => void
) {
  const ownedCreateDialogs = new Set<DialogOptions>();
  function closeOwnedDialogs() {
    for (let i = dialogStore.value.length - 1; i >= 0; i--) {
      if (ownedCreateDialogs.has(toRaw(dialogStore.value[i]))) {
        dialogStore.value.splice(i, 1);
      }
    }
    ownedCreateDialogs.clear();
  }
  watch(recentSessionEpoch, closeOwnedDialogs, { flush: "sync" });
  onScopeDispose(closeOwnedDialogs);
  /** 每次打开均重新核对选项，避免沿用失效范围或角色。 */
  const roleOptions = ref<RoleOptionItem[]>([]);
  const orgOptions = ref<OrgOptionItem[]>([]);
  const activityOptions = ref<ActivityOptionItem[]>([]);
  const opening = ref(false);

  async function ensureFormOptions() {
    roleOptions.value = [];
    orgOptions.value = [];
    activityOptions.value = [];
    const tasks: Array<Promise<void>> = [
      getRoleOptions({ limit: 100 })
        .then(({ code, data }) => {
          if (isCurrentSession() && code === 0) roleOptions.value = data.items;
        })
        .catch(() => {}),
      getOrgOptions({ limit: 100 })
        .then(async ({ code, data }) => {
          if (!isCurrentSession() || code !== 0) return;
          let names = new Map<string, string>();
          try {
            const tree = await getOrgTreeOptions();
            if (tree.code === 0) names = collectOrganizationNames(tree.data);
          } catch {
            // 目录读取失败时只使用选项本身的名称，不猜测层级。
          }
          if (!isCurrentSession()) return;
          for (const item of data.items) {
            if (!names.has(item.id)) names.set(item.id, item.label);
          }
          orgOptions.value = data.items.map(item => ({
            ...item,
            label: organizationOptionLabel(item.id, item.label, names)
          }));
        })
        .catch(() => {}),
      getActivityOptions({ limit: 100 })
        .then(({ code, data }) => {
          if (isCurrentSession() && code === 0)
            activityOptions.value = data.items;
        })
        .catch(() => {})
    ];
    await Promise.allSettled(tasks);
  }

  /** 新建：预检不通过时把 conflicts 写回同一份 ReDialog options.props（P1-C 同款两段式）。 */
  async function openCreateDialog(target?: BindingTarget) {
    if (
      opening.value ||
      !isCurrentSession() ||
      !hasPerms("role-binding.create.record") ||
      !hasPerms("role-binding.read.record")
    )
      return;
    opening.value = true;
    try {
      await ensureFormOptions();
    } finally {
      opening.value = false;
    }
    if (!isCurrentSession()) return;
    const formRef = ref<InstanceType<typeof RoleBindingForm>>();
    let closed = false;
    let saving = false;
    const active = () => !closed && isCurrentSession();
    const principalSearch = createPrincipalSearch(active);
    const initial: RoleBindingFormModel = {
      principalType: target?.type ?? "MEMBER",
      principalId: target?.id ?? "",
      roleId: "",
      scopeType: target ? "ORGANIZATION" : "GLOBAL",
      scopeOrgId: "",
      scopeActivityId: "",
      scopeResourceType: "",
      scopeResourceId: "",
      // 留空按建立时刻生效。预填本地日期会被解析为 UTC 零点。
      startedAt: "",
      endedAt: "",
      note: ""
    };
    const dialogOptions: DialogOptions = {
      title: target ? "授予指定范围角色" : "新增角色授权",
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
        principalLabel: target?.label,
        roleOptions: roleOptions.value,
        orgOptions: orgOptions.value,
        activityOptions: activityOptions.value,
        conflicts: []
      },
      contentRenderer: () =>
        h(RoleBindingForm, { ref: formRef, principalSearch }),
      beforeClose: done => {
        if (!saving) done();
      },
      closeCallBack: () => {
        closed = true;
        ownedCreateDialogs.delete(dialogOptions);
      },
      beforeSure: async (done, { options, closeLoading }) => {
        if (saving) return;
        saving = true;
        try {
          if (
            !active() ||
            !(await formRef.value
              ?.getRef()
              ?.validate()
              .catch(() => false)) ||
            !active()
          )
            return;
          const form = options.props.formInline as RoleBindingFormModel;
          const body = bindingBody(form, target);
          const preview = await previewRoleBinding(body);
          if (!active()) return;
          if (preview.code !== 0 || !preview.data)
            throw Error("暂时无法确认能否授权");
          if (preview.data.valid !== true) {
            options.props.conflicts = preview.data.conflicts;
            message("暂时无法授权，请核对范围和任期", { type: "warning" });
            return;
          }
          if (
            JSON.stringify(bindingBody(form, target)) !== JSON.stringify(body)
          ) {
            message("授权内容已变化，请重新确认", { type: "warning" });
            return;
          }
          const result = await createRoleBinding(body);
          if (!active()) return;
          if (result.code !== 0) throw Error("授予角色失败");
          message("已授予业务角色", { type: "success" });
          done();
          onCreated();
        } catch (error: unknown) {
          if (active())
            message(
              roleBindingBizErrorMessage(error, "授予角色失败，请核对授权记录"),
              { type: "error" }
            );
        } finally {
          saving = false;
          if (!closed) closeLoading();
        }
      }
    };
    ownedCreateDialogs.add(dialogOptions);
    addDialog(dialogOptions);
  }
  return { openCreateDialog, opening };
}
