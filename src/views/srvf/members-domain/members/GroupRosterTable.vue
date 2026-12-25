<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  watch
} from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import {
  groupRoster,
  supervisedRoster,
  type GroupRosterMemberDto,
  type SupervisedRosterMemberDto
} from "@/api/srvf-group-roster";
import { isCurrentSessionEpoch, recentSessionEpoch } from "@/utils/auth";
import { SrvfFilterBar, SrvfListPage, useSrvfList } from "@/srvf-kit";
import {
  responseStatus,
  useRosterContact,
  type RosterChoice
} from "./utils/roster";

const props = defineProps<{
  group: RosterChoice;
  groups: RosterChoice[];
  contactEnabled: boolean;
}>();
const emit = defineEmits<{
  select: [key: string];
  denied: [key: string];
  contactDenied: [key: string];
  refresh: [];
}>();
const keyword = ref("");
const applied = ref("");
const title = computed(() =>
  props.group.kind === "group" ? "本组名册" : "分管名册"
);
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
  { label: "所属小组", prop: "groupName", minWidth: 134, slot: "groupName" }
];
if (props.contactEnabled) {
  columns.push({ label: "档案电话", slot: "contact", minWidth: 192 });
}

type Member = GroupRosterMemberDto | SupervisedRosterMemberDto;
type Search = NonNullable<Parameters<typeof groupRoster.list>[1]>;
const { contact, clearContact, revealContact } = useRosterContact();
const session = recentSessionEpoch.value;
let listRequest = 0;
const {
  dataList,
  loading,
  pagination,
  loadFailed,
  onSearch,
  onFilterChange,
  handleCurrentChange,
  handleSizeChange
} = useSrvfList<Member, Search>({
  clearRowsOnLoad: true,
  errorMessage: "加载成员名册失败",
  buildParams: () => ({ keyword: applied.value || undefined }),
  async fetch(query) {
    clearContact();
    const ticket = ++listRequest;
    const { key, kind, id } = props.group;
    const api = kind === "group" ? groupRoster : supervisedRoster;
    try {
      return await api.list(id, query);
    } catch (error) {
      const status = responseStatus(error);
      if (
        ticket === listRequest &&
        isCurrentSessionEpoch(session) &&
        (status === 401 || status === 403 || status === 404)
      )
        emit("denied", key);
      throw error;
    }
  }
});
const tablePage = computed(() => ({
  ...pagination,
  total: loadFailed.value ? 0 : pagination.total
}));

function viewContact(memberNo: string) {
  const { key, kind, id } = props.group;
  const api = kind === "group" ? groupRoster : supervisedRoster;
  return revealContact(
    memberNo,
    () => api.contact(id, { memberNo }),
    () =>
      props.contactEnabled &&
      isCurrentSessionEpoch(session) &&
      !document.hidden &&
      props.group.key === key &&
      !loading.value &&
      dataList.value.some(row => row.memberNo === memberNo),
    () => emit("contactDenied", key)
  );
}

function select(key: string) {
  clearContact();
  emit("select", key);
}
function refresh() {
  clearContact();
  emit("refresh");
}
function search() {
  applied.value = keyword.value.trim();
  onFilterChange();
}
function reset() {
  keyword.value = "";
  search();
}

watch([keyword, recentSessionEpoch, () => props.group.key], clearContact, {
  flush: "sync"
});
onBeforeRouteLeave(clearContact);
onBeforeRouteUpdate(clearContact);
onDeactivated(clearContact);
onMounted(() => {
  document.addEventListener("visibilitychange", clearContact);
  window.addEventListener("blur", clearContact);
  window.addEventListener("pagehide", clearContact);
  void onSearch();
});
onBeforeUnmount(() => {
  ++listRequest;
  clearContact();
  document.removeEventListener("visibilitychange", clearContact);
  window.removeEventListener("blur", clearContact);
  window.removeEventListener("pagehide", clearContact);
});
</script>
<template>
  <SrvfListPage
    :can-read="true"
    :title="title"
    row-key="memberNo"
    :columns="columns"
    :data-list="dataList"
    :loading="loading"
    :pagination="tablePage"
    :empty-action="'查看' + title"
    flow-on-narrow
    compact-empty
    :empty-text="
      loadFailed
        ? '读取失败，请刷新重试'
        : applied
          ? '没有匹配的成员'
          : '当前范围暂无有效成员'
    "
    @refresh="refresh"
    @page-size-change="handleSizeChange"
    @page-current-change="handleCurrentChange"
  >
    <template #filters>
      <SrvfFilterBar :loading="loading" @apply="search" @reset="reset">
        <el-form-item class="group-option" label="范围">
          <el-select
            v-if="groups.length > 1"
            :model-value="group.key"
            aria-label="切换名册范围"
            @change="select"
          >
            <el-option
              v-for="option in groups"
              :key="option.key"
              :label="option.label"
              :value="option.key"
            />
          </el-select>
          <el-text v-else tag="strong">{{ group.label }}</el-text>
        </el-form-item>
        <el-form-item label="队员">
          <el-input
            v-model="keyword"
            :maxlength="64"
            autocomplete="off"
            placeholder="姓名或完整队员编号"
            aria-label="搜索名册队员"
            clearable
            @clear="reset"
          />
        </el-form-item>
      </SrvfFilterBar>
    </template>
    <template #grade="{ row }">{{ row.gradeLabel || "—" }}</template>
    <template #department="{ row }">{{ row.departmentName || "—" }}</template>
    <template #groupName="{ row }">{{ row.groupName || "—" }}</template>
    <template #contact="{ row }">
      <div
        v-if="contact && contact.memberNo === row.memberNo"
        class="contact-result"
      >
        <el-text v-if="contact.status === 'visible'" tag="strong">{{
          contact.mobile
        }}</el-text>
        <el-text v-else-if="contact.status === 'pending'" type="info"
          >正在核对…</el-text
        >
        <el-text v-else-if="contact.status === 'empty'" type="info"
          >未登记联系电话</el-text
        >
        <el-text v-else-if="contact.status === 'limited'" type="warning"
          >查看频繁，请稍后再试</el-text
        >
        <el-text v-else type="warning">暂时无法查看</el-text>
        <el-button link type="primary" @click="clearContact">收起</el-button>
      </div>
      <el-button v-else link type="primary" @click="viewContact(row.memberNo)"
        >查看电话</el-button
      >
    </template>
  </SrvfListPage>
</template>
<style scoped>
.group-option.el-form-item :deep(.el-form-item__content) {
  width: min(300px, 60vw);
}

.contact-result {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
</style>
