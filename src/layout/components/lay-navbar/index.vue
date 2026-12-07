<script setup lang="ts">
import { useNav } from "@/layout/hooks/useNav";
import LaySearch from "../lay-search/index.vue";
import SrvfGlobalSearch from "@/srvf-kit/components/SrvfGlobalSearch.vue";
import LayNotice from "../lay-notice/index.vue";
import LayNavMix from "../lay-sidebar/NavMix.vue";
import LaySidebarThemeMode from "../lay-sidebar/components/SidebarThemeMode.vue";
import LaySidebarFullScreen from "../lay-sidebar/components/SidebarFullScreen.vue";
import LaySidebarBreadCrumb from "../lay-sidebar/components/SidebarBreadCrumb.vue";
import LaySidebarTopCollapse from "../lay-sidebar/components/SidebarTopCollapse.vue";

import LogoutCircleRLine from "~icons/ri/logout-circle-r-line";
import Setting from "~icons/ri/settings-3-line";

import { useRouter } from "vue-router";
import UserLine from "~icons/ri/user-line";
const router = useRouter();

const {
  layout,
  device,
  logout,
  onPanel,
  pureApp,
  username,
  userAvatar,
  avatarsStyle,
  toggleSideBar
} = useNav();
</script>

<template>
  <div
    class="navbar bg-white shadow-xs shadow-[rgba(0,21,41,0.08)]"
    :class="{ 'navbar--mobile': device === 'mobile' }"
  >
    <LaySidebarTopCollapse
      v-if="device === 'mobile'"
      class="hamburger-container"
      :is-active="pureApp.sidebar.opened"
      @toggleClick="toggleSideBar"
    />

    <LaySidebarBreadCrumb
      v-if="layout !== 'mix' && device !== 'mobile'"
      class="breadcrumb-container"
    />

    <LayNavMix v-if="layout === 'mix'" />

    <div v-if="/vertical|double/.test(layout)" class="vertical-header-right">
      <!-- 菜单搜索 -->
      <LaySearch id="header-search" />
      <!-- 全局实体搜索 -->
      <SrvfGlobalSearch id="header-global-search" />
      <!-- 全屏 -->
      <LaySidebarFullScreen id="full-screen" />
      <!-- 主题模式 -->
      <LaySidebarThemeMode id="header-theme-mode" />
      <!-- 消息通知 -->
      <LayNotice id="header-notice" />
      <!-- 退出登录 -->
      <el-dropdown trigger="click">
        <span class="el-dropdown-link navbar-bg-hover select-none">
          <img :src="userAvatar" :style="avatarsStyle" alt="用户头像" />
          <p v-if="username" class="dark:text-white">{{ username }}</p>
        </span>
        <template #dropdown>
          <el-dropdown-menu class="logout">
            <el-dropdown-item @click="router.push('/srvf/account/index')">
              <IconifyIconOffline :icon="UserLine" style="margin: 5px" />
              个人中心
            </el-dropdown-item>
            <el-dropdown-item @click="logout">
              <IconifyIconOffline
                :icon="LogoutCircleRLine"
                style="margin: 5px"
              />
              退出系统
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
      <span
        class="set-icon navbar-bg-hover hover:[&>svg]:animate-scale-bounce"
        title="打开系统配置"
        @click="onPanel"
      >
        <IconifyIconOffline :icon="Setting" />
      </span>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.navbar {
  // Contain the floated breadcrumb without clipping the to-do menu.
  display: flow-root;
  width: 100%;
  height: 48px;

  .hamburger-container {
    float: left;
    height: 100%;
    line-height: 48px;
    cursor: pointer;
  }

  .vertical-header-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    min-width: 280px;
    height: 48px;
    color: #000000d9;

    .el-dropdown-link {
      display: flex;
      align-items: center;
      justify-content: space-around;
      height: 48px;
      padding: 10px;
      color: #000000d9;
      cursor: pointer;

      p {
        font-size: 14px;
      }

      img {
        width: 22px;
        height: 22px;
        border-radius: 50%;
      }
    }
  }

  .breadcrumb-container {
    float: left;
    margin-left: 16px;
  }

  &.navbar--mobile {
    // Keep the actions beside the hamburger, not under the tab strip.
    display: flex;

    // 手机宽度下顶栏放不下：用户名、全屏、主题模式都收掉。
    // 主题模式在「系统配置」面板里仍然可以切换。
    #full-screen,
    #header-theme-mode,
    .el-dropdown-link p {
      display: none;
    }

    .hamburger-container {
      flex: none;
    }

    .vertical-header-right {
      flex: 1;
      min-width: 0;

      > :not(.el-dropdown) {
        flex: none;
      }

      .el-dropdown,
      .el-dropdown-link,
      .el-dropdown-link p {
        min-width: 0;
      }

      .el-dropdown-link p {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .el-dropdown-link img {
        flex: none;
      }
    }
  }
}

.logout {
  width: 120px;

  :deep(.el-dropdown-menu__item) {
    display: inline-flex;
    flex-wrap: wrap;
    min-width: 100%;
  }
}
</style>
