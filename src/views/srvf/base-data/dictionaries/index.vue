<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onActivated,
  onDeactivated,
  ref,
  watch
} from "vue";
import { SrvfPermEmpty, SrvfStatusTag } from "@/srvf-kit";
import { PureTableBar } from "@/components/RePureTableBar";
import type { DictItemTreeNode } from "@/api/srvf-dict";
import type { FormInstance } from "element-plus";
import DictItemForm from "./item-form.vue";
import DictTypeForm from "./type-form.vue";
import { useDictTypes } from "./utils/hook";

defineOptions({ name: "SrvfDictionaries" });

const {
  canRead,
  canReadItem,
  canCreateType,
  canUpdateType,
  canDeleteType,
  canCreateItem,
  canUpdateItem,
  canDeleteItem,
  typeLoading,
  typeKeyword,
  filteredTypeList,
  selectedType,
  fetchTypes,
  selectType,
  typeError,
  itemTree,
  itemLoading,
  itemError,
  fetchItems,
  dialog,
  saving,
  receipt,
  submit,
  dismiss,
  leave,
  openTypeDialog,
  openItemDialog,
  handleToggleTypeStatus,
  handleToggleItemStatus,
  handleDeleteType,
  handleDeleteItem
} = useDictTypes();

const labels = { ACTIVE: "启用", INACTIVE: "停用" };
const tags = { ACTIVE: "success", INACTIVE: "info" } as const;
const columns = computed<TableColumnList>(() => [
  { label: "选项名称与编号", slot: "name", minWidth: 190, align: "left" },
  { label: "排序", prop: "sortOrder", width: 68 },
  { label: "状态", slot: "status", width: 84 },
  ...(canUpdateItem.value || canDeleteItem.value
    ? [{ label: "操作", slot: "actions", fixed: "right" as const, width: 176 }]
    : [])
]);

const refreshItems = ref<HTMLButtonElement>();
const form = ref<{ getRef: () => FormInstance }>();
const checking = ref(false);
const review = ref(false);
const title = ref<HTMLElement>();
const summary = ref<HTMLElement>();
const formAction = computed(
  () => dialog.value?.action === "新建" || dialog.value?.action === "编辑"
);
let trigger: HTMLElement | null = null;
watch(
  dialog,
  value => {
    if (!value) return;
    trigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    review.value = false;
    checking.value = false;
  },
  { flush: "sync" }
);

function parentName(tree: DictItemTreeNode[], id: string): string {
  for (const node of tree) {
    if (node.id === id) return `${node.label}（${node.code}）`;
    const child = parentName(node.children, id);
    if (child) return child;
  }
  return "";
}

async function proceed() {
  const op = dialog.value;
  if (!op || checking.value || saving.value) return;
  if (formAction.value && !review.value) {
    checking.value = true;
    try {
      const valid = await form.value
        ?.getRef()
        .validate()
        .catch(() => false);
      if (!valid || dialog.value !== op) return;
      review.value = true;
      await nextTick();
      summary.value?.focus();
    } finally {
      if (dialog.value === op) checking.value = false;
    }
    return;
  }
  await submit(op);
}

async function backToForm() {
  review.value = false;
  await nextTick();
  form.value?.getRef().$el.querySelector("input:not(:disabled)")?.focus();
}

function restoreFocus() {
  if (dialog.value) return;
  if (trigger?.isConnected && !trigger.matches(":disabled")) trigger.focus();
  else title.value?.focus();
}

async function reloadItems() {
  await fetchItems();
  await nextTick();
  if (document.activeElement === document.body)
    (refreshItems.value ?? title.value)?.focus();
}

let returning = false;
let visible = true;
watch(saving, busy => {
  if (!busy && returning && visible) {
    returning = false;
    void fetchTypes();
  }
});
onDeactivated(() => {
  visible = false;
  returning = true;
  leave();
});
onActivated(() => {
  visible = true;
  if (saving.value) return;
  if (returning) void fetchTypes();
  returning = false;
});
onMounted(fetchTypes);
</script>

