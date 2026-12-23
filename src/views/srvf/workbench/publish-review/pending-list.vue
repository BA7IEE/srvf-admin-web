<script setup lang="ts">
import { onActivated } from "vue";
import { useRouter } from "vue-router";
import { SrvfPermEmpty } from "@/srvf-kit";
import { approvalEffect, frozenTitle } from "./snapshot";
import { changeFacts } from "./change-facts";
import ReviewSummary from "./review-summary.vue";
import { readPermission, statusLabels } from "./state";
import { useApprovalTodos } from "../utils/todos";
import { usePendingPublishReviews } from "./use-pending";

defineOptions({ name: "SrvfPendingPublishReviews" });
const router = useRouter();
const { canRead, rows, loading, error, pagination, load } =
  usePendingPublishReviews();

const { refresh } = useApprovalTodos();
function reload() {
  void refresh();
  void load();
}

onActivated(() => {
  if (!loading.value) reload();
});

function open(reviewId: string) {
  router.push({ name: "SrvfPublishReviewDetail", params: { reviewId } });
}
</script>

<template>
  <section
    v-if="canRead"
    data-testid="publish-review-list"
    aria-label="待审发布申请"
  >
    <div class="list-heading">
      <h3>待审发布申请</h3>
      <el-button size="small" :disabled="loading" @click="reload">{{
        error ? "重试" : "刷新"
      }}</el-button>
    </div>
    <el-alert
      v-if="error"
      :title="error"
      type="error"
      :closable="false"
      show-icon
    />
    <div v-loading="loading" :aria-busy="loading">
      <ul v-if="rows.length" class="review-list">
        <li v-for="row in rows" :key="row.id">
          <div class="list-heading">
            <h4>{{ frozenTitle(row.snapshot) }}</h4>
            <el-button link type="primary" @click="open(row.id)"
              >核对申请</el-button
            >
          </div>
          <ReviewSummary
            :review="row"
            :changes="
              row.requestType === 'change'
                ? (changeFacts(row) ?? undefined)
                : undefined
            "
          />
          <p v-if="row.status === 'pending'">
            {{ approvalEffect(row.requestType) }} 能否审核以核对页为准。
          </p>
          <p v-else>{{ statusLabels[row.status] }}，不能再作新决定。</p>
        </li>
      </ul>
      <p v-else-if="loading" role="status">正在读取待审申请…</p>
      <el-empty
        v-else-if="!error"
        description="当前可见组织范围内没有待审申请"
      />
    </div>
    <el-pagination
      v-if="pagination.total > pagination.pageSize"
      size="small"
      background
      layout="prev, pager, next"
      :pager-count="5"
      :disabled="loading"
      :current-page="pagination.currentPage"
      :page-size="pagination.pageSize"
      :total="pagination.total"
      @current-change="load"
    />
  </section>
  <SrvfPermEmpty v-else action="查看活动发布审核" :code="readPermission" />
</template>

<style scoped lang="scss">
.list-heading {
  display: flex;
  gap: 8px;
  align-items: baseline;
  justify-content: space-between;
  overflow-wrap: anywhere;
}

.list-heading h4 {
  font-size: 16px;
  font-weight: 600;
}

.review-list {
  display: grid;
  gap: 8px;
  padding: 0;
  margin: 8px 0;
  list-style: none;
}

.review-list li {
  padding: 10px 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-border-radius-base);
}
</style>
