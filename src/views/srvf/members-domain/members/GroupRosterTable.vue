<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import {
  groupRoster,
  type GroupRosterMemberDto,
  type GroupRosterOptionDto
} from "@/api/srvf-group-roster";
import { SrvfFilterBar, SrvfListPage, useSrvfList } from "@/srvf-kit";
const props = defineProps<{
  group: GroupRosterOptionDto;
  groups: GroupRosterOptionDto[];
}>();
const emit = defineEmits<{
  select: [id: string];
  denied: [id: string];
  refresh: [];
}>();
// 同部门不同父组也可能有同名子组。只给有权看到且重名的选项加序号。
function label(group: GroupRosterOptionDto) {
  const name = group.departmentName + " · " + group.groupName;
  const same = props.groups.filter(
    g =>
      g.departmentName === group.departmentName &&
      g.groupName === group.groupName
  );
  return same.length > 1
    ? name +
        "（" +
        (same.findIndex(g => g.groupId === group.groupId) + 1) +
        "）"
    : name;
}
const keyword = ref("");
const applied = ref("");
const columns: TableColumnList = [
  { label: "队员编号", prop: "memberNo", minWidth: 112 },
  { label: "姓名", prop: "realName", minWidth: 100 },
  { label: "队员等级", prop: "gradeLabel", minWidth: 128, slot: "grade" },
  {
    label: "所属部门",
    prop: "departmentName",
    minWidth: 140,
    slot: "department"
  },
  { label: "所属小组", prop: "groupName", minWidth: 134 }
];
type Search = NonNullable<Parameters<typeof groupRoster.list>[1]>;
const {
  dataList,
  loading,
  pagination,
  loadFailed,
  onSearch,
  onFilterChange,
  handleCurrentChange,
  handleSizeChange
} = useSrvfList<GroupRosterMemberDto, Search>({
  clearRowsOnLoad: true,
  errorMessage: "加载本组名册失败",
  buildParams: () => ({ keyword: applied.value || undefined }),
  async fetch(query) {
    const id = props.group.groupId;
    try {
      return await groupRoster.list(id, query);
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response
        ?.status;
      if (status === 401 || status === 403 || status === 404)
        emit("denied", id);
      throw error;
    }
  }
});
const tablePage = computed(() => ({
  ...pagination,
  total: loadFailed.value ? 0 : pagination.total
}));
function search() {
  applied.value = keyword.value.trim();
  onFilterChange();
}
function reset() {
  keyword.value = "";
  search();
}
onMounted(() => onSearch());
</script>
<template>
  <SrvfListPage
    :can-read="true"
    title="本组名册"
    row-key="memberNo"
    :columns="columns"
    :data-list="dataList"
    :loading="loading"
    :pagination="tablePage"
    empty-action="查看本组名册"
    empty-code="member.read.group-roster"
    flow-on-narrow
    compact-empty
    :empty-text="
      loadFailed
        ? '读取失败，请刷新重试'
        : applied
          ? '没有匹配的成员'
          : '本组暂无有效成员'
    "
    @refresh="emit('refresh')"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #filters>
      <SrvfFilterBar :loading="loading" @apply="search" @reset="reset">
        <el-form-item class="group-option" label="小组">
          <el-select
            v-if="groups.length > 1"
            :model-value="group.groupId"
            aria-label="切换小组"
            @change="emit('select', $event)"
          >
            <el-option
              v-for="g in groups"
              :key="g.groupId"
              :label="label(g)"
              :value="g.groupId"
            />
          </el-select>
          <el-text v-else tag="strong"
            >{{ group.departmentName }} · {{ group.groupName }}</el-text
          >
        </el-form-item>
        <el-form-item label="队员">
          <el-input
            v-model="keyword"
            :maxlength="64"
            autocomplete="off"
            placeholder="姓名或完整队员编号"
            aria-label="搜索组内队员"
            clearable
            @clear="reset"
          />
        </el-form-item>
      </SrvfFilterBar>
    </template>
    <template #grade="{ row }">{{ row.gradeLabel || "—" }}</template>
    <template #department="{ row }">{{ row.departmentName || "—" }}</template>
  </SrvfListPage>
</template>
<style scoped>
.group-option.el-form-item :deep(.el-form-item__content) {
  width: min(264px, 60vw);
}
</style>
