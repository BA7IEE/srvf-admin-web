import { ref, shallowRef, watch } from "vue";
import { useRouter } from "vue-router";
import { displayTime } from "@/views/srvf/activities-domain/activities/simple/state";
import { useDebounceFn } from "@vueuse/core";
import { loadSearchGroup } from "./global-search-request";
import { getRecentAccountId, hasPerms, recentSessionEpoch } from "@/utils/auth";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import {
  useSrvfRecentsStoreHook,
  type SrvfRecentEntityType
} from "@/store/modules/srvfRecents";
import { formatVisibleMember } from "@/srvf-kit/utils/member-label";
import { getMembers } from "@/api/srvf-member";
import { getActivities } from "@/api/srvf-activity";
import { getOrgOptions } from "@/api/srvf-organization";
import {
  getContents,
  CONTENT_STATUS_LABEL,
  CONTENT_STATUS_TAG
} from "@/api/srvf-content";

export type SrvfStatusTagType =
  | "primary"
  | "success"
  | "info"
  | "warning"
  | "danger";

export interface SrvfSearchResultItem {
  type: SrvfRecentEntityType;
  id: string;
  title: string;
  subtitle?: string;
  /** 状态码；需配合分组的 statusLabelDict/statusTagDict 渲染，无状态概念的类型留空 */
  statusValue?: string;
  routeName?: string;
  routeParams?: Record<string, string>;
  path: string;
}

/** jump() 只需要这几个字段——SrvfSearchResultItem 和 SrvfRecentEntity 结构上都满足 */
export type SrvfJumpTarget = Pick<
  SrvfSearchResultItem,
  "type" | "id" | "title" | "subtitle" | "routeName" | "routeParams" | "path"
>;

// 旧访问记录只保存标题和路由，无法区分正式活动与私人稿。仅重用本次登录
// 从已核实的活动结果写入的对象。刷新或换号后反序列化的历史没有这份证明。
const verifiedActivities = new WeakSet<SrvfJumpTarget>();

export function visibleRecent(item: SrvfJumpTarget) {
  return item.type !== "activity" || verifiedActivities.has(item);
}

export interface SrvfSearchResultGroup {
  type: SrvfRecentEntityType;
  label: string;
  items: SrvfSearchResultItem[];
  statusLabelDict?: Record<string, string>;
  statusTagDict?: Record<string, SrvfStatusTagType>;
}

const GROUP_LABEL: Record<SrvfRecentEntityType, string> = {
  member: "队员",
  activity: "活动",
  organization: "组织",
  content: "内容"
};

/** 每类并发查询的条数上限（面板是速查入口，不做完整分页） */
const SEARCH_LIMIT = 8;

const MEMBER_STATUS_LABEL: Record<string, string> = {
  ACTIVE: "在队",
  INACTIVE: "离队"
};
const MEMBER_STATUS_TAG: Record<string, SrvfStatusTagType> = {
  ACTIVE: "success",
  INACTIVE: "info"
};

/**
 * 活动状态 code → tag 颜色，镜像 activities/utils/hook.ts 的同名映射（仅展示色；
 * 文案仍查 activity_status 字典，前端不臆造，见下方 buildActivityStatusLabelDict）。
 */
const ACTIVITY_STATUS_TAG: Record<string, SrvfStatusTagType> = {
  draft: "info",
  published: "success",
  cancelled: "danger",
  completed: "primary",
  terminated: "danger"
};
const ACTIVITY_STATUS_CODES = Object.keys(ACTIVITY_STATUS_TAG);

/**
 * 字典兜不住的状态 code → 中文，镜像 activities/utils/hook.ts 的 `STATUS_LABEL_FALLBACK`。
 * `terminated` 在后端状态机与库约束里真实存在，但 activity_status 字典种子是刻意的
 * 4 值闭集 → 字典查不到它。这里只补展示用中文，后端补进字典后本表自动失效。
 */
const ACTIVITY_STATUS_LABEL_FALLBACK: Record<string, string> = {
  terminated: "已终止"
};

/**
 * 全局实体搜索（P2-1）：按类型并发查队员/活动/组织/内容，分组返回。
 *
 * 搜索源以当前 `/api/docs-json` 契约为准，与任务书表格有出入（已核实、按现状收窄）：
 * - 组织：列表端点 `getOrganizations` 无 `q`，改用轻量投影 `getOrgOptions`（q 命中 name+code）；
 * - 内容：字段名是 `keyword`，不是 `q`；
 * - 通知：`NotificationListQuery` 没有任何关键词字段，本轮不纳入（不臆造参数）；
 * - 招新：任务书标注可选，本轮不纳入。
 *
 * 每类查询前先 `hasPerms` 预判（活动列表端点无 RBAC 读码，登录即可调，不设门）；
 * 无权分组省略；其他读取失败由面板提示，同时保留已返回的分组。
 */
