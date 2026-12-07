<script setup lang="ts">
import { SrvfPermEmpty } from "@/srvf-kit";
import { onMounted } from "vue";
import { PureTableBar } from "@/components/RePureTableBar";
import { useMembershipConflicts } from "./utils/hook";

defineOptions({
  name: "SrvfMembershipConflicts"
});

const {
  canRead,
  loading,
  total,
  failed,
  columns,
  dataList,
  typeLabel,
  onSearch,
  goMember
} = useMembershipConflicts();

onMounted(() => {
  onSearch();
});
</script>

<template>
  <div class="main">
    <template v-if="canRead">
      <el-alert
        v-if="failed"
        class="mb-2"
        title="未能取得部门归属冲突结果"
        type="error"
        show-icon
        :closable="false"
      >
        <el-button size="small" @click="onSearch">重试检查</el-button>
      </el-alert>
      <el-alert
        v-else
        class="mb-2"
        :title="
          total === null
            ? '正在检查队员的部门归属…'
            : total === 0
              ? '未发现部门归属冲突'
              : `发现 ${total} 项部门归属冲突，请逐项排查`
        "
        :type="total === null ? 'info' : total === 0 ? 'success' : 'warning'"
        show-icon
        :closable="false"
      />
      <PureTableBar :columns="columns" @refresh="onSearch">
        <template #title>
          <h1 class="srvf-page-title truncate">部门归属冲突检查</h1>
        </template>
        <template v-slot="{ size, dynamicColumns }">
          <pure-table
            row-key="type"
            adaptive
            class="srvf-adaptive-table"
            :adaptiveConfig="{ offsetBottom: 108 }"
            align-whole="center"
            table-layout="auto"
            :loading="loading"
            :size="size"
            :data="dataList"
            :empty-text="
              failed
                ? '结果暂未取得'
                : total === null
                  ? '正在检查'
                  : '未发现冲突'
            "
            :columns="dynamicColumns"
            :header-cell-style="{
              background: 'var(--el-fill-color-light)',
              color: 'var(--el-text-color-primary)'
            }"
          >
            <template #type="{ row }">
              <el-tag type="warning">{{ typeLabel(row.type) }}</el-tag>
            </template>
            <template #operation="{ row }">
              <el-button
                v-if="row.memberId"
                class="reset-margin"
                link
                :size="size"
                @click="goMember(row)"
              >
                队员档案
              </el-button>
              <span v-else>—</span>
            </template>
          </pure-table>
        </template>
      </PureTableBar>
    </template>
    <SrvfPermEmpty v-else action="查看归属" code="membership.list.record" />
  </div>
</template>

<style scoped lang="scss">
.main {
  margin: 24px 24px 0 !important;
}
</style>
