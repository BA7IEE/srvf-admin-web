<script setup lang="ts" generic="T extends Record<string, any>">
import { useSlots, computed } from "vue";
import type { PaginationProps } from "@pureadmin/table";
import { PureTableBar } from "@/components/RePureTableBar";
import SrvfPermEmpty from "./SrvfPermEmpty.vue";
import SrvfPageIntro from "./SrvfPageIntro.vue";

defineOptions({
  name: "SrvfListPage"
});

const props = withDefaults(
  defineProps<{
    /** 读权限门；false 时渲染权限空态（emptyAction/emptyCode），不渲染表格 */
    canRead: boolean;
    /** 页面标题：渲染成表格工具栏里的 <h1> */
    title: string;
    /** 列定义：供 PureTableBar 列设置面板 + 表格实际渲染共用 */
    columns: TableColumnList;
    loading: boolean;
    dataList: T[];
    pagination: PaginationProps;
    rowKey?: string;
    /** 权限空态：被拦下的动作，如「查看队员」 */
    emptyAction: string;
    /** 权限空态：相关 RBAC 码（备查） */
    emptyCode?: string;
    /** 页头一句话说明（有值且有读权限时渲染 SrvfPageIntro） */
    intro?: string;
    /** 窄屏让表格随内容展开，避免长页头把自适应表格压到不足一行。 */
    flowOnNarrow?: boolean;
    /** 空结果时按内容显示，分页器只在有记录时出现。 */
    compactEmpty?: boolean;
    /** 表格空状态的文案；不传时用 Element Plus 默认的「暂无数据」 */
    emptyText?: string;
    /** 正文默认左对齐，列定义可单独指定数字、状态及操作的对齐方式。 */
    contentAlign?: "center" | "left";
  }>(),
  { rowKey: "id", emptyCode: "", intro: "", contentAlign: "left" }
);

defineEmits<{
  (e: "refresh"): void;
  (e: "page-size-change", val: number): void;
  (e: "page-current-change", val: number): void;
  (e: "selection-change", rows: T[]): void;
}>();

// PureTableBar 管理列顺序、显隐和固定位置。只为没有显式指定的列补上展示对齐。
const tableColumns = computed<TableColumnList>(() =>
  props.columns.map(column => {
    if (column.align) return column;
    if (column.slot === "operation") return { ...column, align: "right" };
    if (
      column.type === "selection" ||
      ["status", "statusCode", "success"].includes(column.slot ?? "")
    ) {
      return { ...column, align: "center" };
    }
    return column;
  })
);

/** 页面级区域由本组件承载，其他具名插槽转发给表格。 */
const slots = useSlots();
const columnSlotNames = computed(() =>
  Object.keys(slots).filter(
    name => !["buttons", "banner", "filters"].includes(name)
  )
);
</script>

<template>
  <div class="main" :class="{ 'flow-on-narrow': flowOnNarrow }">
    <SrvfPageIntro v-if="intro && canRead" class="mb-2" :title="intro" />
    <template v-if="canRead">
      <slot name="filters" />
      <slot name="banner" />
    </template>
    <PureTableBar
      v-if="canRead"
      :columns="tableColumns"
      @refresh="$emit('refresh')"
    >
      <template #title>
        <h1 class="srvf-page-title truncate">{{ title }}</h1>
      </template>
      <template #buttons>
        <slot name="buttons" />
      </template>
      <template v-slot="{ size, dynamicColumns }">
        <pure-table
          :row-key="rowKey"
          adaptive
          class="srvf-adaptive-table"
          :class="{ 'compact-empty': compactEmpty && !dataList.length }"
          :adaptiveConfig="{ offsetBottom: 108 }"
          :align-whole="contentAlign"
          table-layout="auto"
          :loading="loading"
          :size="size"
          :data="dataList"
          :columns="dynamicColumns"
          :empty-text="emptyText"
          :pagination="pagination"
          :paginationSmall="size === 'small' ? true : false"
          :header-cell-style="{
            background: 'var(--el-fill-color-light)',
            color: 'var(--el-text-color-primary)'
          }"
          @page-size-change="$emit('page-size-change', $event)"
          @page-current-change="$emit('page-current-change', $event)"
          @selection-change="$emit('selection-change', $event)"
        >
          <template
            v-for="name in columnSlotNames"
            :key="name"
            #[name]="slotProps"
          >
            <slot :name="name" v-bind="{ ...(slotProps ?? {}), size }" />
          </template>
        </pure-table>
      </template>
    </PureTableBar>
    <SrvfPermEmpty v-else :action="emptyAction" :code="emptyCode" />
  </div>
</template>

<style scoped lang="scss">
.main.main-content {
  margin: 24px 24px 0 !important;

  @media (width <= 760px) {
    margin: 12px 12px 0 !important;
  }
}

:deep(.el-table.compact-empty) {
  height: auto !important;
  min-height: 0;
}

:deep(.el-pagination.compact-empty) {
  display: none !important;
}

/* 自适应表格用内联高度占满剩余视口。长页头在手机上可能让它不足一行；
   覆盖高度而不重挂表格，避免旧实例的 resize 回调访问已卸载的表格。 */
@media (width <= 760px) {
  .flow-on-narrow :deep(.el-table) {
    height: auto !important;
    min-height: 0;
  }
}
</style>
