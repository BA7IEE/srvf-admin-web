import { http } from "@/utils/http";
import {
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref
} from "vue";

// 新建没有可供定界的既有队员。和新建接口一致，只认直接全局授权。
export function useMemberCreateAccess() {
  const canCreate = ref(false);
  let active = false;
  let generation = 0;
  let pending: Promise<boolean> | undefined;
  async function check(stamp: number) {
    let allowed = false;
    try {
      const result = await http.request<{
        code: number;
        data: { permissions: string[] };
      }>("get", "/api/system/v1/rbac/me/permissions");
      allowed =
        result.code === 0 &&
        Array.isArray(result.data?.permissions) &&
        result.data.permissions.includes("member.create.record");
    } catch {
      // 暂时读不到时收起入口，不能拿登录时的合并码代替。
    }
    if (stamp !== generation || !active) return false;
    canCreate.value = allowed;
    return allowed;
  }
  function refreshCreateAccess() {
    if (!active) return Promise.resolve(false);
    const stamp = generation;
    pending ??= check(stamp).finally(() => {
      if (stamp === generation) pending = undefined;
    });
    return pending;
  }
  function enter() {
    if (active) return;
    active = true;
    void refreshCreateAccess();
  }
  function leave() {
    generation++;
    pending = undefined;
    active = canCreate.value = false;
  }
  onMounted(enter);
  onActivated(enter);
  onDeactivated(leave);
  onBeforeUnmount(leave);
  return { canCreate, refreshCreateAccess };
}
