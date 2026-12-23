<script setup lang="ts">
import { useOptions } from "./utils/options";
import { computed, watch } from "vue";
import { getActivityOptions } from "@/api/srvf-activity";
import { ACCESS_LEVEL_LABEL } from "@/api/srvf-attachment";
import type { AttachmentTypeConfig } from "@/api/srvf-attachment-config";
import { getMemberOptions } from "@/api/srvf-position-assignment";
import { getUserOptions } from "@/api/srvf-user";
import { SrvfFilterBar } from "@/srvf-kit";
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
  return [...options].filter(([code]) => props.canViewOwner(code));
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

const owner = useOptions(() => ownerSearch.value, "未找到匹配记录");
const uploader = useOptions(
  () => (canSearchUsers.value ? getUserOptions : undefined),
  "未找到匹配账号"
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
  <SrvfFilterBar
    :secondary-active="!!(model.uploadedBy || model.accessLevel)"
    :advanced-label="model.mime ? '更多筛选（已选）' : undefined"
    @apply="emit('search')"
    @reset="reset"
  >
    <el-form-item label="归属类型">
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
    </el-form-item>
    <el-form-item
      v-if="ownerSearch"
      :label="ownerType === 'activity' ? '活动' : '队员'"
    >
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
        :no-data-text="owner.emptyText.value"
        :no-match-text="owner.emptyText.value"
      >
        <el-option
          v-if="
            model.ownerId &&
            !owner.options.value.some(o => o.id === model.ownerId)
          "
          :value="model.ownerId"
          label="已选记录"
        />
        <el-option
          v-for="option in owner.options.value"
          :key="option.id"
          :value="option.id"
          :label="option.label"
        />
      </el-select>
    </el-form-item>
    <template #secondary>
      <el-form-item v-if="canSearchUsers" label="上传人">
        <el-select
          v-model="model.uploadedBy"
          placeholder="输入账号名或昵称"
          remote
          filterable
          clearable
          value-on-clear=""
          :remote-method="uploader.search"
          :loading="uploader.loading.value"
          :no-data-text="uploader.emptyText.value"
          :no-match-text="uploader.emptyText.value"
        >
          <el-option
            v-if="
              model.uploadedBy &&
              !uploader.options.value.some(o => o.id === model.uploadedBy)
            "
            :value="model.uploadedBy"
            label="已选账号"
          />
          <el-option
            v-for="option in uploader.options.value"
            :key="option.id"
            :value="option.id"
            :label="option.label"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="访问范围">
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
      </el-form-item>
    </template>
    <template #advanced>
      <small class="text-(--el-text-color-secondary)"
        >技术详情（仅排查用）</small
      >
      <el-form-item label="归属类型编号">
        <el-input v-model="model.ownerType" clearable />
      </el-form-item>
      <el-form-item label="归属对象编号">
        <el-input v-model="model.ownerId" clearable />
      </el-form-item>
      <el-form-item label="上传账号编号">
        <el-input v-model="model.uploadedBy" clearable />
      </el-form-item>
      <el-form-item label="文件格式">
        <el-input
          v-model="model.mime"
          placeholder="请输入完整的文件格式名称"
          clearable
        />
      </el-form-item>
    </template>
  </SrvfFilterBar>
</template>
