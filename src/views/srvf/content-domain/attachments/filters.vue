<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { getActivityOptions } from "@/api/srvf-activity";
import { ACCESS_LEVEL_LABEL } from "@/api/srvf-attachment";
import type { AttachmentTypeConfig } from "@/api/srvf-attachment-config";
import { getMemberOptions } from "@/api/srvf-position-assignment";
import { getUserOptions } from "@/api/srvf-user";
import { hasPerms } from "@/utils/auth";
import { COMMON_OWNER_TYPES, type AttachmentFilters } from "./utils/hook";

const props = defineProps<{
  typeConfigs: AttachmentTypeConfig[];
  canViewOwner: (type: string) => boolean;
}>();
const model = defineModel<AttachmentFilters>({ required: true });
const emit = defineEmits<{ search: []; reset: [] }>();

const typeOptions = computed(() => {
  const options = new Map(COMMON_OWNER_TYPES);
  for (const entry of props.typeConfigs)
    options.set(entry.code, entry.displayName);
  return options;
});
const canSearchUsers = computed(() => hasPerms("user.read.account"));
const ownerType = computed(() => model.value.ownerType);
const ownerSearch = computed(() => {
  if (!props.canViewOwner(ownerType.value)) return undefined;
  if (ownerType.value === "activity") return getActivityOptions;
  if (ownerType.value === "member" && hasPerms("member.read.record"))
    return getMemberOptions;
  return undefined;
});

type Option = { id: string; label: string };
type OptionSearch = (request: { q: string; limit: number }) => Promise<{
  code: number;
  data: { items: Option[] };
}>;

function useOptions(source: () => OptionSearch | undefined) {
  const options = ref<Option[]>([]);
  const loading = ref(false);
  const error = ref(false);
  let version = 0;

  function reset() {
    version++;
    options.value = [];
    loading.value = false;
    error.value = false;
  }

  async function search(text: string) {
    reset();
    const fetch = source();
    const q = text.trim();
    if (!fetch || !q) return;
    const requested = version;
    loading.value = true;
    try {
      const { code, data } = await fetch({ q, limit: 20 });
      if (requested !== version) return;
      if (code === 0) options.value = data.items;
      else error.value = true;
    } catch {
      if (requested === version) error.value = true;
    } finally {
      if (requested === version) loading.value = false;
    }
  }

  return { options, loading, error, reset, search };
}

const owner = useOptions(() => ownerSearch.value);
const uploader = useOptions(() =>
  canSearchUsers.value ? getUserOptions : undefined
);
const accessOptions = Object.entries(ACCESS_LEVEL_LABEL);

watch(
  ownerType,
  () => {
    model.value.ownerId = "";
    owner.reset();
  },
  { flush: "sync" }
);

function reset() {
  owner.reset();
  uploader.reset();
  emit("reset");
}
</script>

<template>
  <form
    aria-label="附件筛选"
    class="attachment-filters"
    @submit.prevent="emit('search')"
  >
    <div class="filter-row">
      <label>
        <span>归属类型</span>
        <el-select
          v-model="model.ownerType"
          placeholder="全部归属类型"
          clearable
          value-on-clear=""
        >
          <el-option
            v-for="[code, label] in typeOptions"
            :key="code"
            :value="code"
            :label="label"
          />
        </el-select>
      </label>
      <label v-if="ownerSearch">
        <span>{{ ownerType === "activity" ? "活动" : "队员" }}</span>
        <el-select
          v-model="model.ownerId"
          remote
          filterable
          clearable
          value-on-clear=""
          :placeholder="
            ownerType === 'activity' ? '输入活动名称' : '输入队员姓名或编号'
          "
          :remote-method="owner.search"
          :loading="owner.loading.value"
          :no-match-text="
            owner.error.value ? '搜索失败，请重新输入' : '未找到匹配记录'
          "
        >
          <el-option
            v-for="option in owner.options.value"
            :key="option.id"
            :value="option.id"
            :label="option.label"
          />
        </el-select>
      </label>
      <label v-if="canSearchUsers">
        <span>上传人</span>
        <el-select
          v-model="model.uploadedBy"
          placeholder="输入账号名或昵称"
          remote
          filterable
          clearable
          value-on-clear=""
          :remote-method="uploader.search"
          :loading="uploader.loading.value"
          :no-match-text="
            uploader.error.value ? '搜索失败，请重新输入' : '未找到匹配账号'
          "
        >
          <el-option
            v-for="option in uploader.options.value"
            :key="option.id"
            :value="option.id"
            :label="option.label"
          />
        </el-select>
      </label>
      <label>
        <span>访问范围</span>
        <el-select
          v-model="model.accessLevel"
          placeholder="全部访问范围"
          clearable
          value-on-clear=""
        >
          <el-option
            v-for="[value, label] in accessOptions"
            :key="value"
            :value="value"
            :label="label"
          />
        </el-select>
      </label>
    </div>
    <details>
      <summary>按编号或文件格式精确查找</summary>
      <div class="filter-row">
        <label>
          <span>归属类型代码</span>
          <el-input v-model="model.ownerType" clearable />
        </label>
        <label>
          <span>归属对象编号</span>
          <el-input v-model="model.ownerId" clearable />
        </label>
        <label>
          <span>上传账号编号</span>
          <el-input v-model="model.uploadedBy" clearable />
        </label>
        <label>
          <span>文件格式</span>
          <el-input
            v-model="model.mime"
            placeholder="例如 application/pdf"
            clearable
          />
        </label>
      </div>
    </details>
    <div class="filter-actions">
      <el-button type="primary" native-type="submit">查询</el-button>
      <el-button @click="reset">重置</el-button>
    </div>
  </form>
</template>

<style scoped lang="scss">
.attachment-filters {
  display: grid;
  gap: 12px;
  padding: 12px 16px;
  margin-bottom: 12px;
  background: var(--el-bg-color);
  border-radius: var(--el-border-radius-base);

  summary {
    width: fit-content;
    margin-bottom: 8px;
    color: var(--el-text-color-regular);
    cursor: pointer;
  }
}

.filter-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
  gap: 8px 12px;

  label {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
}

.filter-actions {
  display: flex;
  align-items: center;
}
</style>
