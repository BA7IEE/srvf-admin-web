<script setup lang="ts">
import { computed, ref, watchEffect, type Component } from "vue";
import ArrowRight from "~icons/ep/arrow-right";
import UserSettingsIcon from "~icons/ri/user-settings-line";
import ShieldKeyholeIcon from "~icons/ri/shield-keyhole-line";
import LinksIcon from "~icons/ri/links-line";
import BriefcaseIcon from "~icons/ri/briefcase-4-line";
import ListSettingsIcon from "~icons/ri/list-settings-line";
import MedalIcon from "~icons/ri/medal-line";
import AwardIcon from "~icons/ri/award-line";
import BookIcon from "~icons/ri/book-2-line";
import KeyIcon from "~icons/ri/key-2-line";
import WechatIcon from "~icons/ri/wechat-line";
import AttachmentIcon from "~icons/ri/attachment-2";
import FolderIcon from "~icons/ri/folder-2-line";
import SettingsIcon from "~icons/ri/settings-3-line";
import FileShieldIcon from "~icons/ri/file-shield-2-line";
import MessageIcon from "~icons/ri/message-2-line";
import { hasPerms } from "@/utils/auth";
import { useUserStoreHook } from "@/store/modules/user";

defineOptions({
  name: "SrvfSettingsCenter"
});

const user = useUserStoreHook();

type SettingEntry = {
  title: string;
  desc: string;
  path: string;
  icon: Component;
  auths?: string[];
  roles?: string[];
};

type SettingSection = {
  title: string;
  advanced?: boolean;
  entries: SettingEntry[];
};

const SECTIONS: SettingSection[] = [
  {
    title: "账号与权限",
    entries: [
      {
        title: "系统账号",
        desc: "创建登录账号、重置密码、调整系统角色",
        path: "/srvf/system/users",
        icon: UserSettingsIcon,
        roles: ["SUPER_ADMIN", "ADMIN"]
      },
      {
        title: "角色权限",
        desc: "设置一个角色可以办理哪些事项",
        path: "/srvf/system/rbac",
        icon: ShieldKeyholeIcon,
        roles: ["SUPER_ADMIN"]
      },
      {
        title: "角色绑定",
        desc: "为账号、队员和任职设置权限范围",
        path: "/srvf/org-hr/role-bindings",
        icon: LinksIcon,
        auths: ["role-binding.read.record"]
      }
    ]
  },
  {
    title: "队务规则",
    entries: [
      {
        title: "职务定义",
        desc: "维护中队长、组长等可任命职务",
        path: "/srvf/base-data/positions",
        icon: BriefcaseIcon,
        auths: ["position.read.definition"]
      },
      {
        title: "职务规则",
        desc: "每类组织可设哪些职务、人数上下限",
        path: "/srvf/base-data/position-rules",
        icon: ListSettingsIcon,
        auths: ["position-rule.read.record"]
      },
      {
        title: "贡献值规则",
        desc: "按活动和服务时长设置计分规则",
        path: "/srvf/base-data/contribution-rules",
        icon: MedalIcon
      },
      {
        title: "证书标准库",
        desc: "维护队伍认可的证书和认定条件",
        path: "/srvf/base-data/certificate-standards",
        icon: AwardIcon,
        auths: ["certificate-standard.read.record"]
      }
    ]
  },
  {
    title: "基础配置",
    advanced: true,
    entries: [
      {
        title: "字典管理",
        desc: "维护活动类型、证件类型等选项",
        path: "/srvf/base-data/dictionaries",
        icon: BookIcon
      },
      {
        title: "权限点管理",
        desc: "查阅和维护系统权限目录",
        path: "/srvf/system/permissions",
        icon: KeyIcon,
        roles: ["SUPER_ADMIN"]
      }
    ]
  },
  {
    title: "消息与附件",
    advanced: true,
    entries: [
      {
        title: "微信模板配置",
        desc: "各类通知对应的微信推送模板与启用开关",
        path: "/srvf/notification-domain/wechat-templates",
        icon: WechatIcon
      },
      {
        title: "附件配置",
        desc: "上传文件的类型、格式与大小限制",
        path: "/srvf/system/attachment-config",
        icon: AttachmentIcon
      },
      {
        title: "附件库",
        desc: "按业务归属查找已上传文件",
        path: "/srvf/content-domain/attachments",
        icon: FolderIcon
      }
    ]
  },
  {
    title: "系统与日志",
    advanced: true,
    entries: [
      {
        title: "系统设置",
        desc: "管理全队的存储、短信、微信和实名服务",
        path: "/srvf/system/settings",
        icon: SettingsIcon
      },
      {
        title: "审计日志",
        desc: "按时间、事件或资源查找操作记录",
        path: "/srvf/system/audit-logs",
        icon: FileShieldIcon,
        auths: ["audit-log.read.entry"],
        roles: ["SUPER_ADMIN"]
      },
      {
        title: "短信日志",
        desc: "短信发送记录与失败原因排查",
        path: "/srvf/system/sms-logs",
        icon: MessageIcon
      }
    ]
  }
];

