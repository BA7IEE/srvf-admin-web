<script setup lang="ts">
import {
  type Component,
  computed,
  onMounted,
  onActivated,
  onDeactivated,
  onBeforeUnmount
} from "vue";
import { ElCollapse, ElCollapseItem } from "element-plus";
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
import ArrowRight from "~icons/ep/arrow-right";
import { useLibraryAccess } from "../content-domain/attachments/utils/access";

import { useUserStoreHook } from "@/store/modules/user";

defineOptions({
  name: "SrvfSettingsCenter"
});

const user = useUserStoreHook();

const library = useLibraryAccess();
let active = false;
function enter() {
  if (active) return;
  active = true;
  library.refresh();
}
function leave() {
  active = false;
  library.clear();
}
onMounted(enter);
onActivated(enter);
onDeactivated(leave);
onBeforeUnmount(leave);

type SettingEntry = {
  visible?: () => boolean;
  icon: Component;
  title: string;
  desc: string;
  path: string;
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
        icon: UserSettingsIcon,
        desc: "管理账号身份、权限与职务",
        path: "/srvf/system/users",
        auths: ["user.read.account"],
        roles: ["SUPER_ADMIN", "ADMIN"]
      },
      {
        title: "角色权限",
        icon: ShieldKeyholeIcon,
        desc: "设置一个角色可以办理哪些事项",
        path: "/srvf/system/rbac",
        auths: ["rbac.role.read"]
      },
      {
        title: "角色绑定",
        icon: LinksIcon,
        desc: "限定组织或活动的授权范围，核对历史记录",
        path: "/srvf/org-hr/role-bindings",
        auths: ["role-binding.read.record"]
      }
    ]
  },
  {
    title: "队务规则",
    entries: [
      {
        title: "职务定义",
        icon: BriefcaseIcon,
        desc: "维护中队长、组长等可任命职务",
        path: "/srvf/base-data/positions",
        auths: ["position.read.definition"]
      },
      {
        title: "职务规则",
        icon: ListSettingsIcon,
        desc: "每类组织可设哪些职务、人数上下限",
        path: "/srvf/base-data/position-rules",
        auths: ["position-rule.read.record"]
      },
      {
        title: "贡献值规则",
        icon: MedalIcon,
        desc: "按活动和服务时长设置计分规则",
        path: "/srvf/base-data/contribution-rules",
        auths: ["contribution.read.rule"]
      },
      {
        title: "证书标准库",
        icon: AwardIcon,
        desc: "维护队伍认可的证书和认定条件",
        path: "/srvf/base-data/certificate-standards",
        auths: ["certificate-standard.read.record"]
      }
    ]
  },
  {
    title: "基础配置",
    advanced: true,
    entries: [
      {
        title: "选项管理",
        icon: BookIcon,
        desc: "维护活动类型、证件类型等选项",
        path: "/srvf/base-data/dictionaries",
        auths: ["dict.read.type"]
      },
      {
        title: "权限管理",
        icon: KeyIcon,
        desc: "了解各项权限可以做什么",
        path: "/srvf/system/permissions",
        auths: ["rbac.permission.read"]
      }
    ]
  },
  {
    title: "消息与附件",
    advanced: true,
    entries: [
      {
        title: "微信模板配置",
        icon: WechatIcon,
        desc: "各类通知对应的微信推送模板与启用开关",
        path: "/srvf/notification-domain/wechat-templates",
        auths: ["notification.read.record"]
      },
      {
        title: "附件配置",
        icon: AttachmentIcon,
        visible: () =>
          [
            "attachment-config.read.type",
            "attachment-config.read.mime",
            "attachment-config.read.size-limit"
          ].some(library.has),
        desc: "上传文件的类型、格式与大小限制",
        path: "/srvf/system/attachment-config"
      },
      {
        title: "附件库",
        icon: FolderIcon,
        visible: () => library.allowed.value,
        desc: "按业务归属查找已上传文件",
        path: "/srvf/content-domain/attachments"
      }
    ]
  },
  {
    title: "系统与日志",
    advanced: true,
    entries: [
      {
        title: "系统设置",
        icon: SettingsIcon,
        desc: "管理全队的存储、短信、微信和实名服务",
        path: "/srvf/system/settings",
        visible: () =>
          [
            "storage-setting.read.singleton",
            "sms-setting.read.singleton",
            "wechat-setting.read.singleton",
            "realname-setting.read.singleton"
          ].some(library.has)
      },
      {
        title: "审计日志",
        icon: FileShieldIcon,
        desc: "按时间、事件或资源查找操作记录",
        path: "/srvf/system/audit-logs",
        auths: ["audit-log.read.entry"]
      },
      {
        title: "短信日志",
        icon: MessageIcon,
        desc: "短信发送记录与失败原因排查",
        path: "/srvf/system/sms-logs",
        auths: ["sms-send-log.read.list"]
      }
    ]
  }
];

