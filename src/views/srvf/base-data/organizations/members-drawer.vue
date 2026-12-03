<script setup lang="ts">
import { bizErrorMessage } from "@/api/srvf-error";
import dayjs from "dayjs";
import { h, onBeforeUnmount, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { http } from "@/utils/http";
import { actionStateBatch } from "@/api/srvf-authz";
import { deviceDetection } from "@pureadmin/utils";
import { addDialog } from "@/components/ReDialog";
import AddMemberForm, { type AddMemberFormModel } from "./add-member-form.vue";
import {
  getOrganizationMemberships,
  createMemberMembership,
  membershipBizErrorMessage,
  MEMBERSHIP_TYPE_LABEL,
  MEMBERSHIP_STATUS_LABEL,
  MEMBERSHIP_STATUS_TAG,
  type MembershipItem,
  type MembershipListQuery
} from "@/api/srvf-membership";
import { getOrgScopedMemberOptions } from "@/api/srvf-organization";
import { SrvfStatusTag } from "@/srvf-kit";
import { formatMembershipMember } from "@/views/srvf/org-hr/memberships/utils/member-label";

defineOptions({
  name: "SrvfOrgMembersDrawer"
});

/**
 * 组织成员面板（组织轴 memberships）。
 * ⚠️ handoff 踩坑 #9：该端点 status 缺省三态混返（含 ENDED/SUSPENDED 全历史），
 * 默认视图必须显式传 status=ACTIVE；「含历史」开关关掉 ACTIVE 过滤。
 * 「添加成员」是组织轴入口，复用队员360「组织归属」tab 同一条
 * `createMemberMembership`，只是选人来源换成本组织的 members/options 投影。
 */
const props = defineProps<{
  orgId: string;
  orgName: string;
}>();

const router = useRouter();
const canAdd = hasPerms("membership.set.record");
const memberReadCode = "member.read.record";
const addFormRef = ref();
const memberOptionsCache = ref<{ label: string; value: string }[]>([]);
/** 抽屉是父页单实例、orgId 随行切换复用——缓存必须按 orgId 失效，不能只判空 */
let memberOptionsCacheOrgId: string | null = null;

const dataList = ref<MembershipItem[]>([]);
const readableMemberIds = ref(new Set<string>());
const readState = ref<"loading" | "ready" | "failed" | "forbidden">("loading");
const readError = ref("");
/** 默认只看在册（关 = 含 ENDED/SUSPENDED 历史） */
const activeOnly = ref(true);
/** 是否含全部后代组织（默认仅本节点直属） */
const includeDescendants = ref(false);
const keyword = ref("");
const appliedKeyword = ref("");
const pagination = reactive({
  total: 0,
  pageSize: 10,
  currentPage: 1
});

type MemberRead = {
  orgId: string;
  params: MembershipListQuery;
  key: string;
};
let currentRead: MemberRead | undefined;
let disposed = false;
let globalMemberRead: Promise<boolean> | undefined;

function typeLabel(code: string) {
  return MEMBERSHIP_TYPE_LABEL[code] ?? code;
}

async function checkMemberLinks(request: MemberRead, rows: MembershipItem[]) {
  if (!rows.length || !hasPerms(memberReadCode)) return;
  const memberIds = [...new Set(rows.map(row => row.memberId))];
  // 登录缓存合并了全局和范围授权；组织会籍行不能证明队员档案在授权范围内。
  try {
    globalMemberRead ??= http
      .request<{
        code: number;
        data: { permissions: string[] };
      }>("get", "/api/system/v1/rbac/me/permissions")
      .then(
        ({ code, data }) =>
          code === 0 && data.permissions.includes(memberReadCode)
      );
    const hasGlobalRead = await globalMemberRead;
    if (currentRead !== request) return;
    if (hasGlobalRead) {
      readableMemberIds.value = new Set(memberIds);
      return;
    }
    if (!hasPerms("authz.action-state.decision")) return;
    const { code, data } = await actionStateBatch(
      memberIds.map(resourceId => ({
        action: memberReadCode,
        resourceType: "member",
        resourceId
      }))
    );
    if (currentRead === request && code === 0) {
      readableMemberIds.value = new Set(
        data.items
          .filter(
            item =>
              item.allowed &&
              item.action === memberReadCode &&
              item.resourceType === "member"
          )
          .map(item => item.resourceId)
      );
    }
  } catch {
    // 不能确认授权时继续展示组织会籍，但不提供目标入口。
  }
}

async function loadMembers(request: MemberRead) {
  currentRead = request;
  dataList.value = [];
  readableMemberIds.value = new Set();
  readState.value = "loading";
  readError.value = "";
  try {
    const { code, data } = await getOrganizationMemberships(
      request.orgId,
      request.params
    );
    if (currentRead !== request) return;
    if (code !== 0) {
      readState.value = code === 30100 ? "forbidden" : "failed";
      readError.value = "加载组织成员失败";
      return;
    }
    dataList.value = data.items;
    pagination.total = data.total;
    pagination.pageSize = data.pageSize;
    pagination.currentPage = data.page;
    readState.value = "ready";
    void checkMemberLinks(request, data.items);
  } catch (error: unknown) {
    if (currentRead !== request) return;
    const response = (
      error as {
        response?: { status?: number; data?: { code?: number } };
      } | null
    )?.response;
    const forbidden =
      response?.status === 403 || response?.data?.code === 30100;
    readState.value = forbidden ? "forbidden" : "failed";
    readError.value = bizErrorMessage(error, "加载组织成员失败");
  }
}

function onSearch(refresh = false) {
  if (disposed || !props.orgId || readState.value === "forbidden") return;
  const params: MembershipListQuery = {
    page: pagination.currentPage,
    pageSize: pagination.pageSize,
    expand: "member",
    ...(activeOnly.value ? { status: "ACTIVE" } : {}),
    ...(includeDescendants.value ? { includeDescendants: true } : {}),
    ...(appliedKeyword.value ? { q: appliedKeyword.value } : {})
  };
  const key = JSON.stringify(params);
  if (!refresh && currentRead?.orgId === props.orgId && currentRead.key === key)
    return;
  void loadMembers({ orgId: props.orgId, params, key });
}

function retryRead() {
  if (readState.value === "failed" && currentRead) {
    // 保留失败时的页码和已提交条件，不读取后来改动的输入框。
    void loadMembers({ ...currentRead });
  }
}

function submitKeyword() {
  const value = keyword.value.trim();
  if (value === appliedKeyword.value) return;
  appliedKeyword.value = value;
  onFilterChange();
}

function clearKeyword() {
  keyword.value = "";
  submitKeyword();
}

function onFilterChange() {
  pagination.currentPage = 1;
  onSearch();
}

function changePage(page: number, pageSize: number) {
  pagination.currentPage = page;
  pagination.pageSize = pageSize;
  onSearch();
}

function goMember(row: MembershipItem) {
  if (
    !hasPerms(memberReadCode) ||
    !readableMemberIds.value.has(row.memberId) ||
    !dataList.value.includes(row)
  )
    return;
  router.push(`/srvf/members-domain/members/${row.memberId}`);
}

/** 添加成员（组织轴入口）：懒加载本组织队员下拉，按 orgId 缓存复用，弹窗提交后刷新列表 */
async function openAddMemberDialog() {
  if (!props.orgId) return;
  if (memberOptionsCacheOrgId !== props.orgId) {
    memberOptionsCacheOrgId = props.orgId;
    try {
      const { code, data } = await getOrgScopedMemberOptions(props.orgId, {
        limit: 100
      });
      if (code === 0) {
        memberOptionsCache.value = data.items.map(m => ({
          label: `${m.label}（${m.memberNo}）`,
          value: m.id
        }));
      }
    } catch {
      // 拉取失败时下拉为空，不阻塞弹窗打开
    }
  }
  addDialog({
    title: `添加成员 — ${props.orgName}`,
    width: "40%",
    draggable: true,
    fullscreen: deviceDetection(),
    closeOnClickModal: false,
    sureBtnLoading: true,
    props: {
      formInline: {
        memberId: "",
        membershipType: "PRIMARY",
        reason: ""
      } as AddMemberFormModel,
      memberOptions: memberOptionsCache.value
    },
    contentRenderer: () => h(AddMemberForm, { ref: addFormRef }),
    beforeSure: (done, { options, closeLoading }) => {
      const cur = options.props.formInline as AddMemberFormModel;
      addFormRef.value.getRef().validate(async (valid: boolean) => {
        if (!valid) {
          closeLoading();
          return;
        }
        try {
          await createMemberMembership(cur.memberId, {
            organizationId: props.orgId,
            membershipType: cur.membershipType,
            ...(cur.reason ? { reason: cur.reason } : {})
          });
          message("添加成功", { type: "success" });
          done();
          onSearch(true);
        } catch (error: any) {
          message(membershipBizErrorMessage(error, "添加失败"), {
            type: "error"
          });
          closeLoading();
        }
      });
    }
  });
}

watch(
  () => props.orgId,
  () => {
    currentRead = undefined;
    dataList.value = [];
    readState.value = "loading";
    keyword.value = "";
    appliedKeyword.value = "";
    activeOnly.value = true;
    includeDescendants.value = false;
    pagination.total = 0;
    pagination.currentPage = 1;
    pagination.pageSize = 10;
    onSearch();
  },
  { immediate: true, flush: "sync" }
);

onBeforeUnmount(() => {
  disposed = true;
  currentRead = undefined;
});
</script>

<template>
  <div class="drawer-toolbar">
    <el-button v-if="canAdd" type="primary" @click="openAddMemberDialog">
      添加成员
    </el-button>
    <el-input
      v-model="keyword"
      class="w-48!"
      placeholder="搜队员"
      clearable
      :disabled="readState === 'forbidden'"
      @keyup.enter="submitKeyword"
      @clear="clearKeyword"
    />
    <el-button
      type="primary"
      :disabled="readState === 'forbidden'"
      @click="submitKeyword"
    >
      查询
    </el-button>
    <el-button :disabled="readState === 'forbidden'" @click="clearKeyword">
      清除
    </el-button>
    <el-checkbox
      v-model="activeOnly"
      :disabled="readState === 'forbidden'"
      @change="onFilterChange"
    >
      仅在册
    </el-checkbox>
    <el-checkbox
      v-model="includeDescendants"
      :disabled="readState === 'forbidden'"
      @change="onFilterChange"
    >
      含下级组织
    </el-checkbox>
  </div>
  <pure-table
    row-key="id"
    align-whole="center"
    table-layout="auto"
    :loading="readState === 'loading'"
    :data="dataList"
    :columns="[
      {
        label: '队员',
        align: 'left',
        prop: 'member',
        minWidth: 160,
        formatter: formatMembershipMember
      },
      {
        label: '类型',
        prop: 'membershipType',
        minWidth: 90,
        slot: 'membershipType'
      },
      { label: '状态', prop: 'status', minWidth: 90, slot: 'status' },
      {
        label: '起始',
        align: 'left',
        prop: 'startedAt',
        minWidth: 110,
        formatter: ({ startedAt }) =>
          startedAt ? dayjs(startedAt).format('YYYY-MM-DD') : '—'
      },
      {
        label: '结束',
        align: 'left',
        prop: 'endedAt',
        minWidth: 110,
        formatter: ({ endedAt }) =>
          endedAt ? dayjs(endedAt).format('YYYY-MM-DD') : '—'
      },
      { label: '操作', fixed: 'right', width: 110, slot: 'operation' }
    ]"
    :header-cell-style="{
      background: 'var(--el-fill-color-light)',
      color: 'var(--el-text-color-primary)'
    }"
  >
    <template #empty>
      <div v-if="readState === 'failed'" class="drawer-read-error">
        <span role="alert">{{ readError }}</span>
        <el-button @click="retryRead">重试</el-button>
      </div>
      <span v-else-if="readState === 'forbidden'" role="alert">
        无权查看组织成员
      </span>
      <span v-else-if="readState === 'ready'">暂无组织成员</span>
    </template>
    <template #membershipType="{ row }">
      <el-tag :type="row.membershipType === 'PRIMARY' ? 'primary' : 'info'">
        {{ typeLabel(row.membershipType) }}
      </el-tag>
    </template>
    <template #status="{ row }">
      <SrvfStatusTag
        :value="row.status"
        :label-dict="MEMBERSHIP_STATUS_LABEL"
        :tag-dict="MEMBERSHIP_STATUS_TAG"
      />
    </template>
    <template #operation="{ row }">
      <el-button
        v-if="readableMemberIds.has(row.memberId)"
        link
        @click="goMember(row)"
      >
        队员档案
      </el-button>
    </template>
  </pure-table>
  <el-pagination
    v-if="readState === 'ready'"
    class="drawer-pagination"
    background
    layout="total, sizes, prev, pager, next, jumper"
    :page-sizes="[5, 10, 15, 20]"
    :total="pagination.total"
    :current-page="pagination.currentPage"
    :page-size="pagination.pageSize"
    @update:current-page="pagination.currentPage = $event"
    @update:page-size="pagination.pageSize = $event"
    @change="changePage"
  />
</template>

<style scoped lang="scss">
.drawer-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
  margin-bottom: 12px;
}

.drawer-read-error {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  justify-content: center;
}

.drawer-pagination {
  flex-wrap: wrap;
  margin: 16px 0;
}
</style>
