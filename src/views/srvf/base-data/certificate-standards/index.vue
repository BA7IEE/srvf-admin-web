<script setup lang="ts">
import { SrvfFilterBar, SrvfPermEmpty, SrvfStatusTag } from "@/srvf-kit";
import { PureTableBar } from "@/components/RePureTableBar";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import {
  useCertificateStandards,
  STANDARD_STATUS_LABEL,
  STANDARD_STATUS_TAG,
  POLICY_STATUS_LABEL,
  POLICY_STATUS_TAG
} from "./utils/hook";

import Delete from "~icons/ep/delete";
import EditPen from "~icons/ep/edit-pen";
import More from "~icons/ep/more-filled";
import Search from "~icons/ri/search-line";
import AddFill from "~icons/ri/add-circle-line";

defineOptions({
  name: "SrvfCertificateStandards"
});

const {
  canRead,
  canCreate,
  canUpdate,
  canDelete,
  canReadPolicy,
  canCreatePolicy,
  canUpdatePolicy,
  canDeletePolicy,
  standardLoading,
  standardList,
  selectedStandard,
  filters,
  categoryOptions,
  levelOptions,
  categoryLabel,
  levelLabel,
  displayStatus,
  selectedPendingRecognition,
  fetchStandards,
  resetFilters,
  selectStandard,
  openStandardDialog,
  handleToggleStandardStatus,
  handleDeleteStandard,
  policyLoading,
  policyList,
  policyColumns,
  fetchPolicies,
  openPolicyDialog,
  handleActivatePolicy,
  handleDeletePolicy
} = useCertificateStandards();
</script>

