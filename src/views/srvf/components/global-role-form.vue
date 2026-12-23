<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from "vue";
import { ElMessageBox } from "element-plus";
import {
  isCurrentSessionEpoch,
  recentSessionEpoch,
  hasPerms
} from "@/utils/auth";
import { message } from "@/utils/message";
import {
  assignUserRbacRole,
  getRoleOptions,
  roleBizErrorMessage,
  type RoleOptionItem
} from "@/api/srvf-role";

const props = defineProps<{ userId: string; label: string }>();
const emit = defineEmits<{ granted: [] }>();
const derived = [
  "org-admin",
  "group-manager",
  "org-supervisor",
  "attendance-final-reviewer"
];
const roleOptions = ref<RoleOptionItem[]>([]);
const selected = ref("");
const saving = ref(false);
const failed = ref(false);
const epoch = recentSessionEpoch.value;
let disposed = false;
let generation = 0;
onBeforeUnmount(() => {
  disposed = true;
  generation++;
});
async function search(q = "") {
  const round = ++generation;
  try {
    const result = await getRoleOptions({ q: q || undefined, limit: 100 });
    if (round !== generation) return;
    if (result.code !== 0) throw Error();
    failed.value = false;
    roleOptions.value = result.data.items;
  } catch {
    if (round === generation) {
      failed.value = true;
      roleOptions.value = [];
    }
  }
}
onMounted(() => search());
async function grant() {
  const role = roleOptions.value.find(item => item.code === selected.value);
  if (!role || saving.value || !hasPerms("rbac.user-role.create")) return;
  const note = derived.includes(role.code)
    ? "此角色通常由职务或分管关系授予，手动授予将直接对全队生效。"
    : "";
  saving.value = true;
  try {
    const confirmed = await ElMessageBox.confirm(
      note +
        "确认将「" +
        role.label +
        "」授予「" +
        props.label +
        "」的登录账号？生效范围为全队。",
      "确认授予角色",
      {
        confirmButtonText: "确认授予",
        cancelButtonText: "取消",
        type: "warning"
      }
    ).then(
      () => true,
      () => false
    );
    if (
      !confirmed ||
      disposed ||
      !isCurrentSessionEpoch(epoch) ||
      !hasPerms("rbac.user-role.create")
    )
      return;
    const result = await assignUserRbacRole(props.userId, role.code);
    if (disposed || !isCurrentSessionEpoch(epoch)) return;
    if (result.code !== 0) throw Error();
    message("已授予业务角色", { type: "success" });
    emit("granted");
  } catch (error: unknown) {
    message(roleBizErrorMessage(error, "授予角色失败"), { type: "error" });
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <div class="my-3 flex flex-wrap items-center gap-2">
    <el-select
      v-model="selected"
      class="min-w-40! flex-1"
      :disabled="saving"
      filterable
      remote
      :remote-method="search"
      placeholder="选择全队生效的业务角色"
      aria-label="业务角色"
    >
      <el-option
        v-for="role in roleOptions"
        :key="role.id"
        :label="role.label"
        :value="role.code"
      />
    </el-select>
    <el-button v-if="failed" link type="primary" @click="search()"
      >角色读取失败，重试</el-button
    >
    <el-button
      type="primary"
      :loading="saving"
      :disabled="!roleOptions.some(role => role.code === selected)"
      @click="grant"
      >确认角色</el-button
    >
  </div>
</template>
