<script setup lang="ts">
import { type ComponentPublicInstance, onMounted, ref, watch } from "vue";
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRoute,
  useRouter
} from "vue-router";
import MemberGroupRoster from "./MemberGroupRoster.vue";
import { useMembers } from "./utils/hook";
import {
  memberListQuery,
  memberListScope,
  memberScrollEntry,
  memberScrollPosition,
  saveMemberScroll
} from "./utils/list-context";
import type { MemberItem } from "@/api/srvf-member";
import {
  formatVisibleMember,
  visibleMemberName
} from "@/srvf-kit/utils/member-label";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { SrvfFilterBar, SrvfListPage } from "@/srvf-kit";

import ArrowDown from "~icons/ep/arrow-down";
import AddFill from "~icons/ri/add-circle-line";

defineOptions({
  name: "SrvfMembers"
});

const route = useRoute();
const router = useRouter();
const list = ref<ComponentPublicInstance>();
const showMembers = ref(false);
const recheckingMembers = ref(false);
const scope = memberListScope();
const fullPath = route.fullPath;
let scrollKey: string | undefined;
let ready = false;

function scrollContainers() {
  const root: HTMLElement | undefined = list.value?.$el;
  return {
    outer: root?.closest(".el-scrollbar__wrap") ?? document.scrollingElement,
    table: root?.querySelector(".el-table__body-wrapper .el-scrollbar__wrap")
  };
}

function saveScroll() {
  if (!ready || !scrollKey || scope !== memberListScope()) return;
  const { outer, table } = scrollContainers();
  saveMemberScroll(scrollKey, outer?.scrollTop ?? 0, table?.scrollTop ?? 0);
}

onBeforeRouteLeave(saveScroll);
onBeforeRouteUpdate(saveScroll);

const {
  canRead,
  canCreate,
  refreshCreateAccess,
  rowAllowed,
  canUpdate,
  canDelete,
  canUpdateStatus,
  canBulkGrant,
  loading,
  loadFailed,
  retryFailedLoad,
  sessionChanged,
  columns,
  dataList,
  pagination,
  searchForm,
  gradeOptions,
  ensureGradeOptions,
  onSearch,
  applyFilters,
  resetFilters,
  handleSelectionChange,
  openBulkGrantDialog,
  openDialog,
  openCockpit,
  handleDelete,
  handleToggleStatus,
  handleSizeChange,
  handleCurrentChange
} = useMembers();
showMembers.value = canRead;

// 同时有全局名单与小组任职时，两份名单不共享选择或上次加载结果。
function changeMemberView(enabled: boolean) {
  if (enabled === showMembers.value) return;
  handleSelectionChange([]);
  if (enabled && canRead) {
    recheckingMembers.value = true;
    void onSearch();
  }
  showMembers.value = enabled;
}

function canManageRows(id: string) {
  return (
    (canUpdate.value && rowAllowed(id, "member.update.record")) ||
    (canUpdateStatus.value && rowAllowed(id, "member.update.status")) ||
    (canDelete.value && rowAllowed(id, "member.delete.record"))
  );
}

function reloadAfterSessionChange() {
  window.location.reload();
}

function openMemberLink(event: MouseEvent, row: MemberItem) {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  openCockpit(row);
}

onMounted(() => {
  // Consume the one-shot action without dropping shareable list filters.
  if (route.query.create === "1") {
    return router.replace({
      path: route.path,
      query: memberListQuery(route.query),
      state: { srvfMemberQuickCreate: true }
    });
  }
  const history = window.history.state;
  if (history?.srvfMemberQuickCreate === true) {
    window.history.replaceState(
      { ...history, srvfMemberQuickCreate: false },
      ""
    );
    void openDialog("新建");
  }
  if (scope) scrollKey = memberScrollEntry(scope);
  // 等级筛选只展示 member_grade 中的启用项。
  if (canRead) {
    ensureGradeOptions();
    onSearch();
  }
});

watch(
  loading,
  pending => {
    // 读取失败也会清空列表。重试及工具栏刷新成功前，不能重挂带旧总数的表格。
    if (!pending) {
      recheckingMembers.value = loadFailed.value;
      if (loadFailed.value) {
        handleSelectionChange([]);
        void refreshCreateAccess();
      }
    }
    if (pending || loadFailed.value || ready) return;
    requestAnimationFrame(() => {
      if (
        !list.value ||
        route.fullPath !== fullPath ||
        scope !== memberListScope()
      )
        return;
      if (loading.value || loadFailed.value || ready) return;
      ready = true;
      const position = scrollKey && memberScrollPosition(scrollKey);
      const { outer, table } = scrollContainers();
      if (outer) outer.scrollTop = position ? position.outer : 0;
      if (table) table.scrollTop = position ? position.table : 0;
    });
  },
  { flush: "post" }
);
</script>

