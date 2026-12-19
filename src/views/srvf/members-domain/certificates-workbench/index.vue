<script setup lang="ts">
import { computed } from "vue";
import {
  SrvfFilterBar,
  SrvfListPage,
  SrvfStatusTag,
  SrvfRemoteSelect
} from "@/srvf-kit";
import StandardSelect from "../certificates/standard-select.vue";
import { useCertificateWorkbench, STATS_CARDS } from "./utils/hook";

defineOptions({
  name: "SrvfCertificateWorkbench"
});

const {
  canRead,
  canVerify,
  canReject,
  canReadMember,
  searchForm,
  orgSelectOptions,
  standardOptions,
  categoryOptions,
  levelOptions,
  onFilterApply,
  onReset,
  columns,
  dataList,
  loading,
  pagination,
  onRefresh,
  handleSizeChange,
  handleCurrentChange,
  stats,
  statsLoading,
  statsFailed,
  retryStats,
  filterByStatus,
  certStatusLabels,
  CERT_STATUS_TAG,
  openMemberCertificates,
  handleVerify,
  handleReject
} = useCertificateWorkbench();

/** 只有四态是真状态，能点着快筛；「60 天内到期」「终身有效」是读数不是状态 */
const FILTERABLE = ["pending", "verified", "expired", "rejected"] as const;

function isFilterable(key: string): key is (typeof FILTERABLE)[number] {
  return (FILTERABLE as readonly string[]).includes(key);
}
const advancedCount = computed(
  () =>
    [
      searchForm.organizationId && !searchForm.includeDescendants,
      searchForm.standardCode,
      searchForm.categoryCode,
      searchForm.levelCode,
      searchForm.sourceCode,
      searchForm.issuedRange?.length,
      searchForm.expiresRange?.length
    ].filter(Boolean).length
);
</script>