function entryVisible(entry: SettingEntry): boolean {
  if (entry.auths && !hasPerms(entry.auths)) return false;
  if (entry.roles && !entry.roles.some(role => user.roles?.includes(role)))
    return false;
  return true;
}

const visibleSections = computed(() =>
  SECTIONS.map(section => ({
    ...section,
    entries: section.entries.filter(entryVisible)
  })).filter(section => section.entries.length)
);
const dailySections = computed(() =>
  visibleSections.value.filter(section => !section.advanced)
);
const advancedSections = computed(() =>
  visibleSections.value.filter(section => section.advanced)
);
const advancedCount = computed(() =>
  advancedSections.value.reduce((sum, s) => sum + s.entries.length, 0)
);

const activeAdvanced = ref<string[]>([]);
watchEffect(() => {
  if (!dailySections.value.length && advancedSections.value.length) {
    activeAdvanced.value = ["advanced"];
  }
});
</script>

<template>
  <div class="main settings-center">
    <header class="settings-head">
      <h1>队务设置</h1>
      <p>日常队务规则在上方；系统级配置与日志收在「高级设置与日志」中。</p>
    </header>

    <section
      v-for="section in dailySections"
      :key="section.title"
      class="settings-section"
    >
      <h2>{{ section.title }}</h2>
      <ul class="settings-links">
        <li v-for="entry in section.entries" :key="entry.path">
          <RouterLink :to="entry.path" class="settings-link setting-card">
            <span class="settings-link-icon" aria-hidden="true">
              <component :is="entry.icon" />
            </span>
            <div class="settings-link-copy">
              <span class="settings-link-title">{{ entry.title }}</span>
              <small>{{ entry.desc }}</small>
            </div>
            <ArrowRight class="settings-link-arrow" aria-hidden="true" />
          </RouterLink>
        </li>
      </ul>
    </section>

    <el-collapse
      v-if="advancedSections.length"
      v-model="activeAdvanced"
      class="settings-advanced"
    >
      <el-collapse-item name="advanced">
        <template #title>
          <div class="settings-advanced-header">
            <span class="settings-advanced-title">高级设置与日志</span>
            <el-tag size="small" type="info" effect="plain" round>
              {{ advancedCount }} 项
            </el-tag>
            <span class="settings-advanced-desc">
              字典、权限点、消息附件、系统服务与日志
            </span>
          </div>
        </template>
        <section
          v-for="section in advancedSections"
          :key="section.title"
          class="settings-section"
        >
          <h2>{{ section.title }}</h2>
          <ul class="settings-links">
            <li v-for="entry in section.entries" :key="entry.path">
              <RouterLink :to="entry.path" class="settings-link setting-card">
                <span class="settings-link-icon" aria-hidden="true">
                  <component :is="entry.icon" />
                </span>
                <div class="settings-link-copy">
                  <span class="settings-link-title">{{ entry.title }}</span>
                  <small>{{ entry.desc }}</small>
                </div>
                <ArrowRight class="settings-link-arrow" aria-hidden="true" />
              </RouterLink>
            </li>
          </ul>
        </section>
      </el-collapse-item>
    </el-collapse>
  </div>
