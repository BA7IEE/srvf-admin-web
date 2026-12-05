import { getCurrentScope, onScopeDispose, ref, reactive } from "vue";
import type { PaginationProps } from "@pureadmin/table";
import { message } from "@/utils/message";
import { bizErrorMessage } from "@/api/srvf-error";

/** 后端分页信封 PageResultDto 的形状（各 src/api/srvf-*.ts 里重复声明的 PageResult<T>） */
export interface SrvfListPageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** 各域 *ListQuery 类型里 page/pageSize 惯例声明为可选（后端不传时有默认值） */
export interface SrvfListFetchParams {
  page?: number;
  pageSize?: number;
}

export interface UseSrvfListOptions<T, P extends SrvfListFetchParams> {
  /** 列表请求函数（page/pageSize 由本组合式注入，调用方只需在 buildParams 里给筛选参数） */
  fetch: (params: P) => Promise<{ code: number; data: SrvfListPageResult<T> }>;
  /** 组装筛选参数（每次 onSearch 都会重新调用，读最新的 searchForm 等响应式值） */
  buildParams: () => Omit<P, "page" | "pageSize">;
  /** 加载失败的兜底提示文案，如「加载队员列表失败」 */
  errorMessage: string;
  /** 读权限门；传 false 时 onSearch 直接 no-op（不发请求，不清空已有数据） */
  canRead?: boolean;
  /**
   * 每次拉列表前的预取钩子（如懒加载筛选下拉、名称解析字典）。在 loading 置真后、
   * fetch 前 await；异常并入列表加载的错误兜底。幂等性由调用方保证（通常带 resolved 标志位，
   * 只真正加载一次）。取代各页 onSearch 里手写的「await ensureXOptions()」。
   */
  beforeFetch?: () => Promise<void>;
  /** 请求新结果时撤下旧行，避免在新筛选或页码下操作旧结果。 */
  clearRowsOnLoad?: boolean;
  /** 当前页已接纳；非阻塞补充读取在应用结果前应检查 isCurrent。 */
  onLoaded?: (items: T[], isCurrent: () => boolean) => void;
}

/**
 * 收敛「分页 + loading + 筛选变化回第一页 + 分页器换页/换页大小」这套在 ~30 个列表页
 * hook 里逐份重写的样板。columns / 弹窗 / 行内操作等业务逻辑仍留在各页自己的 hook 里，
 * 本组合式只管数据怎么取、页码怎么变。
 */
export function useSrvfList<
  T,
  P extends SrvfListFetchParams = SrvfListFetchParams
>(options: UseSrvfListOptions<T, P>) {
  const dataList = ref<T[]>([]);
  const loading = ref(false);
  const loadFailed = ref(false);
  const pagination = reactive<PaginationProps>({
    total: 0,
    pageSize: 10,
    currentPage: 1,
    background: true
  });
  let latestRequest = 0;
  let failedParams: P | undefined;
  if (getCurrentScope()) {
    onScopeDispose(() => {
      latestRequest += 1;
    });
  }

  async function loadPage(params?: P) {
    if (options.canRead === false) return;
    const request = ++latestRequest;
    const isCurrent = () => request === latestRequest;
    loading.value = true;
    if (options.clearRowsOnLoad) {
      dataList.value = [];
      loadFailed.value = false;
      failedParams = undefined;
    }
    let loaded = false;
    try {
      if (options.beforeFetch) await options.beforeFetch();
      if (!isCurrent()) return;
      params ??= {
        page: pagination.currentPage,
        pageSize: pagination.pageSize,
        ...options.buildParams()
      } as P;
      const { code, data } = await options.fetch(params);
      if (!isCurrent()) return;
      if (code === 0) {
        dataList.value = data.items;
        pagination.total = data.total;
        pagination.pageSize = data.pageSize;
        pagination.currentPage = data.page;
        loaded = true;
        options.onLoaded?.(data.items, isCurrent);
      } else if (options.clearRowsOnLoad) {
        message(options.errorMessage, { type: "error" });
      }
    } catch (error: any) {
      if (isCurrent()) {
        message(bizErrorMessage(error, options.errorMessage), {
          type: "error"
        });
      }
    } finally {
      if (isCurrent()) {
        // Resetting total on failure would clamp the requested page and emit
        // a navigation to page 1. Only a successful result updates the total.
        if (options.clearRowsOnLoad && !loaded) {
          failedParams = params;
          loadFailed.value = true;
        }
        loading.value = false;
      }
    }
  }

  function onSearch() {
    return loadPage();
  }

  function retryFailedLoad() {
    if (loadFailed.value) return loadPage(failedParams);
  }

  /** 筛选条件变化：回到第一页重查（列表页搜索框/下拉的 @change、@keyup.enter 统一接这个） */
  function onFilterChange() {
    pagination.currentPage = 1;
    onSearch();
  }

  function handleSizeChange(val: number) {
    pagination.pageSize = val;
    onSearch();
  }

  function handleCurrentChange(val: number) {
    pagination.currentPage = val;
    onSearch();
  }

  return {
    dataList,
    loading,
    loadFailed,
    pagination,
    onSearch,
    retryFailedLoad,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  };
}
