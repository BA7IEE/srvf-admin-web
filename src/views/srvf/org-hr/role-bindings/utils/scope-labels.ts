import { ref, reactive } from "vue";
import { getActivities } from "@/api/srvf-activity";
import { getOrgTreeOptions } from "@/api/srvf-organization";
import {
  SCOPE_TYPE_LABEL,
  type RoleBindingItem
} from "@/api/srvf-role-binding";
import {
  collectOrganizationNames,
  organizationScopeActionBlockReason,
  organizationScopeLabel,
  organizationScopeNotice
} from "./role-binding-view";

// 角色绑定总表和人员面板使用相同的可见范围，名称不通过详情接口补查。
export function useBindingScopeLabels() {
  const visibleActivityTitles = ref(new Map<string, string>());
  const pendingActivityIds = ref(new Set<string>());
  const visibleOrganizationNames = ref(new Map<string, string>());
  const pendingOrganizationIds = ref(new Set<string>());

  function isActivityLabelPending(row: RoleBindingItem) {
    return (
      row.scopeType === "ACTIVITY" &&
      pendingActivityIds.value.has(row.scopeActivityId ?? "")
    );
  }

  function organizationActionNotice(row: RoleBindingItem) {
    return organizationScopeNotice(
      row.scopeType,
      row.scopeOrgId,
      pendingOrganizationIds.value.has(row.scopeOrgId ?? ""),
      visibleOrganizationNames.value
    );
  }

  function isScopeActionBlocked(row: RoleBindingItem) {
    return (
      isActivityLabelPending(row) ||
      Boolean(
        organizationScopeActionBlockReason(
          row.scopeType,
          row.scopeOrgId,
          pendingOrganizationIds.value.has(row.scopeOrgId ?? "")
        )
      )
    );
  }

  function bindingScopeLabel(row: RoleBindingItem) {
    const typeLabel = SCOPE_TYPE_LABEL[row.scopeType] ?? row.scopeType;
    const organizationLabel = organizationScopeLabel(
      row.scopeType,
      row.scopeOrgId,
      pendingOrganizationIds.value.has(row.scopeOrgId ?? ""),
      visibleOrganizationNames.value
    );
    if (organizationLabel !== null) return organizationLabel;
    if (row.scopeType !== "ACTIVITY") return typeLabel;
    if (!row.scopeActivityId?.trim()) return typeLabel + "：未提供活动";
    if (isActivityLabelPending(row)) return typeLabel + "：正在读取活动名称";
    const visibleTitle = visibleActivityTitles.value.get(row.scopeActivityId);
    if (visibleTitle === undefined) {
      return typeLabel + "：活动名称不可用";
    }
    const title = visibleTitle || "活动未命名";
    return typeLabel + "：" + title;
  }

  async function loadVisibleActivityTitles(
    items: RoleBindingItem[],
    isCurrent: () => boolean
  ) {
    visibleActivityTitles.value = new Map();
    const pending = reactive(
      new Set(
        items.flatMap(row =>
          row.scopeType === "ACTIVITY" && row.scopeActivityId?.trim()
            ? [row.scopeActivityId]
            : []
        )
      )
    );
    pendingActivityIds.value = pending;
    // 详情和通用标签解析没有活动列表的组织范围过滤；只从正常可见列表取名称。
    // 绑定可能指向较早或已归档的活动，不限于选择器的前 100 项。
    try {
      const pageSize = 100;
      for (let page = 1; pending.size > 0; page += 1) {
        const { code, data } = await getActivities({
          page,
          pageSize,
          includeArchived: true
        });
        if (!isCurrent() || code !== 0) return;
        for (const activity of data.items) {
          if (!pending.delete(activity.id)) continue;
          visibleActivityTitles.value.set(
            activity.id,
            activity.title?.trim() ?? ""
          );
        }
        if (!data.items.length || page * data.pageSize >= data.total) break;
      }
    } catch {
      // 名称读取失败不阻断绑定列表，不改用更宽的查询。
    } finally {
      // 仅释放本次扫描的待解析项；过期扫描不触碰新页面的集合。
      pending.clear();
    }
  }

  async function loadVisibleOrganizationNames(
    items: RoleBindingItem[],
    isCurrent: () => boolean
  ) {
    visibleOrganizationNames.value = new Map();
    const pending = reactive(
      new Set(
        items.flatMap(row =>
          (row.scopeType === "ORGANIZATION" ||
            row.scopeType === "ORGANIZATION_TREE") &&
          row.scopeOrgId?.trim()
            ? [row.scopeOrgId]
            : []
        )
      )
    );
    pendingOrganizationIds.value = pending;
    if (!pending.size) return;
    try {
      // 只使用当前用户有权读取的组织树；拒绝时明确名称不可用。
      const { code, data } = await getOrgTreeOptions();
      if (!isCurrent() || code !== 0) return;
      visibleOrganizationNames.value = collectOrganizationNames(data);
    } catch {
      // 不通过更宽权限的接口或缓存猜测组织名称。
    } finally {
      pending.clear();
    }
  }

  function clearLabels() {
    visibleActivityTitles.value.clear();
    visibleOrganizationNames.value.clear();
    pendingActivityIds.value.clear();
    pendingOrganizationIds.value.clear();
  }
  function loadLabels(items: RoleBindingItem[], current: () => boolean) {
    if (!current()) return;
    void loadVisibleActivityTitles(items, current);
    void loadVisibleOrganizationNames(items, current);
  }
  return {
    clearLabels,
    loadLabels,
    bindingScopeLabel,
    isScopeActionBlocked,
    organizationActionNotice
  };
}