<template>
  <div v-if="canRead" class="main">
    <header class="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h1 class="srvf-page-title">证书标准库</h1>
      <el-text type="info" size="small">
        先收录证书标准，再启用认定规则。显示「已收录待认定」时，需先启用规则才能登记证书或审核招新申报。
      </el-text>
    </header>

    <SrvfFilterBar
      :secondary-active="!!filters.status"
      :loading="standardLoading"
      :advanced-label="
        filters.categoryCode || filters.levelCode
          ? '更多筛选（已选）'
          : undefined
      "
      @apply="fetchStandards"
      @reset="resetFilters"
    >
      <el-form-item label="证书标准">
        <el-input
          v-model="filters.q"
          clearable
          placeholder="搜索标准名称或编号"
          aria-label="搜索标准名称或编号"
          :prefix-icon="useRenderIcon(Search)"
          @clear="fetchStandards"
        />
      </el-form-item>
      <el-form-item label="类型">
        <el-select
          v-model="filters.kind"
          clearable
          placeholder="全部类型"
          aria-label="类型"
          @change="fetchStandards"
        >
          <el-option label="具体证书" value="CREDENTIAL" />
          <el-option label="目录节点" value="FAMILY" />
        </el-select>
      </el-form-item>
      <template #secondary>
        <el-form-item label="状态">
          <el-select
            v-model="filters.status"
            clearable
            placeholder="全部状态"
            aria-label="状态"
            @change="fetchStandards"
          >
            <el-option label="草稿" value="DRAFT" />
            <el-option label="已启用" value="ACTIVE" />
            <el-option label="已停用" value="INACTIVE" />
          </el-select>
        </el-form-item>
      </template>
      <template #advanced>
        <el-form-item label="证书大类">
          <el-select
            v-model="filters.categoryCode"
            clearable
            placeholder="证书大类"
            aria-label="证书大类"
            @change="fetchStandards"
          >
            <el-option
              v-for="opt in categoryOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="证书等级">
          <el-select
            v-model="filters.levelCode"
            clearable
            placeholder="证书等级"
            aria-label="证书等级"
            @change="fetchStandards"
          >
            <el-option
              v-for="opt in levelOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
      </template>
    </SrvfFilterBar>

    <div class="standards-layout">
      <el-card shadow="never" class="standard-nav" :body-style="{ padding: 0 }">
        <template #header>
          <div class="flex-bc">
            <h2 class="srvf-section-title">证书标准</h2>
            <el-button
              v-if="canCreate"
              type="primary"
              :icon="useRenderIcon(AddFill)"
              @click="openStandardDialog('新建')"
            >
              新建标准
            </el-button>
          </div>
        </template>

        <el-scrollbar
          v-loading="standardLoading"
          max-height="var(--standard-list-height)"
          class="standard-scroll"
        >
          <div
            v-for="item in standardList"
            :key="item.id"
            :class="[
              'standard-item',
              selectedStandard?.id === item.id ? 'is-selected' : ''
            ]"
            @click="selectStandard(item)"
          >
            <div class="standard-item__main">
              <div class="standard-item__label">
                {{ item.name }}
                <el-tag
                  v-if="item.kind === 'FAMILY'"
                  size="small"
                  type="info"
                  class="ml-1"
                >
                  目录
                </el-tag>
              </div>
              <div class="standard-item__meta">
                {{ categoryLabel(item.categoryCode)
                }}<template v-if="item.levelCode">
                  / {{ levelLabel(item.levelCode) }}</template
                >
              </div>
            </div>
            <div class="standard-item__actions" @click.stop>
              <SrvfStatusTag
                :value="displayStatus(item)"
                :label-dict="STANDARD_STATUS_LABEL"
                :tag-dict="STANDARD_STATUS_TAG"
              />
              <el-dropdown v-if="canUpdate || canDelete" trigger="click">
                <el-button
                  link
                  :icon="useRenderIcon(More)"
                  aria-label="更多操作"
                />
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item v-if="canUpdate">
                      <el-button
                        class="reset-margin!"
                        link
                        :icon="useRenderIcon(EditPen)"
                        @click="openStandardDialog('编辑', item)"
                      >
                        编辑
                      </el-button>
                    </el-dropdown-item>
                    <el-dropdown-item v-if="canUpdate">
                      <el-button
                        class="reset-margin!"
                        link
                        :type="item.status === 'ACTIVE' ? 'warning' : 'success'"
                        @click="handleToggleStandardStatus(item)"
                      >
                        {{ item.status === "ACTIVE" ? "停用" : "启用" }}
                      </el-button>
                    </el-dropdown-item>
                    <el-dropdown-item v-if="canDelete" divided>
                      <el-button
                        class="reset-margin!"
                        link
                        type="danger"
                        :icon="useRenderIcon(Delete)"
                        @click="handleDeleteStandard(item)"
                      >
                        删除
                      </el-button>
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </div>
          </div>
          <el-empty
            v-if="!standardList.length"
            :description="
              standardLoading
                ? '加载中'
                : '还没有证书标准。点右上角「新建标准」开始收录'
            "
            :image-size="64"
          />
        </el-scrollbar>
      </el-card>

      <!-- 右：选中标准的认定规则版本 -->
      <div class="min-w-0">
        <PureTableBar
          class="policy-table"
          :columns="policyColumns"
          @refresh="fetchPolicies"
        >
          <template #title>
            <h2 class="srvf-section-title truncate">
              {{
                selectedStandard
                  ? `认定规则 · ${selectedStandard.name}`
                  : "认定规则"
              }}
            </h2>
          </template>
          <template #buttons>
            <el-button
              v-if="canCreatePolicy"
              type="primary"
              :disabled="
                !selectedStandard || selectedStandard.kind === 'FAMILY'
              "
              :icon="useRenderIcon(AddFill)"
              @click="openPolicyDialog('新建')"
            >
              新建版本
            </el-button>
          </template>
          <template v-slot="{ size, dynamicColumns }">
            <SrvfPermEmpty
              v-if="!canReadPolicy"
              action="查看认定规则"
              code="certificate-recognition-policy.read.record"
            />
            <el-empty
              v-else-if="!selectedStandard"
              :image-size="64"
              description="选择证书标准后即可查看认定规则版本"
            />
            <el-empty
              v-else-if="selectedStandard.kind === 'FAMILY'"
              :image-size="64"
              description="这是目录节点，只用来给证书分组，本身不需要认定规则"
            />
            <template v-else>
              <el-alert
                v-if="selectedPendingRecognition"
                class="mb-3"
                type="warning"
                show-icon
                :closable="false"
                title="这个标准「已收录待认定」"
              >
                <div class="leading-6">
                  请先启用这项标准的认定规则，再登记证书或通过招新申报。
                  <el-button
                    v-if="canCreatePolicy"
                    link
                    type="primary"
                    @click="openPolicyDialog('新建')"
                  >
                    去建认定规则
                  </el-button>
                </div>
              </el-alert>
              <pure-table
                row-key="id"
                adaptive
                class="srvf-adaptive-table"
                show-overflow-tooltip
                :adaptiveConfig="{ offsetBottom: 108 }"
                align-whole="left"
                table-layout="auto"
                :loading="policyLoading"
                :size="size"
                :data="policyList"
                :columns="dynamicColumns"
                :header-cell-style="{
                  background: 'var(--el-fill-color-light)',
                  color: 'var(--el-text-color-primary)'
                }"
              >
                <template #policyVersion="{ row }">
                  第 {{ row.version }} 版
                </template>
                <template #policyStatus="{ row }">
                  <SrvfStatusTag
                    :value="row.status"
                    :label-dict="POLICY_STATUS_LABEL"
                    :tag-dict="POLICY_STATUS_TAG"
                  />
                </template>
                <template #policyOperation="{ row }">
                  <el-button
                    v-if="canUpdatePolicy && row.status === 'DRAFT'"
                    class="reset-margin"
                    link
                    type="primary"
                    :size="size"
                    @click="handleActivatePolicy(row)"
                  >
                    激活
                  </el-button>
                  <el-button
                    v-if="canUpdatePolicy && row.status === 'DRAFT'"
                    class="reset-margin"
                    link
                    :size="size"
                    :icon="useRenderIcon(EditPen)"
                    @click="openPolicyDialog('编辑', row)"
                  >
                    编辑
                  </el-button>
                  <el-button
                    v-if="canDeletePolicy && row.status === 'DRAFT'"
                    class="reset-margin"
                    link
                    type="danger"
                    :size="size"
                    :icon="useRenderIcon(Delete)"
                    @click="handleDeletePolicy(row)"
                  >
                    删除
                  </el-button>
                  <span
                    v-if="row.status !== 'DRAFT'"
                    class="text-(--el-text-color-secondary)"
                  >
                    {{ row.status === "ACTIVE" ? "生效中，只读" : "已停用" }}
                  </span>
                </template>
              </pure-table>
            </template>
          </template>
        </PureTableBar>
      </div>
    </div>
  </div>
  <div v-else class="main">
    <SrvfPermEmpty
      action="查看证书标准库"
      code="certificate-standard.read.record"
    />
  </div>
