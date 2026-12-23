import { isAxiosError } from "axios";
import { ref } from "vue";
type Option = { id: string; label: string };
type OptionSearch = (request: { q: string; limit: number }) => Promise<{
  code: number;
  data: { items: Option[] };
}>;

export function useOptions(
  source: () => OptionSearch | undefined,
  noMatches: string
) {
  const options = ref<Option[]>([]);
  const loading = ref(false);
  const emptyText = ref("输入关键词开始搜索");
  let version = 0;

  function reset() {
    version++;
    options.value = [];
    loading.value = false;
    emptyText.value = "输入关键词开始搜索";
  }

  async function search(text: string) {
    reset();
    const fetch = source();
    const q = text.trim();
    if (!fetch || !q) return;
    const requested = version;
    loading.value = true;
    try {
      const { code, data } = await fetch({ q, limit: 20 });
      if (requested !== version) return;
      if (code === 0) {
        options.value = data.items;
        emptyText.value = noMatches;
      } else {
        emptyText.value =
          code === 30100 ? "没有权限搜索" : "搜索失败，请稍后重试";
      }
    } catch (error) {
      if (requested !== version) return;
      const response = isAxiosError<{ code?: number }>(error)
        ? error.response
        : undefined;
      emptyText.value =
        response?.status === 403 || response?.data?.code === 30100
          ? "没有权限搜索"
          : "搜索失败，请稍后重试";
    } finally {
      if (requested === version) loading.value = false;
    }
  }

  return { options, loading, emptyText, reset, search };
}
