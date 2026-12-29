import { getActivePinia } from "pinia";
import { defineComponent, h, ref, shallowRef, type Component } from "vue";
import { RouterLink } from "vue-router";
import { useUserStoreHook } from "@/store/modules/user";
import { usePermissionStoreHook } from "@/store/modules/permission";
import { isCurrentSessionEpoch, recentSessionEpoch } from "@/utils/auth";
import { getMyGlobalPermissions } from "@/api/srvf-authz";
import { entryAllowed } from "./entry-access";

// 登录返回的有效权限含组织任职。全局接口另核对本人直接授权，跨会话丢弃迟到响应。
const globalCodes = shallowRef<string[]>([]);
const failed = ref(false);
let epoch = -1;
let pending: Promise<void> | undefined;
function refreshGlobal() {
  const stamp = recentSessionEpoch.value;
  if (epoch === stamp && pending) return pending;
  epoch = stamp;
  failed.value = false;
  globalCodes.value = [];
  pending = Promise.resolve().then(async () => {
    try {
      if (!isCurrentSessionEpoch(stamp)) return;
      const result = await getMyGlobalPermissions();
      if (result.code !== 0 || !Array.isArray(result.data?.permissions))
        throw Error();
      if (isCurrentSessionEpoch(stamp))
        globalCodes.value = result.data.permissions;
    } catch {
      if (isCurrentSessionEpoch(stamp)) failed.value = true;
    } finally {
      if (epoch === stamp) pending = undefined;
      if (isCurrentSessionEpoch(stamp))
        usePermissionStoreHook().handleWholeMenus([]);
    }
  });
  return pending;
}

// 共用一次会话内的全局授权查询，列表不按活动逐条读权限。
export async function ensureGlobalAccess() {
  if (epoch !== recentSessionEpoch.value || failed.value) await refreshGlobal();
  else if (pending) await pending;
}

export function globalAccessFailed() {
  return isCurrentSessionEpoch(epoch) && failed.value;
}

export function globalAllowed(code: string) {
  return isCurrentSessionEpoch(epoch) && globalCodes.value.includes(code);
}

export function showEntry(path: string) {
  if (!getActivePinia()) return false;
  const { permissions, roles } = useUserStoreHook();
  if (permissions.length && epoch !== recentSessionEpoch.value)
    void refreshGlobal();
  return entryAllowed(
    path,
    permissions,
    roles,
    isCurrentSessionEpoch(epoch) ? globalCodes.value : []
  );
}

// 静态路由仍可打开。先确认全局读权，再挂载会主动查列表或消费快捷新建参数的业务页。
export function globalPage(name: string, code: string, page: Component) {
  return defineComponent({
    name,
    setup() {
      const loading = ref(true);
      async function check() {
        loading.value = true;
        await refreshGlobal();
        loading.value = false;
      }
      void check();
      return () => {
        if (loading.value) return h("p", { role: "status" }, "正在核对权限…");
        if (globalAllowed(code)) return h(page);
        return h("div", { class: "main" }, [
          h(
            "p",
            { role: "alert" },
            failed.value
              ? "权限读取失败，暂时无法确认。"
              : "当前账号暂无此项权限，请联系管理员核对。"
          ),
          h(
            "button",
            { type: "button", onClick: check, class: "mr-4" },
            "重新核对"
          ),
          h(
            RouterLink,
            { to: "/srvf/activities-domain/activities" },
            () => "返回活动列表"
          )
        ]);
      };
    }
  });
}
