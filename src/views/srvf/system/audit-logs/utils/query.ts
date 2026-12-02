import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { hasPerms } from "@/utils/auth";
import {
  getAuditLogs,
  type AuditLogItem,
  type AuditLogListQuery
} from "@/api/srvf-audit-log";
import { auditEvents, auditFilterCode, auditResources } from "./business";

function emptyFilters() {
  return { start: "", end: "", event: "", resourceType: "", resourceId: "" };
}

export function useAuditQuery() {
  const denied = ref(false);
  const canRead = computed(
    () => hasPerms("audit-log.read.entry") && !denied.value
  );
  const loading = ref(true);
  const failed = ref(false);
  const formError = ref("");
  const filters = ref(emptyFilters());
  const applied = shallowRef<
    AuditLogListQuery & { page: number; pageSize: number }
  >({
    page: 1,
    pageSize: 10
  });
  const dataList = shallowRef<AuditLogItem[]>([]);
  const total = ref(0);
  let requestId = 0;

  const pagination = computed(() => ({
    currentPage: applied.value.page,
    pageSize: applied.value.pageSize,
    pageSizes: [10, 20, 50, 100],
    pagerCount: 5,
    layout: "total, sizes, prev, pager, next",
    background: true,
    total: total.value
  }));

  async function onSearch() {
    if (!canRead.value) return;
    const id = ++requestId;
    loading.value = true;
    failed.value = false;
    dataList.value = [];
    try {
      const { code, data } = await getAuditLogs(applied.value);
      if (id !== requestId || !canRead.value) return;
      if (code === 30100) denied.value = true;
      else if (code !== 0 || !Array.isArray(data?.items)) failed.value = true;
      else {
        dataList.value = data.items;
        total.value = data.total;
      }
    } catch (error) {
      if (id !== requestId || !canRead.value) return;
      const response = (
        error as { response?: { status?: number; data?: { code?: number } } }
      )?.response;
      if (response?.status === 403 || response?.data?.code === 30100)
        denied.value = true;
      else failed.value = true;
    } finally {
      if (id === requestId) loading.value = false;
    }
  }

  function apply() {
    const { start, end, event, resourceType, resourceId } = filters.value;
    if (start && end && start > end) {
      formError.value = "开始日期不能晚于结束日期";
      return;
    }
    formError.value = "";
    total.value = 0;
    // The API compares inclusive bounds; date inputs represent site calendar days.
    applied.value = {
      page: 1,
      pageSize: applied.value.pageSize,
      startDate: start ? `${start}T00:00:00.000+08:00` : undefined,
      endDate: end ? `${end}T23:59:59.999+08:00` : undefined,
      event: auditFilterCode(auditEvents, event),
      resourceType: auditFilterCode(auditResources, resourceType),
      resourceId: resourceId.trim() || undefined
    };
    void onSearch();
  }

  function clear() {
    filters.value = emptyFilters();
    apply();
  }

  function handleCurrentChange(page: number) {
    if (page === applied.value.page || !Number.isSafeInteger(page) || page < 1)
      return;
    applied.value = { ...applied.value, page };
    void onSearch();
  }

  function handleSizeChange(pageSize: number) {
    if (pageSize === applied.value.pageSize) return;
    applied.value = { ...applied.value, pageSize, page: 1 };
    void onSearch();
  }

  watch(
    canRead,
    allowed => {
      if (allowed) void onSearch();
      else {
        requestId++;
        dataList.value = [];
        total.value = 0;
        loading.value = false;
      }
    },
    { immediate: true, flush: "sync" }
  );
  onScopeDispose(() => requestId++);

  return {
    canRead,
    loading,
    failed,
    formError,
    filters,
    dataList,
    pagination,
    onSearch,
    apply,
    clear,
    handleCurrentChange,
    handleSizeChange
  };
}
