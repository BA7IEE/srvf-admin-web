/** 最后一条被处理后，保留有效页码，避免审批列表停在空页。 */
export function recoverEmptyPage(
  items: unknown[],
  pagination: { currentPage: number; pageSize: number; total: number },
  reload: () => unknown
) {
  const last = Math.max(1, Math.ceil(pagination.total / pagination.pageSize));
  if (!items.length && pagination.currentPage > last) {
    pagination.currentPage = last;
    void reload();
  }
}

/** 仅补读已加载的行。翻页、改筛选或离开后停止派发。 */
export async function forEachVisible<T>(
  items: T[],
  isCurrent: () => boolean,
  read: (item: T) => Promise<void>
) {
  let index = 0;
  async function worker() {
    while (isCurrent() && index < items.length) await read(items[index++]);
  }
  await Promise.all(Array.from({ length: Math.min(items.length, 4) }, worker));
}
