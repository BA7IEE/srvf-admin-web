<script setup lang="ts">
import { computed } from "vue";
import { SrvfListPage, SrvfStatusTag, SrvfRemoteSelect } from "@/srvf-kit";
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
    <template #banner>
      <section class="certificate-tools" aria-label="证书查询">
        <el-form label-position="top" @submit.prevent="onFilterApply">
          <div class="certificate-filter-row">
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
            <div class="certificate-filter-actions">
              <el-button type="primary" native-type="submit" :loading="loading">
                查询
              </el-button>
              <el-button @click="onReset">重置</el-button>
            </div>
          </div>

          <details>
            <summary>
              {{
                advancedCount
                  ? `更多筛选（已选 ${advancedCount} 项）`
                  : "更多筛选"
              }}
            </summary>
            <div
              class="certificate-filter-row certificate-filter-row--advanced"
            >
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
                <SrvfRemoteSelect
                  v-model="searchForm.standardCode"
                  :options="standardOptions"
                  placeholder="全部标准"
                  @change="onFilterApply"
                />
              </el-form-item>
              <el-form-item label="类别">
                <el-select
                  v-model="searchForm.categoryCode"
                  clearable
                  placeholder="全部类别"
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
                  @change="onFilterApply"
                >
                  <el-option label="管理端录入" value="ADMIN" />
                  <el-option label="招新发号" value="RECRUITMENT" />
                </el-select>
              </el-form-item>
              <el-form-item label="发证日">
                <el-date-picker
                  v-model="searchForm.issuedRange"
                  type="daterange"
                  value-format="YYYY-MM-DD"
                  start-placeholder="开始"
                  end-placeholder="结束"
                  @change="onFilterApply"
                />
              </el-form-item>
              <el-form-item label="到期日">
                <el-date-picker
                  v-model="searchForm.expiresRange"
                  type="daterange"
                  value-format="YYYY-MM-DD"
                  start-placeholder="开始"
                  end-placeholder="结束"
                  @change="onFilterApply"
                />
              </el-form-item>
            </div>
            <p class="filter-note">按到期日筛选时，结果不含终身有效的证书。</p>
          </details>
        </el-form>

        <div
          v-if="stats"
          v-loading="statsLoading"
          class="certificate-statistics"
        >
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
          <details>
            <summary>查看全部统计</summary>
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
          </details>
        </div>
      </section>
    </template>

    <template #member="{ row }">
      <el-button
        v-if="canReadMember"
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

  summary {
    width: fit-content;
    padding: 4px 0;
    color: var(--el-text-color-regular);
    cursor: pointer;
  }
}

.certificate-filter-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
  gap: 8px 12px;
  align-items: end;

  :deep(.el-form-item) {
    min-width: 0;
    margin-bottom: 8px;
  }

  :deep(.el-select),
  :deep(.el-date-editor),
  :deep(.el-input) {
    width: 100%;
    min-width: 0;
  }

  &--advanced {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
    margin-top: 8px;
  }
}

.certificate-filter-actions,
.certificate-priority {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.certificate-filter-actions {
  margin-bottom: 8px;

  :deep(.el-button + .el-button) {
    margin-left: 0;
  }
}

.certificate-statistics {
  margin-top: 8px;
  color: var(--el-text-color-regular);

  details {
    margin-top: 4px;
  }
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

.filter-note {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.cell-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