<template>
  <SrvfListPage
    :can-read="canRead"
    title="证书管理"
    empty-text="没有符合条件的证书，可放宽或清空筛选条件"
    compact-empty
    content-align="left"
    flow-on-narrow
    :columns="columns"
    :loading="loading"
    :data-list="dataList"
    :pagination="pagination"
    empty-action="查看证书"
    empty-code="certificate.read.record"
    @refresh="onRefresh"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #filters>
      <SrvfFilterBar
        :advanced-label="
          advancedCount ? `更多筛选（已选 ${advancedCount} 项）` : '更多筛选'
        "
        :loading="loading"
        @apply="onFilterApply"
        @reset="onReset"
      >
        <el-form-item label="关键词">
          <el-input
            v-model="searchForm.q"
            clearable
            placeholder="姓名、编号、标准或机构"
            @clear="onFilterApply"
          />
        </el-form-item>
        <el-form-item label="状态">
          <el-select
            v-model="searchForm.certStatusCode"
            clearable
            placeholder="全部状态"
            aria-label="全部状态"
            @change="onFilterApply"
          >
            <el-option
              v-for="status in FILTERABLE"
              :key="status"
              :label="certStatusLabels[status]"
              :value="status"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="组织">
          <SrvfRemoteSelect
            v-model="searchForm.organizationId"
            :options="orgSelectOptions"
            placeholder="全部组织"
            @change="onFilterApply"
          />
        </el-form-item>
        <template #advanced>
          <el-form-item label="组织范围">
            <el-checkbox
              v-model="searchForm.includeDescendants"
              :disabled="!searchForm.organizationId"
              @change="onFilterApply"
            >
              含下级组织
            </el-checkbox>
          </el-form-item>
          <el-form-item label="证书标准">
            <StandardSelect
              v-model="searchForm.standardCode"
              :initial="standardOptions"
              class="w-full!"
              by-code
              placeholder="全部标准"
              @change="onFilterApply"
            />
          </el-form-item>
          <el-form-item label="类别">
            <el-select
              v-model="searchForm.categoryCode"
              clearable
              placeholder="全部类别"
              aria-label="全部类别"
              @change="onFilterApply"
            >
              <el-option
                v-for="o in categoryOptions"
                :key="o.value"
                :label="o.label"
                :value="o.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="等级">
            <el-select
              v-model="searchForm.levelCode"
              clearable
              placeholder="全部等级"
              aria-label="全部等级"
              @change="onFilterApply"
            >
              <el-option
                v-for="o in levelOptions"
                :key="o.value"
                :label="o.label"
                :value="o.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="来源">
            <el-select
              v-model="searchForm.sourceCode"
              clearable
              placeholder="全部来源"
              aria-label="全部来源"
              @change="onFilterApply"
            >
              <el-option label="管理端录入" value="ADMIN" />
              <el-option label="招新发号" value="RECRUITMENT" />
            </el-select>
          </el-form-item>
          <el-form-item class="certificate-date-range" label="发证日">
            <el-date-picker
              v-model="searchForm.issuedRange"
              type="daterange"
              value-format="YYYY-MM-DD"
              start-placeholder="开始"
              end-placeholder="结束"
              @change="onFilterApply"
            />
          </el-form-item>
          <el-form-item class="certificate-date-range" label="到期日">
            <el-date-picker
              v-model="searchForm.expiresRange"
              type="daterange"
              value-format="YYYY-MM-DD"
              start-placeholder="开始"
              end-placeholder="结束"
              @change="onFilterApply"
            />
          </el-form-item>
          <p v-if="searchForm.expiresRange?.length" class="filter-note">
            到期日筛选不含终身有效的证书。
          </p>
        </template>
      </SrvfFilterBar>
    </template>
    <template #banner>
      <section
        v-if="stats || statsLoading || statsFailed"
        class="certificate-tools"
        aria-label="证书统计"
      >
        <span v-if="statsLoading" role="status">正在加载证书统计</span>
        <el-alert
          v-else-if="statsFailed"
          title="证书统计加载失败"
          type="warning"
          :closable="false"
          show-icon
        >
          <el-button link type="primary" @click="retryStats">
            重试统计
          </el-button>
        </el-alert>
        <div v-else-if="stats" class="certificate-statistics">
          <div
            v-if="
              stats.pending ||
              stats.expiringWithin60Days ||
              searchForm.certStatusCode === 'pending'
            "
            class="certificate-priority"
          >
            <el-button
              v-if="stats.pending || searchForm.certStatusCode === 'pending'"
              size="small"
              :type="
                searchForm.certStatusCode === 'pending' ? 'primary' : 'default'
              "
              :aria-pressed="searchForm.certStatusCode === 'pending'"
              @click="filterByStatus('pending')"
            >
              待核验 {{ stats.pending }}
            </el-button>
            <span v-if="stats.expiringWithin60Days">
              60 天内到期 {{ stats.expiringWithin60Days }}
            </span>
          </div>
          <el-collapse>
            <el-collapse-item name="statistics" title="查看全部统计">
              <dl class="certificate-statistics-list">
                <div v-for="card in STATS_CARDS" :key="card.key">
                  <dt>{{ card.label }}</dt>
                  <dd>
                    <el-button
                      v-if="isFilterable(card.key)"
                      size="small"
                      :type="
                        searchForm.certStatusCode === card.key
                          ? 'primary'
                          : 'default'
                      "
                      :aria-label="`${card.label} ${stats[card.key]}`"
                      :aria-pressed="searchForm.certStatusCode === card.key"
                      @click="filterByStatus(card.key)"
                    >
                      {{ stats[card.key] }}
                    </el-button>
                    <span v-else>{{ stats[card.key] }}</span>
                  </dd>
                </div>
              </dl>
            </el-collapse-item>
          </el-collapse>
        </div>
      </section>
    </template>

    <template #member="{ row }">
      <el-button
        v-if="canReadMember"
        class="srvf-list-link"
        link
        type="primary"
        @click="openMemberCertificates(row)"
      >
        {{ row.member.displayName }}
      </el-button>
      <span v-else>{{ row.member.displayName }}</span>
      <div class="cell-sub">{{ row.member.memberNo }}</div>
    </template>

    <template #standard="{ row }">
      <div>{{ row.standard.name }}</div>
      <div class="cell-sub">{{ row.standard.code }}</div>
    </template>

    <template #status="{ row }">
      <!-- 用 effectiveStatusCode：后端按今天现算，不依赖每天 09:00 的到期 cron 是否跑过 -->
      <SrvfStatusTag
        :value="row.effectiveStatusCode"
        :label-dict="certStatusLabels"
        :tag-dict="CERT_STATUS_TAG"
      />
    </template>

    <template #operation="{ row, size }">
      <el-button
        v-if="canVerify && row.certStatusCode === 'pending'"
        class="reset-margin"
        link
        type="primary"
        :size="size"
        @click="handleVerify(row)"
      >
        核验
      </el-button>
      <el-button
        v-if="canReject && row.certStatusCode === 'pending'"
        class="reset-margin"
        link
        type="danger"
        :size="size"
        @click="handleReject(row)"
      >
        驳回
      </el-button>
      <el-button
        v-if="canReadMember"
        class="reset-margin"
        link
        :size="size"
        @click="openMemberCertificates(row)"
      >
        查看队员
      </el-button>
    </template>
  </SrvfListPage>
</template>

<style scoped lang="scss">
.certificate-tools {
  padding: 12px 16px;
  margin-bottom: 12px;
  background: var(--el-bg-color);
  border-radius: var(--el-border-radius-base);
}

.certificate-priority {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.certificate-statistics {
  margin-top: 8px;
  color: var(--el-text-color-regular);
}

.certificate-statistics-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin: 4px 0;

  div {
    display: flex;
    gap: 6px;
    align-items: center;
  }

  dd {
    margin: 0;
  }
}

.certificate-date-range {
  grid-column: span 2;
}

.filter-note {
  grid-column: 1 / -1;
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.cell-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
