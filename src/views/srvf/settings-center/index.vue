<script setup lang="ts">
import {
  computed,
  onMounted,
  onActivated,
  onDeactivated,
  onBeforeUnmount
} from "vue";
import { ElCollapse, ElCollapseItem } from "element-plus";
import ArrowRight from "~icons/ep/arrow-right";
import { useLibraryAccess } from "../content-domain/attachments/utils/access";
import { hasPerms } from "@/utils/auth";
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
        desc: "创建登录账号、重置密码、调整系统角色",
        path: "/srvf/system/users",
        roles: ["SUPER_ADMIN", "ADMIN"]
      },
      {
        title: "角色权限",
        desc: "设置一个角色可以办理哪些事项",
        path: "/srvf/system/rbac",
        auths: ["rbac.role.read"]
      },
      {
        title: "角色绑定",
        desc: "为账号、队员和任职设置权限范围",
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
        desc: "维护中队长、组长等可任命职务",
        path: "/srvf/base-data/positions",
        auths: ["position.read.definition"]
      },
      {
        title: "职务规则",
        desc: "每类组织可设哪些职务、人数上下限",
        path: "/srvf/base-data/position-rules",
        auths: ["position-rule.read.record"]
      },
      {
        title: "贡献值规则",
        desc: "按活动和服务时长设置计分规则",
        path: "/srvf/base-data/contribution-rules"
      },
      {
        title: "证书标准库",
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
        title: "字典管理",
        desc: "维护活动类型、证件类型等选项",
        path: "/srvf/base-data/dictionaries"
      },
      {
        title: "权限点管理",
        desc: "查阅和维护系统权限目录",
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
        desc: "各类通知对应的微信推送模板与启用开关",
        path: "/srvf/notification-domain/wechat-templates"
      },
      {
        title: "附件配置",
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
        desc: "管理全队的存储、短信、微信和实名服务",
        path: "/srvf/system/settings"
      },
      {
        title: "审计日志",
        desc: "按时间、事件或资源查找操作记录",
        path: "/srvf/system/audit-logs",
        auths: ["audit-log.read.entry"]
      },
      {
        title: "短信日志",
        desc: "短信发送记录与失败原因排查",
        path: "/srvf/system/sms-logs"
      }
    ]
  }
];

function entryVisible(entry: SettingEntry): boolean {
  if (entry.visible && !entry.visible()) return false;
  if (entry.auths && !hasPerms(entry.auths)) return false;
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
    <h1>队务设置</h1>
    <component
      :is="group.advanced ? ElCollapse : 'div'"
      v-for="group in groups"
      :key="String(group.advanced)"
      :class="{ 'settings-advanced': group.advanced }"
    >
      <component
        :is="group.advanced ? ElCollapseItem : 'div'"
        :name="group.advanced ? 'advanced' : undefined"
        :title="group.advanced ? '高级设置与日志' : undefined"
      >
        <section v-for="section in group.sections" :key="section.title">
          <h2>{{ section.title }}</h2>
          <ul class="settings-links">
            <li v-for="entry in section.entries" :key="entry.path">
              <RouterLink :to="entry.path" class="settings-link">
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
.settings-center {
  width: min(100% - 32px, 1040px);
  margin: 16px;

  h1 {
    margin: 0 0 20px;
    font-size: var(--el-font-size-extra-large);
    font-weight: 600;
  }

  h2 {
    margin: 0 0 8px;
    font-size: var(--el-font-size-base);
    font-weight: 600;
  }

  section + section {
    margin-top: 20px;
  }
}

.settings-links {
  display: grid;

  /* auto-fill：空出来的格子保留，同组 2 条和 4 条时卡片等宽；auto-fit 会把最后一行拉满 */
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr));
  gap: 10px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.settings-link {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  height: 100%;
  min-height: 76px;
  padding: 12px 14px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--el-border-radius-base);

  &:hover {
    background: var(--el-fill-color-light);
    border-color: var(--srvf-navy-mid);
  }

  &:focus-visible {
    outline: 2px solid var(--srvf-navy-mid);
    outline-offset: 2px;
  }
}

.settings-link-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;

  small {
    font-size: var(--el-font-size-small);
    line-height: 1.5;
    color: var(--el-text-color-secondary);
  }
}

.settings-link-title {
  font-weight: 500;
  color: var(--srvf-navy);
}

.settings-link-arrow {
  flex-shrink: 0;
  font-size: var(--el-font-size-small);
  color: var(--el-text-color-secondary);
}

.dark .settings-link-title {
  color: var(--srvf-navy-tint);
}

.settings-advanced {
  --el-collapse-border-color: var(--el-border-color);
  --el-collapse-header-height: 44px;

  /* 浅灰底把「折叠面板」和里面的白卡片分开（报告 2.2：白面板包白卡片，看不出谁包着谁） */
  padding: 0 12px 12px;
  margin-top: 20px;
  background: var(--el-fill-color-light);
  border-radius: 8px;

  :deep(.el-collapse-item__header) {
    font-weight: 600;
  }

  :deep(.el-collapse-item__content) {
    padding: 12px 0;
    line-height: normal;
  }
}
</style>
