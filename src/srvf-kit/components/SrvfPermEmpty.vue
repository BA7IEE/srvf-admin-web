<script setup lang="ts">
defineOptions({
  name: "SrvfPermEmpty"
});

/**
 * 权限空态（区别于「暂无数据」空态）：人话主文案 + 联系管理员指引，
 * 保留原组件参数，页面不展示内部权限标识。
 */
withDefaults(
  defineProps<{
    /** 被拦下的动作描述，如「查看队员」→ 渲染为「您没有查看队员的权限」 */
    action: string;
    /** 调用方传入的权限标识 */
    code?: string;
  }>(),
  { code: "" }
);
</script>

<template>
  <el-empty :image-size="80">
    <template #description>
      <p class="perm-empty-main">当前账号暂无此操作权限，请联系管理员开通</p>
      <p class="perm-empty-sub">需要的操作：{{ action }}</p>
    </template>
  </el-empty>
</template>

<style scoped lang="scss">
.perm-empty-main {
  font-size: 14px;
  color: var(--el-text-color-regular);
}

.perm-empty-sub {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
