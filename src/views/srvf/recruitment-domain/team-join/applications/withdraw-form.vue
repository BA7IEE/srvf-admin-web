<script setup lang="ts">
import { ref } from "vue";
import { getOrgOptions, type OrgOptionItem } from "@/api/srvf-organization";

export type WithdrawFormModel = {
  reason: string;
  replaceTargets: boolean;
  targetOrganizationIds: string[];
};

const props = defineProps<{
  formInline: WithdrawFormModel;
  canReadOrganizations: boolean;
  openOrganizationIds: string[];
  maxTargetOrgs: number;
}>();
const model = ref(props.formInline);
const formRef = ref();
const orgOptions = ref<OrgOptionItem[]>([]);
const loading = ref(false);
const loadFailed = ref(false);
let searchGeneration = 0;

async function searchOrganizations(query = "") {
  const generation = ++searchGeneration;
  loading.value = true;
  loadFailed.value = false;
  try {
    const { data } = await getOrgOptions({
      status: "ACTIVE",
      limit: 100,
      ...(query.trim() ? { q: query.trim() } : {})
    });
    if (generation !== searchGeneration) return;
    const open = new Set(props.openOrganizationIds);
    orgOptions.value = data.items.filter(
      org => open.size === 0 || open.has(org.id)
    );
  } catch {
    if (generation === searchGeneration) loadFailed.value = true;
  } finally {
    if (generation === searchGeneration) loading.value = false;
  }
}

const rules = {
  reason: [
    {
      required: true,
      whitespace: true,
      message: "请输入撤回原因",
      trigger: "blur"
    }
  ],
  targetOrganizationIds: [
    {
      required: true,
      type: "array",
      min: 1,
      message: "至少选择一个本轮开放的候选部门",
      trigger: "change"
    }
  ]
};

function getRef() {
  return formRef.value;
}
defineExpose({ getRef });
</script>

<template>
  <p class="mb-4 text-sm">
    撤回会保留原评定记录，补齐条件后需要重新评定。候选部门默认保留。
  </p>
  <el-form ref="formRef" :model="model" :rules="rules" label-position="top">
    <el-form-item label="撤回原因" prop="reason">
      <el-input
        v-model="model.reason"
        type="textarea"
        :maxlength="500"
        show-word-limit
      />
    </el-form-item>
    <el-checkbox v-if="canReadOrganizations" v-model="model.replaceTargets"
      >同时改选候选部门</el-checkbox
    >
    <p v-else class="text-sm">如需改选，请由能查看部门目录的评定人办理。</p>
    <el-form-item
      v-if="model.replaceTargets"
      label="新候选部门"
      prop="targetOrganizationIds"
    >
      <el-select
        v-model="model.targetOrganizationIds"
        class="w-full!"
        multiple
        filterable
        remote
        placeholder="搜索本轮开放的部门"
        :remote-method="searchOrganizations"
        :loading="loading"
        :multiple-limit="maxTargetOrgs"
        :no-data-text="
          loadFailed ? '部门读取失败，请重新搜索' : '没有匹配的开放部门'
        "
        @visible-change="
          open => {
            if (open) void searchOrganizations();
          }
        "
      >
        <el-option
          v-for="org in orgOptions"
          :key="org.id"
          :label="org.label"
          :value="org.id"
        />
      </el-select>
    </el-form-item>
  </el-form>
</template>