function entryVisible(entry: SettingEntry): boolean {
  if (entry.visible && !entry.visible()) return false;
  if (entry.auths && !entry.auths.every(library.has)) return false;
  if (entry.roles && !entry.roles.some(role => user.roles?.includes(role)))
    return false;
  return true;
}

const groups = computed(() => {
  const visibleSections = SECTIONS.map(section => ({
    ...section,
    entries: section.entries.filter(entryVisible)
  })).filter(section => section.entries.length);

  return [
    {
      advanced: false,
      sections: visibleSections.filter(section => !section.advanced)
    },
    {
      advanced: true,
      sections: visibleSections.filter(section => section.advanced)
    }
  ].filter(group => group.sections.length);
});
</script>

<template>
  <div class="main settings-center">
    <header class="settings-head">
      <h1 class="srvf-page-title">队务设置</h1>
      <p v-if="groups.some(group => group.advanced)">
        系统配置和日志在下方的「高级设置与日志」里。
      </p>
    </header>
    <p v-if="library.pending.value" role="status">正在核对设置权限…</p>
    <p v-else-if="library.failed.value" role="alert">
      设置权限读取失败。<el-button link @click="library.refresh"
        >重试</el-button
      >
    </p>
    <el-empty
      v-else-if="!groups.length"
      description="当前账号没有可用的队务设置，请联系管理员核对权限。"
    />
    <RouterLink v-if="!groups.length" to="/welcome">返回首页</RouterLink>
    <component
      :is="group.advanced ? ElCollapse : 'div'"
      v-for="group in groups"
      :key="String(group.advanced)"
      :class="{ 'settings-advanced': group.advanced }"
    >
      <component
        :is="group.advanced ? ElCollapseItem : 'div'"
        :name="group.advanced ? 'advanced' : undefined"
        :title="
          group.advanced
            ? '高级设置与日志（' +
              group.sections.reduce(
                (sum, section) => sum + section.entries.length,
                0
              ) +
              '）'
            : undefined
        "
      >
        <section v-for="section in group.sections" :key="section.title">
          <h2 class="srvf-section-title">{{ section.title }}</h2>
          <ul class="settings-links">
            <li v-for="entry in section.entries" :key="entry.path">
              <RouterLink :to="entry.path" class="settings-link">
                <span class="settings-link-icon" aria-hidden="true"
                  ><component :is="entry.icon"
                /></span>
                <div class="settings-link-copy">
                  <span class="settings-link-title">{{ entry.title }}</span>
                  <small>{{ entry.desc }}</small>
                </div>
                <ArrowRight class="settings-link-arrow" aria-hidden="true" />
              </RouterLink>
            </li>
          </ul>
        </section>
      </component>
    </component>
  </div>
</template>

<style scoped lang="scss">
.main.settings-center {
  margin: 24px 24px 0 !important;
}

.settings-head {
  margin-bottom: 20px;

  p {
    margin: 4px 0 0;
    font-size: var(--srvf-text-help);
    color: var(--el-text-color-secondary);
  }
}

.settings-section {
  & + & {
    margin-top: 20px;
  }

  h2 {
    margin: 0 0 10px;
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
    border-color: var(--srvf-link-color);
    box-shadow: var(--el-box-shadow-lighter);

    .settings-link-arrow {
      color: var(--srvf-link-color);
      transform: translateX(2px);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--srvf-link-color);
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
  color: var(--srvf-link-color);
  background: var(--el-color-primary-light-9);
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
  color: var(--srvf-link-color);
}

.settings-link-arrow {
  flex-shrink: 0;
  font-size: var(--srvf-text-help);
  color: var(--el-text-color-placeholder);
  transition:
    color var(--el-transition-duration),
    transform var(--el-transition-duration);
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
</style>
