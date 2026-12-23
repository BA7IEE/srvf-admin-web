import type { PublishReviewPage } from "@/api/srvf-activity-publish-review";

/** 待审列表可能包含本人提交的申请。仅把其他人的待审记录作为下一条。 */
export async function nextPublishReview(
  read: (
    page: number,
    pageSize: number
  ) => Promise<{ code: number; data: PublishReviewPage }>,
  previousId: string,
  reviewerId: string,
  checkCurrent: () => void
) {
  const seen = new Set<string>();
  for (let page = 1; ; page++) {
    const { code, data } = await read(page, 20);
    checkCurrent();
    if (
      code !== 0 ||
      !Array.isArray(data?.items) ||
      data.page !== page ||
      data.pageSize !== 20 ||
      !Number.isSafeInteger(data.total) ||
      data.total < 0
    )
      throw Error("待审列表不可用");
    for (const row of data.items) {
      if (
        !row.id ||
        seen.has(row.id) ||
        !row.submittedByUserId ||
        row.status !== "pending"
      )
        throw Error("待审列表已变化");
      seen.add(row.id);
      if (row.id !== previousId && row.submittedByUserId !== reviewerId)
        return row.id;
    }
    if (seen.size === data.total) return "";
    if (data.items.length !== 20 || seen.size > data.total)
      throw Error("待审列表已变化");
  }
}