export function useSrvfGlobalSearch() {
  const router = useRouter();
  const recents = useSrvfRecentsStoreHook();
  const dict = useSrvfDictStoreHook();
  dict.ensureTypes(["activity_status"]);

  const keyword = ref("");
  const loading = ref(false);
  const groups = shallowRef<SrvfSearchResultGroup[]>([]);
  const searchFailed = ref(false);
  let generation = 0;

  function buildActivityStatusLabelDict(): Record<string, string> {
    return Object.fromEntries(
      ACTIVITY_STATUS_CODES.map(code => {
        // dict.label 查不到时原样返回入参 code，据此判断是否要用本地兜底
        const fromDict = dict.label("activity_status", code);
        return [
          code,
          fromDict === code
            ? (ACTIVITY_STATUS_LABEL_FALLBACK[code] ?? code)
            : fromDict
        ];
      })
    );
  }

  function searchMembers(q: string) {
    if (!hasPerms("member.read.record")) return null;
    return loadSearchGroup(
      () => getMembers({ q, pageSize: SEARCH_LIMIT }),
      (items): SrvfSearchResultGroup => ({
        type: "member",
        label: GROUP_LABEL.member,
        statusLabelDict: MEMBER_STATUS_LABEL,
        statusTagDict: MEMBER_STATUS_TAG,
        items: items.map(m => ({
          type: "member",
          id: m.id,
          title: formatVisibleMember(m),
          statusValue: m.status,
          routeName: "SrvfMemberCockpit",
          routeParams: { id: m.id },
          path: `/srvf/members-domain/members/${m.id}`
        }))
      })
    );
  }

  function searchActivities(q: string) {
    // 活动列表端点仅要求登录。
    return loadSearchGroup(
      () => getActivities({ q, pageSize: SEARCH_LIMIT }),
      (items): SrvfSearchResultGroup => ({
        type: "activity",
        label: GROUP_LABEL.activity,
        statusLabelDict: buildActivityStatusLabelDict(),
        statusTagDict: ACTIVITY_STATUS_TAG,
        items: items.map(a => ({
          type: "activity",
          id: a.id,
          title: a.title,
          subtitle: displayTime(a.startAt, "—"),
          statusValue: a.statusCode,
          routeName: "SrvfActivityCockpit",
          routeParams: { id: a.id },
          path: `/srvf/activities-domain/activities/${a.id}`
        }))
      })
    );
  }

  function searchOrganizations(q: string) {
    if (!hasPerms("org.read.node")) return null;
    return loadSearchGroup(
      () => getOrgOptions({ q, limit: SEARCH_LIMIT }),
      (items): SrvfSearchResultGroup => ({
        type: "organization",
        label: GROUP_LABEL.organization,
        items: items.map(o => ({
          type: "organization",
          id: o.id,
          title: o.label,
          subtitle: o.code ?? undefined,
          // 无独立详情路由，跳组织架构列表。
          path: "/srvf/base-data/organizations"
        }))
      })
    );
  }

  function searchContents(q: string) {
    if (!hasPerms("content.read.record")) return null;
    return loadSearchGroup(
      () => getContents({ keyword: q, pageSize: SEARCH_LIMIT }),
      (items): SrvfSearchResultGroup => ({
        type: "content",
        label: GROUP_LABEL.content,
        statusLabelDict: CONTENT_STATUS_LABEL,
        statusTagDict: CONTENT_STATUS_TAG,
        items: items.map(c => ({
          type: "content",
          id: c.id,
          title: c.title,
          statusValue: c.statusCode,
          // 无独立详情路由，跳内容列表。
          path: "/srvf/content-domain/contents"
        }))
      })
    );
  }

  async function runSearch(
    q: string,
    epoch: number,
    requestGeneration: number
  ) {
    const account = getRecentAccountId();
    const isCurrent = () =>
      requestGeneration === generation &&
      epoch === recentSessionEpoch.value &&
      account === getRecentAccountId() &&
      keyword.value.trim() === q;
    if (!isCurrent()) return;

    loading.value = true;
    try {
      const settled = await Promise.all([
        searchMembers(q),
        searchActivities(q),
        searchOrganizations(q),
        searchContents(q)
      ]);
      if (isCurrent()) {
        groups.value = settled.filter(
          (group): group is SrvfSearchResultGroup =>
            group !== null && group !== "failed"
        );
        searchFailed.value = settled.includes("failed");
      }
    } finally {
      if (isCurrent()) loading.value = false;
    }
  }

  const debouncedSearch = useDebounceFn(runSearch, 300);

  function onInput() {
    const requestGeneration = ++generation;
    const q = keyword.value.trim();
    groups.value = [];
    searchFailed.value = false;
    loading.value = Boolean(q);
    if (q) debouncedSearch(q, recentSessionEpoch.value, requestGeneration);
  }

  function retry() {
    const q = keyword.value.trim();
    if (!q || loading.value) return;
    void runSearch(q, recentSessionEpoch.value, ++generation);
  }

  function reset() {
    keyword.value = "";
    onInput();
  }

  watch(recentSessionEpoch, reset, { flush: "sync" });

  /** 跳目标（作战室或列表页）+ 记一条最近访问；面板自身的关闭交给调用方 */
  function jump(target: SrvfJumpTarget) {
    if (
      !(recents.contains(target) && visibleRecent(target)) &&
      !groups.value.some(group => group.items.includes(target))
    ) {
      return;
    }
    if (target.routeName) {
      useMultiTagsStoreHook().handleTags("push", {
        path: target.path,
        name: target.routeName,
        params: target.routeParams,
        meta: { title: `${GROUP_LABEL[target.type]} · ${target.title}` }
      });
    }
    router.push(
      target.routeName
        ? { name: target.routeName, params: target.routeParams }
        : target.path
    );
    recents.record({
      type: target.type,
      id: target.id,
      title: target.title,
      subtitle: target.subtitle,
      routeName: target.routeName,
      routeParams: target.routeParams,
      path: target.path
    });
    const recent = recents.items[0];
    if (
      target.type === "activity" &&
      recent?.type === target.type &&
      recent.id === target.id &&
      recent.title === target.title
    ) {
      verifiedActivities.add(recent);
    }
  }

  return {
    keyword,
    loading,
    groups,
    searchFailed,
    onInput,
    retry,
    reset,
    jump
  };
}
