import { ref } from "vue";
import type {
  CertificateWorkbenchStats,
  getCertificateWorkbenchStats
} from "@/api/srvf-certificate";

type ReadStats = typeof getCertificateWorkbenchStats;
type StatsFilters = NonNullable<Parameters<ReadStats>[0]>;

export function useCertificateWorkbenchStatistics(readStats: ReadStats) {
  const stats = ref<CertificateWorkbenchStats | null>(null);
  const statsLoading = ref(false);
  const statsFailed = ref(false);
  let lastFilters: StatsFilters | undefined;
  let latestRequest = 0;

  async function requestStats(filters: StatsFilters) {
    lastFilters = { ...filters };
    const request = ++latestRequest;
    stats.value = null;
    statsLoading.value = true;
    statsFailed.value = false;

    const response = await readStats(lastFilters).catch(() => null);
    if (request !== latestRequest) return;

    stats.value = response?.code === 0 ? (response.data ?? null) : null;
    statsFailed.value = stats.value === null;
    statsLoading.value = false;
  }

  function retryStats() {
    if (lastFilters) return requestStats(lastFilters);
  }

  return { stats, statsLoading, statsFailed, requestStats, retryStats };
}
