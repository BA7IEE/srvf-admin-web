import { computed } from "vue";
import { usePermissionStoreHook } from "@/store/modules/permission";

import { visibleApprovalQueues } from "@/views/srvf/workbench/utils/queues";

// /welcome 仍是无审批队列时的引导页，沿用现有登录跳转和权限判断。
export function useWorkMenus() {
  const store = usePermissionStoreHook();
  return computed(() => {
    const startsInWorkbench = visibleApprovalQueues().length > 0;
    return store.wholeMenus.flatMap(menu => {
      if (menu.name !== "Home" && menu.path !== "/welcome") return [menu];
      if (startsInWorkbench) return [];
      // 保留无审批权限账号的工作指引，不修改路由、权限或菜单缓存。
      return [
        {
          ...menu,
          meta: { ...menu.meta, title: "开始工作" },
          children: menu.children?.map(child =>
            child.path === "/welcome"
              ? { ...child, meta: { ...child.meta, title: "开始工作" } }
              : child
          )
        }
      ];
    });
  });
}