<template>
  <div v-if="canRead" class="options">
    <header class="line">
      <h1 ref="title" tabindex="-1" class="srvf-page-title">选项管理</h1>
      <el-button
        v-if="canCreateType"
        :disabled="typeLoading || saving"
        @click="openTypeDialog('新建')"
        >新建分类</el-button
      >
    </header>
    <div class="workspace">
      <nav aria-label="选项分类">
        <div class="line">
          <h2>分类（{{ filteredTypeList.length }}）</h2>
          <el-button
            text
            :loading="typeLoading"
            :disabled="saving"
            @click="fetchTypes"
            >刷新分类</el-button
          >
        </div>
        <el-input
          v-model="typeKeyword"
          clearable
          aria-label="查找分类名称或编号"
          placeholder="查找分类名称或编号"
        />
        <div v-if="typeError" role="alert">
          <p>{{ typeError }}</p>
          <el-button @click="fetchTypes">重试</el-button>
        </div>
        <p v-else-if="typeLoading" role="status">正在读取分类…</p>
        <div v-else class="choices">
          <button
            v-for="type in filteredTypeList"
            :key="type.id"
            type="button"
            :aria-pressed="selectedType?.id === type.id"
            :disabled="saving"
            @click="selectType(type)"
          >
            <span
              >{{ type.label }}<small>{{ type.code }}</small></span
            >
            <span>{{ labels[type.status] }}</span>
          </button>
          <el-empty
            v-if="!filteredTypeList.length"
            :image-size="54"
            :description="typeKeyword ? '没有匹配的分类' : '暂无分类'"
          />
        </div>
      </nav>

      <section aria-label="当前分类">
        <el-alert
          v-if="receipt"
          role="status"
          :title="receipt.text"
          :type="receipt.ok ? 'success' : 'warning'"
          show-icon
          :closable="false"
        />
        <el-empty
          v-if="!selectedType"
          :description="
            typeLoading ? '正在读取分类' : '选择分类，查看和管理选项'
          "
        />
        <template v-else>
          <div class="line">
            <div>
              <h2>{{ selectedType.label }}</h2>
              <small
                >{{ selectedType.code }} · 排序 {{ selectedType.sortOrder }} ·
                {{ labels[selectedType.status] }}</small
              >
            </div>
            <div class="actions">
              <el-button
                v-if="canUpdateType"
                link
                type="primary"
                @click="openTypeDialog('编辑', selectedType)"
                >编辑分类</el-button
              >
              <el-button
                v-if="canUpdateType"
                link
                @click="handleToggleTypeStatus(selectedType)"
                >{{
                  selectedType.status === "ACTIVE" ? "停用分类" : "启用分类"
                }}</el-button
              >
              <el-button
                v-if="canDeleteType"
                link
                type="danger"
                @click="handleDeleteType(selectedType)"
                >删除分类</el-button
              >
            </div>
          </div>

          <div class="line items">
            <h2>分类下的选项</h2>
            <el-button
              v-if="canCreateItem"
              type="primary"
              :disabled="itemLoading || !!itemError || saving"
              @click="openItemDialog('新建')"
              >新建选项</el-button
            >
          </div>
          <SrvfPermEmpty
            v-if="!canReadItem"
            action="查看选项"
            code="dict.read.item"
          />
          <p v-else-if="itemLoading" role="status">
            正在读取「{{ selectedType.label }}」的选项…
          </p>
          <div v-else-if="itemError" role="alert">
            <p>{{ itemError }}</p>
            <el-button @click="reloadItems">重新读取选项</el-button>
          </div>
          <PureTableBar
            v-else
            :key="[selectedType.id, canUpdateItem, canDeleteItem].join(':')"
            :columns="columns"
            @refresh="fetchItems"
          >
            <template #title>
              <button
                ref="refreshItems"
                type="button"
                class="reload"
                @click="reloadItems"
              >
                刷新选项
              </button>
            </template>
            <template #default="{ size, dynamicColumns }">
              <pure-table
                row-key="id"
                default-expand-all
                :indent="18"
                :size="size"
                :columns="dynamicColumns"
                :data="itemTree"
                empty-text="此分类暂无选项"
                align-whole="left"
              >
                <template #name="{ row }">
                  <span class="name"
                    >{{ row.label }}<small>{{ row.code }}</small></span
                  >
                </template>
                <template #status="{ row }">
                  <SrvfStatusTag
                    :value="row.status"
                    :label-dict="labels"
                    :tag-dict="tags"
                  />
                </template>
                <template #actions="{ row }">
                  <el-button
                    v-if="canUpdateItem"
                    link
                    type="primary"
                    :aria-label="'编辑 ' + row.label + ' ' + row.code"
                    @click="openItemDialog('编辑', row)"
                    >编辑</el-button
                  >
                  <el-button
                    v-if="canUpdateItem"
                    link
                    :aria-label="
                      (row.status === 'ACTIVE' ? '停用 ' : '启用 ') +
                      row.label +
                      ' ' +
                      row.code
                    "
                    @click="handleToggleItemStatus(row)"
                  >
                    {{ row.status === "ACTIVE" ? "停用" : "启用" }}
                  </el-button>
                  <el-button
                    v-if="canDeleteItem"
                    link
                    type="danger"
                    :aria-label="'删除 ' + row.label + ' ' + row.code"
                    @click="handleDeleteItem(row)"
                    >删除</el-button
                  >
                </template>
              </pure-table>
            </template>
          </PureTableBar>
        </template>
      </section>
    </div>

    <el-dialog
      :model-value="!!dialog"
      width="min(560px, 94vw)"
      destroy-on-close
      :title="dialog ? dialog.action + (dialog.item ? '选项' : '分类') : ''"
      :close-on-click-modal="false"
      :close-on-press-escape="!saving"
      :show-close="!saving"
      @update:model-value="dismiss"
      @closed="restoreFocus"
    >
      <template v-if="dialog">
        <div v-if="dialog.owner" class="owner">
          所属分类 · {{ dialog.model.typeLabel }} ·
          {{ labels[dialog.owner.status] }}
        </div>
        <p v-if="dialog.row">
          当前值 · {{ dialog.row.label }}（{{ dialog.row.code }}） · 排序
          {{ dialog.row.sortOrder }} · {{ labels[dialog.row.status] }}
        </p>
        <div v-if="formAction" v-show="!review">
          <DictItemForm
            v-if="dialog.item"
            ref="form"
            :form-inline="dialog.model"
            :parent-tree-data="itemTree"
          />
          <DictTypeForm v-else ref="form" :form-inline="dialog.model" />
        </div>
        <div v-if="review" ref="summary" tabindex="-1">
          <p>
            提交后 · {{ dialog.model.label }}（{{ dialog.model.code }}） · 排序
            {{ dialog.model.sortOrder }}
          </p>
          <p v-if="dialog.item && !dialog.row">
            上级选项 ·
            {{
              dialog.model.parentId
                ? parentName(itemTree, dialog.model.parentId)
                : "无（第一级）"
            }}
          </p>
        </div>
        <p v-else-if="!formAction">
          确定{{ dialog.action }}这个{{ dialog.item ? "选项" : "分类" }}吗？
        </p>
      </template>
      <template #footer>
        <el-button :disabled="saving" @click="dismiss">取消</el-button>
        <el-button v-if="review" :disabled="saving" @click="backToForm"
          >返回修改</el-button
        >
        <el-button
          :type="dialog?.action === '删除' ? 'danger' : 'primary'"
          :loading="saving || checking"
          @click="proceed"
        >
          {{
            formAction && !review ? "核对内容" : "确认" + (dialog?.action ?? "")
          }}
        </el-button>
      </template>
    </el-dialog>
  </div>
  <SrvfPermEmpty v-else action="查看选项分类" code="dict.read.type" />
