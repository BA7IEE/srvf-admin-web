<script setup lang="ts">
import { onMounted } from "vue";
import { SrvfListPage, SrvfStatusTag } from "@/srvf-kit";
import { hasPerms } from "@/utils/auth";
import {
  INSURANCE_REVIEW_STATUS_LABEL,
  INSURANCE_REVIEW_STATUS_TAG
} from "@/api/srvf-member-insurance";
import { reviewable } from "./utils/state";
import { useInsuranceReviews } from "./utils/hook";

defineOptions({ name: "SrvfInsuranceReview" });
const {
  canRead,
  canReview,
  reviewing,
  status,
  columns,
  review,
  dataList,
  loading,
  pagination,
  onSearch,
  onFilterChange,
  handleSizeChange,
  handleCurrentChange,
  loadFailed,
  retryFailedLoad
} = useInsuranceReviews();
onMounted(() => onSearch());
</script>
<template>
  <SrvfListPage
    title="保险审核"
    intro="集中审核队员自购的保险。核验通过会计入已确认的保险来源，具体活动和入队资格仍需单独核对。"
    :can-read="canRead"
    :columns="columns"
    :loading="loading"
    :pagination="pagination"
    :data-list="dataList"
    flow-on-narrow
    empty-action="查看保险审核"
    empty-code="member-insurance.read.other"
    @refresh="onSearch"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #buttons>
      <RouterLink
        v-if="hasPerms('team-insurance-policy.read.record')"
        class="mr-3 srvf-list-link"
        :to="{ name: 'SrvfTeamInsurancePolicies' }"
        >队保单</RouterLink
      >
      <el-select
        v-model="status"
        class="w-40!"
        aria-label="审核状态"
        :disabled="!!reviewing"
        @change="onFilterChange"
      >
        <el-option label="全部状态" value="" />
        <el-option
          v-for="(label, code) in INSURANCE_REVIEW_STATUS_LABEL"
          :key="code"
          :value="code"
          :label="label"
        />
      </el-select>
    </template>
    <template #member="{ row }">{{
      row.member?.label || "队员信息不可用"
    }}</template>
    <template #status="{ row }">
      <SrvfStatusTag
        :value="row.reviewStatusCode"
        :label-dict="INSURANCE_REVIEW_STATUS_LABEL"
        :tag-dict="INSURANCE_REVIEW_STATUS_TAG"
      />
    </template>
    <template #operation="{ row }">
      <template v-if="canReview && reviewable(row, dataList)">
        <el-button
          type="primary"
          link
          :disabled="!!reviewing"
          @click="review(row, 'verified')"
          >核验通过</el-button
        >
        <el-button
          type="danger"
          link
          :disabled="!!reviewing"
          @click="review(row, 'rejected')"
          >驳回</el-button
        >
      </template>
      <span v-else-if="row.reviewStatusCode === 'pending'"
        >记录不完整，请刷新</span
      >
      <span v-else>已处理</span>
    </template>
    <template #empty>
      <div v-if="loadFailed" role="alert">
        保险审核列表读取失败
        <el-button link type="primary" @click="retryFailedLoad">重试</el-button>
      </div>
      <span v-else-if="!loading">{{
        status === "pending" ? "暂无待核验的保险" : "暂无符合条件的保险"
      }}</span>
    </template>
  </SrvfListPage>
</template>