</template>

<style scoped lang="scss">
.main.settings-center {
  margin: 24px 24px 0 !important;
}

.settings-head {
  margin-bottom: 20px;

  h1 {
    margin: 0;
    font-size: var(--el-font-size-extra-large);
    font-weight: 600;
    line-height: 1.4;
  }

  p {
    margin: 4px 0 0;
    font-size: var(--el-font-size-small);
    color: var(--el-text-color-secondary);
  }
}

.settings-section {
  & + & {
    margin-top: 20px;
  }

  h2 {
    margin: 0 0 10px;
    font-size: var(--el-font-size-base);
    font-weight: 600;
    color: var(--el-text-color-primary);
  }
}

.settings-links {
  display: grid;

  /* auto-fill：空出来的格子保留，同组 2 条和 4 条时卡片等宽；auto-fit 会把最后一行拉满 */
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr));
  gap: 12px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.settings-link {
  display: flex;
  gap: 12px;
  align-items: center;
  height: 100%;
  min-height: 80px;
  padding: 14px 16px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base);
  transition:
    border-color var(--el-transition-duration),
    box-shadow var(--el-transition-duration);

  &:hover {
    border-color: var(--srvf-navy-mid);
    box-shadow: var(--el-box-shadow-lighter);

    .settings-link-arrow {
      color: var(--srvf-navy-mid);
      transform: translateX(2px);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--srvf-navy-mid);
    outline-offset: 2px;
  }
}

.settings-link-icon {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  font-size: 18px;
  color: var(--srvf-navy);
  background: var(--srvf-navy-tint);
  border-radius: var(--el-border-radius-base);
}

.settings-link-copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;

  small {
    display: -webkit-box;
    overflow: hidden;
    -webkit-line-clamp: 2;
    font-size: var(--el-font-size-extra-small);
    line-height: 1.5;
    color: var(--el-text-color-secondary);
    -webkit-box-orient: vertical;
  }
}

.settings-link-title {
  font-size: var(--el-font-size-base);
  font-weight: 500;
  color: var(--srvf-navy);
}

.settings-link-arrow {
  flex-shrink: 0;
  font-size: var(--el-font-size-small);
  color: var(--el-text-color-placeholder);
  transition:
    color var(--el-transition-duration),
    transform var(--el-transition-duration);
}

.dark .settings-link-title {
  color: var(--srvf-navy-tint);
}

.dark .settings-link-icon {
  color: var(--srvf-navy-tint);
  background: rgb(44 91 166 / 25%);
}

/*
 * 高级区：复用 Element Plus 原生 ElCollapse，清掉其内部默认白底（避免旧版「浅灰框套白条再套白卡片」的三重嵌套），
 * 让浅沉底直接承托里面的白色卡片，收起时是规整单条面板，展开后与上方卡片风格一致且层次清晰。
 */
.settings-advanced {
  --el-collapse-border-color: transparent;
  --el-collapse-header-bg-color: transparent;
  --el-collapse-content-bg-color: transparent;
  --el-collapse-header-height: 52px;

  padding: 0 16px;
  margin-top: 24px;
  background: var(--srvf-bg-sunken);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;

  :deep(.el-collapse-item__header) {
    height: auto;
    min-height: 52px;
    padding: 10px 0;
    line-height: 1.5;
  }

  :deep(.el-collapse-item.is-active > .el-collapse-item__header) {
    border-bottom: 1px solid var(--el-border-color-light);
  }

  :deep(.el-collapse-item__content) {
    padding: 16px 0;
    line-height: normal;
  }
}

.dark .settings-advanced {
  background: var(--el-fill-color-light);
}

.settings-advanced-header {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 10px;
  align-items: center;
  padding-right: 8px;
}

.settings-advanced-title {
  font-size: var(--el-font-size-medium);
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.settings-advanced-desc {
  font-size: var(--el-font-size-small);
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
</style>
