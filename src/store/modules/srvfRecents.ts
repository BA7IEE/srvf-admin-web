import { defineStore } from "pinia";
import { computed, shallowRef, watch } from "vue";
import {
  store,
  router,
  storageLocal,
  responsiveStorageNameSpace
} from "../utils";
import { findRouteByPath, isOneOfArray } from "@/router/utils";
import { getRecentAccountId, hasPerms, recentSessionEpoch } from "@/utils/auth";
import { usePermissionStoreHook } from "./permission";
import { useUserStoreHook } from "./user";

/** 全局实体搜索（SrvfGlobalSearch）覆盖的实体类型 */
export type SrvfRecentEntityType =
  | "member"
  | "activity"
  | "organization"
  | "content";

/** 一条「最近访问」记录：跳作战室/列表页时写入，跨标签页关闭持久 */
export interface SrvfRecentEntity {
  type: SrvfRecentEntityType;
  id: string;
  /** 展示主标题（如队员姓名 / 活动标题） */
  title: string;
  /** 展示副标题（如队员编号 / 活动时间），可选 */
  subtitle?: string;
  /** 命中作战室路由（member/activity）时传 name+params；无详情路由的类型（org/content）留空 */
  routeName?: string;
  routeParams?: Record<string, string>;
  /** 兜底跳转路径，任何类型都必须有 */
  path: string;
  visitedAt: number;
}

const MAX_ITEMS = 15;

const RECENT_NAVIGATION = {
  member: {
    menu: "/srvf/members-domain/members",
    detail: "SrvfMemberCockpit",
    permission: "member.read.record"
  },
  activity: {
    menu: "/srvf/activities-domain/activities",
    detail: "SrvfActivityCockpit"
  },
  organization: {
    menu: "/srvf/base-data/organizations",
    permission: "org.read.node"
  },
  content: {
    menu: "/srvf/content-domain/contents",
    permission: "content.read.record"
  }
} as const;

function accountKey(account: string) {
  // Never read or migrate the old, unowned key.
  return `${responsiveStorageNameSpace()}srvf-recents:v2:${encodeURIComponent(account)}`;
}

export const useSrvfRecentsStore = defineStore("srvf-recents", () => {
  const navigation = usePermissionStoreHook();
  const user = useUserStoreHook();
  let account: string | undefined;
  const history = shallowRef<SrvfRecentEntity[]>([]);

  watch(
    recentSessionEpoch,
    () => {
      account = getRecentAccountId();
      history.value = [];
      if (!account) return;
      const saved = storageLocal().getItem<SrvfRecentEntity[]>(
        accountKey(account)
      );
      if (Array.isArray(saved)) history.value = saved.slice(0, MAX_ITEMS);
    },
    { immediate: true, flush: "sync" }
  );

  function isAllowed(item: Omit<SrvfRecentEntity, "visitedAt">) {
    if (!item || !Object.hasOwn(RECENT_NAVIGATION, item.type)) return false;
    const target = RECENT_NAVIGATION[item.type];
    if ("permission" in target && !hasPerms(target.permission)) return false;
    if (!findRouteByPath(target.menu, navigation.wholeMenus)) return false;

    const detail = "detail" in target ? target.detail : undefined;
    if (
      item.routeName !== detail ||
      item.path !== (detail ? `${target.menu}/${item.id}` : target.menu) ||
      (detail && item.routeParams?.id !== item.id)
    ) {
      return false;
    }
    const route = router.resolve(item.path);
    return (
      route.matched.length > 0 &&
      (!detail || route.name === detail) &&
      route.matched.every(
        ({ meta }) =>
          isOneOfArray(meta.roles, user.roles) &&
          (!meta.auths?.length || hasPerms(meta.auths))
      )
    );
  }

  const items = computed(() => history.value.filter(isAllowed));

  function contains(item: Omit<SrvfRecentEntity, "visitedAt">) {
    return (
      !!account &&
      account === getRecentAccountId() &&
      items.value.includes(item as SrvfRecentEntity)
    );
  }

  function record(entity: Omit<SrvfRecentEntity, "visitedAt">) {
    if (!account || account !== getRecentAccountId() || !isAllowed(entity))
      return;
    const deduped = history.value.filter(
      item => item && !(item.type === entity.type && item.id === entity.id)
    );
    deduped.unshift({ ...entity, visitedAt: Date.now() });
    history.value = deduped.slice(0, MAX_ITEMS);
    storageLocal().setItem(accountKey(account), history.value);
  }

  return { items, contains, record };
});

export function useSrvfRecentsStoreHook() {
  return useSrvfRecentsStore(store);
}