<!-- 路由使用 out-in 过渡，名单和名册必须保留共同根节点。 -->
<template>
  <div v-if="sessionChanged" class="main">
    <el-alert type="warning" :closable="false" show-icon>
      <template #title>
        <span>登录状态已在其他页面发生变化，请重新加载后继续。</span>
        <el-button link type="primary" @click="reloadAfterSessionChange">
          重新加载
        </el-button>
      </template>
    </el-alert>
  </div>
  <section v-else class="member-directory">
    <MemberGroupRoster
      :can-read-members="canRead"
      @show-members="changeMemberView"
    />
    <!-- 切回时不挂载旧表格，也不让旧总数或上一轮的勾选在慢网下短暂出现。 -->
    <div v-if="showMembers && recheckingMembers && loading" role="status">
      正在核对队员列表权限…
    </div>
    <SrvfListPage
      v-else-if="showMembers"
      :key="
        columns
          .map(column => column.slot || column.type || column.prop)
          .join('-')
      "
      ref="list"
      :can-read="canRead"
      title="队员列表"
      :columns="columns"
      :loading="loading"
      :data-list="dataList"
      :pagination="pagination"
      flow-on-narrow
      compact-empty
      :empty-text="loadFailed ? '队员列表读取失败' : undefined"
      empty-action="查看队员"
      empty-code="member.read.record"
      @refresh="onSearch"
      @page-size-change="handleSizeChange"
      @page-current-change="handleCurrentChange"
      @selection-change="handleSelectionChange"
    >
      <template #banner>
        <el-alert v-if="loadFailed" type="error" :closable="false" show-icon>
          <template #title>
            <span>队员列表读取失败，请检查网络或联系管理员确认权限。</span>
            <el-button link type="primary" @click="retryFailedLoad"
              >重试本页</el-button
            >
          </template>
        </el-alert>
      </template>
      <template #filters>
        <SrvfFilterBar
          :secondary-active="!!(searchForm.status || searchForm.hasAccount)"
          @apply="applyFilters"
          @reset="resetFilters"
        >
          <el-form-item label="队员">
            <el-input
              v-model="searchForm.q"
              aria-label="搜索队员"
              placeholder="姓名、称呼或队员编号"
              clearable
            />
          </el-form-item>
          <el-form-item label="队员等级">
            <el-select
              v-model="searchForm.gradeCode"
              aria-label="队员等级"
              placeholder="全部等级"
              clearable
            >
              <el-option
                v-for="opt in gradeOptions"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
          </el-form-item>
          <template #secondary>
            <el-form-item label="在队状态">
              <el-select
                v-model="searchForm.status"
                aria-label="在队状态"
                placeholder="全部状态"
                clearable
              >
                <el-option label="在队" value="ACTIVE" />
                <el-option label="离队" value="INACTIVE" />
              </el-select>
            </el-form-item>
            <el-form-item label="账号状态">
              <el-select
                v-model="searchForm.hasAccount"
                aria-label="账号状态"
                placeholder="全部账号"
                clearable
              >
                <el-option label="已开通" value="true" />
                <el-option label="未开通" value="false" />
              </el-select>
            </el-form-item>
          </template>
        </SrvfFilterBar>
      </template>
      <template #buttons>
        <el-button
          v-if="canCreate"
          type="primary"
          :icon="useRenderIcon(AddFill)"
          @click="openDialog('新建')"
        >
          新建队员
        </el-button>
        <el-button
          v-if="canBulkGrant && !loading && !loadFailed"
          @click="openBulkGrantDialog"
        >
          批量开通账号
        </el-button>
      </template>
      <template #name="{ row }">
        <router-link
          v-if="row?.id"
          v-slot="{ href }"
          :to="{
            name: 'SrvfMemberCockpit',
            params: { id: row.id },
            query: memberListQuery(route.query)
          }"
          custom
        >
          <a
            class="member-name srvf-list-link"
            :href="href"
            @click="openMemberLink($event, row)"
          >
            {{
              visibleMemberName(row) ||
              row.label?.trim() ||
              row.memberNo?.trim() ||
              "队员档案"
            }}
          </a>
        </router-link>
      </template>
      <template #status="{ row }">
        <el-tag :type="row.status === 'ACTIVE' ? 'success' : 'info'">
          {{ row.status === "ACTIVE" ? "在队" : "离队" }}
        </el-tag>
      </template>
      <template #account="{ row }">
        <el-tag v-if="!row.hasAccount" type="info">未开通</el-tag>
        <el-tag
          v-else
          :type="row.accountStatus === 'ACTIVE' ? 'success' : 'danger'"
        >
          {{ row.accountStatus === "ACTIVE" ? "已开通" : "已停用" }}
        </el-tag>
      </template>
      <template #operation="{ row, size }">
        <el-dropdown
          v-if="canManageRows(row.id)"
          trigger="click"
          class="member-menu"
        >
          <el-button
            link
            :size="size"
            :aria-label="`${formatVisibleMember(row)}的更多操作`"
          >
            更多
            <el-icon class="el-icon--right"><ArrowDown /></el-icon>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                v-if="rowAllowed(row.id, 'member.update.record')"
                @click="openDialog('编辑', row)"
              >
                编辑队员资料
              </el-dropdown-item>
              <el-dropdown-item
                v-if="rowAllowed(row.id, 'member.update.status')"
                @click="handleToggleStatus(row)"
              >
                {{ row.status === "ACTIVE" ? "办理离队" : "恢复在队" }}
              </el-dropdown-item>
              <el-dropdown-item
                v-if="rowAllowed(row.id, 'member.delete.record')"
                divided
                @click="handleDelete(row)"
              >
                <span class="member-delete">删除档案</span>
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </template>
    </SrvfListPage>
  </section>
</template>

<style scoped>
.member-menu {
  margin-left: 8px;
  vertical-align: middle;
}

.member-delete {
  color: var(--el-color-danger);
}
</style>