</template>

<style scoped lang="scss">
.main {
  margin: 24px 24px 0 !important;

  @media (width <= 760px) {
    margin: 12px 12px 0 !important;
  }
}

.standards-layout {
  --standard-list-height: max(240px, 100vh - 320px);

  display: grid;
  grid-template-columns: minmax(288px, 32%) minmax(0, 1fr);
  gap: 12px;
  align-items: start;

  @media (width <= 1040px) {
    --standard-list-height: 260px;

    grid-template-columns: minmax(0, 1fr);
  }

  :deep(.policy-table:not(.fixed)) {
    padding-bottom: 0;
    margin-top: 0;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: var(--el-border-radius-base);

    > .justify-between {
      padding-inline: 8px;
    }
  }
}

.standard-nav {
  min-width: 0;

  :deep(.el-card__header) {
    padding: 16px;
  }

  :deep(.el-empty) {
    padding-inline: 16px;
  }
}

.standard-item {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  cursor: pointer;
  border-bottom: 1px solid var(--el-border-color-lighter);
  transition: background-color 0.2s;

  &:hover {
    background-color: var(--el-fill-color-light);
  }

  &.is-selected {
    background-color: var(--el-color-primary-light-9);

    .standard-item__label {
      font-weight: 600;
      color: var(--el-color-primary);
    }
  }

  &__main {
    flex: 1;
    min-width: 0;
  }

  &__label {
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 500;
    white-space: nowrap;
  }

  &__meta {
    margin-top: 2px;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    white-space: nowrap;
  }

  &__actions {
    display: flex;
    flex-shrink: 0;
    gap: 6px;
    align-items: center;
  }
}
</style>
