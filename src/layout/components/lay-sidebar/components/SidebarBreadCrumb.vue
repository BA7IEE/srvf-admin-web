<script setup lang="ts">
import { findActiveTagIndex } from "../../lay-tag/tag-location";
import { useRoute, useRouter } from "vue-router";
import { ref, watch, onMounted } from "vue";
import { getParentPaths, findRouteByPath } from "@/router/utils";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import SrvfSettingsLocation from "@/views/srvf/settings-center/location.vue";

const route = useRoute();
const levelList = ref([]);
const router = useRouter();
const routes: any = router.options.routes;
const tagStore = useMultiTagsStoreHook();

const getBreadcrumb = (): void => {
  const multiTags = tagStore.multiTags;
  // 标签和面包屑按同一组活动、筛选条件定位。
  const currentRoute =
    multiTags[findActiveTagIndex(multiTags, route)] ??
    route.matched.at(-1) ??
    route;

  // 当前路由的父级路径组成的数组
  const parentRoutes = getParentPaths(
    router.currentRoute.value.name as string,
    routes,
    "name"
  );
  // 存放组成面包屑的数组
  const matched = [];

  // 获取每个父级路径对应的路由信息
  parentRoutes.forEach(path => {
    if (path !== "/") matched.push(findRouteByPath(path, routes));
  });

  matched.push(currentRoute);

  matched.forEach((item, index) => {
    if (currentRoute?.query || currentRoute?.params) return;
    if (item?.children) {
      item.children.forEach(v => {
        if (v?.meta?.title === item?.meta?.title) {
          matched.splice(index, 1);
        }
      });
    }
  });

  levelList.value = matched.filter(
    item => item?.meta && item?.meta.title !== false
  );
};

const handleLink = item => {
  const { redirect, name, path } = item;
  if (redirect) {
    router.push(redirect as any);
  } else {
    if (name) {
      router.push({ name, params: item.params, query: item.query });
    } else {
      router.push({ path });
    }
  }
};

onMounted(() => {
  getBreadcrumb();
});

watch(
  [() => route.fullPath, () => tagStore.multiTags],
  () => {
    getBreadcrumb();
  },
  {
    deep: true
  }
);
</script>

<template>
  <SrvfSettingsLocation
    v-if="route.meta.activePath === '/srvf/settings-center'"
    class="leading-12.5!"
  />
  <el-breadcrumb v-else class="leading-12.5! select-none" separator="/">
    <transition-group name="breadcrumb">
      <el-breadcrumb-item
        v-for="(item, index) in levelList"
        :key="item.path"
        class="inline! items-stretch!"
      >
        <span v-if="index === levelList.length - 1">{{ item.meta.title }}</span>
        <a v-else @click.prevent="handleLink(item)">
          {{ item.meta.title }}
        </a>
      </el-breadcrumb-item>
    </transition-group>
  </el-breadcrumb>
</template>
