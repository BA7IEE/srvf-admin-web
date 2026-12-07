<script setup lang="ts">
import { useBoolean } from "../../hooks/useBoolean";
import SearchModal from "./components/SearchModal.vue";
import MenuSearchIcon from "~icons/ri/menu-search-line";

const { bool: show, toggle } = useBoolean();
function handleSearch() {
  toggle();
}

function handleTriggerEnter(event: KeyboardEvent) {
  // A held Enter can repeat on the trigger after focus returns from the dialog.
  if (event.repeat) event.preventDefault();
}
</script>

<template>
  <div>
    <!-- 背景与边框由 reset.scss 的 @layer base 统一清掉；xl:px-2! 用来压过其中未进 @layer 的 button{padding:0} -->
    <button
      type="button"
      class="search-container navbar-bg-hover flex-c h-12 w-10 gap-1.5 xl:w-auto xl:px-2!"
      title="找功能（搜索菜单）"
      aria-label="找功能"
      aria-haspopup="dialog"
      :aria-expanded="show"
      @click="handleSearch"
      @keydown.enter="handleTriggerEnter"
    >
      <IconifyIconOffline :icon="MenuSearchIcon" aria-hidden="true" />
      <span class="hidden whitespace-nowrap text-xs xl:inline">找功能</span>
    </button>
    <SearchModal v-model:value="show" />
  </div>
</template>
