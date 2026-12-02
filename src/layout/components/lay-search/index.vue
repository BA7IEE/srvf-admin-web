<script setup lang="ts">
import { useBoolean } from "../../hooks/useBoolean";
import SearchModal from "./components/SearchModal.vue";
import MenuSearchIcon from "~icons/ri/menu-search-line";

const { bool: show, toggle } = useBoolean();
function handleSearch() {
  toggle();
}
</script>

<template>
  <div>
    <button
      type="button"
      class="search-container navbar-bg-hover flex-c h-12 w-10 gap-1.5 xl:w-auto xl:px-2"
      title="找功能（搜索菜单）"
      aria-label="找功能"
      aria-haspopup="dialog"
      :aria-expanded="show"
      @click="handleSearch"
    >
      <IconifyIconOffline :icon="MenuSearchIcon" aria-hidden="true" />
      <span class="hidden whitespace-nowrap text-xs xl:inline">找功能</span>
    </button>
    <SearchModal v-model:value="show" />
  </div>
</template>