</template>

<style scoped lang="scss">
.options {
  font-size: 14px;
  color: var(--el-text-color-primary);
  overflow-wrap: anywhere;
}

.workspace {
  display: grid;
  grid-template-columns: clamp(220px, 22vw, 320px) minmax(0, 1fr);
  gap: 16px;
}

nav,
section {
  min-width: 0;
  padding: 16px;
  background: var(--el-bg-color);
  border-radius: var(--el-border-radius-base);
}

.line,
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.line {
  justify-content: space-between;
  margin-bottom: 12px;
}

h2 {
  font-size: 16px;
  font-weight: 600;
}

small {
  display: block;
  font-size: 12px;
  color: var(--el-text-color-regular);
}

.choices {
  max-height: calc(100vh - 290px);
  margin-top: 12px;
  overflow: auto;
}

.choices button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px;
  width: 100%;
  padding: 12px;
  color: inherit;
  text-align: left;
  cursor: pointer;
  background: transparent;
  border: 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.reload {
  color: var(--el-color-primary);
  cursor: pointer;
  background: transparent;
  border: 0;
}

.choices button:hover {
  background: var(--el-fill-color-light);
}

.choices button[aria-pressed="true"] {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  box-shadow: inset 3px 0 var(--el-color-primary);
}

.choices button:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -3px;
}

.items {
  padding-top: 16px;
  border-top: 1px solid var(--el-border-color);
}

.owner,
.el-alert {
  margin-bottom: 16px;
}

.name {
  display: inline-block;
  max-width: 100%;
  vertical-align: middle;
}

@media (width <= 1100px) {
  .workspace {
    grid-template-columns: minmax(0, 1fr);
  }

  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(210px, 100%), 1fr));
    max-height: 148px;
  }
}
</style>
