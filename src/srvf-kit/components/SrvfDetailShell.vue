<script setup lang="ts">
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import ArrowLeftLine from "~icons/ri/arrow-left-line";

defineOptions({
  name: "SrvfDetailShell"
});

withDefaults(
  defineProps<{
    /** 头部卡片 loading 态（对应实体详情请求中） */
    loading: boolean;
    /** 实体是否已加载到；false 时渲染 notFoundText 空态，不渲染 title/actions/overview 插槽 */
    found: boolean;
    /** 未找到 / 无权查看时的空态文案，如「未找到该活动或无权查看」 */
    notFoundText: string;
    /** 返回按钮文案，如「返回活动列表」 */
    backText: string;
    /** 头部标题行/操作按钮行是否允许换行（操作按钮较多的页面传 true） */
    wrap?: boolean;
    /** 宽屏下将返回、标题和操作收进同一行。 */
    compact?: boolean;
  }>(),
  { wrap: false }
);

const emit = defineEmits<{
  (e: "back"): void;
}>();
</script>

<template>
  <div>
    <el-card
      v-loading="loading"
      shadow="never"
      :class="compact ? 'detail-compact' : 'mb-2'"
    >
      <div class="detail-toolbar">
        <el-button
          link
          class="detail-back"
          :icon="useRenderIcon(ArrowLeftLine)"
          @click="emit('back')"
        >
          {{ backText }}
        </el-button>
        <div v-if="found" class="cockpit-header" :class="{ 'is-wrap': wrap }">
          <div class="cockpit-header__title">
            <slot name="title" />
          </div>
          <div v-if="$slots.actions" class="cockpit-header__actions">
            <slot name="actions" />
          </div>
        </div>
      </div>
      <slot v-if="found" name="overview" />
      <el-empty v-else-if="!loading" :description="notFoundText" />
    </el-card>
    <slot />
  </div>
</template>

<style scoped lang="scss">
.detail-toolbar .detail-back {
  margin-bottom: 8px;
}

.detail-compact {
  --el-card-padding: 16px;

  margin-bottom: 12px;

  @media (width > 760px) {
    .detail-toolbar {
      display: flex;
      align-items: center;
    }

    .detail-back {
      padding-right: 16px;
      margin: 0 16px 0 0;
      border-right: 1px solid var(--el-border-color);
      border-radius: 0;
    }
  }

  .cockpit-header {
    flex: 1;
    min-width: 0;
  }

  .cockpit-header__title {
    min-width: 0;
  }

  .cockpit-header__actions {
    align-items: center;
    margin-left: auto;

    :deep(.el-button + .el-button) {
      margin-left: 0;
    }
  }
}

.cockpit-header {
  display: flex;
  align-items: center;
  justify-content: space-between;

  &.is-wrap {
    flex-wrap: wrap;
    gap: 12px;
  }

  &__title {
    display: flex;
    gap: 12px;
    align-items: center;
  }

  &__actions {
    display: flex;
    gap: 8px;
  }

  &.is-wrap &__actions {
    flex-wrap: wrap;
  }
}
</style>
