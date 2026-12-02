<script setup lang="ts">
import { computed } from "vue";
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
        roles: ["SUPER_ADMIN"]
      },
      {
        title: "角色绑定",
        desc: "给队员分配角色和负责范围",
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
        path: "/srvf/notification-domain/wechat-templates"
      },
      {
        title: "附件配置",
        desc: "上传文件的类型、格式与大小限制",
        path: "/srvf/system/attachment-config"
      },
      {
        title: "附件库",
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
        desc: "系统操作留痕，异常追溯用",
        path: "/srvf/system/audit-logs",
        auths: ["audit-log.read.entry"],
        roles: ["SUPER_ADMIN"]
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
      :is="group.advanced ? 'details' : 'div'"
      v-for="group in groups"
      :key="String(group.advanced)"
      :class="{ 'settings-advanced': group.advanced }"
    >
      <summary v-if="group.advanced">高级设置与日志</summary>
      <section v-for="section in group.sections" :key="section.title">
        <h2>{{ section.title }}</h2>
        <ul class="settings-links">
          <li v-for="entry in section.entries" :key="entry.path">
            <RouterLink :to="entry.path" class="settings-link">
              <span>{{ entry.title }}</span>
              <small>{{ entry.desc }}</small>
            </RouterLink>
          </li>
        </ul>
      </section>
    </component>
  </div>
</template>

<style scoped lang="scss">
.settings-center {
  width: min(100% - 32px, 960px);
  margin: 16px;

  h1 {
    margin: 0 0 16px;
    font-size: var(--el-font-size-extra-large);
    font-weight: 600;
  }

  h2 {
    margin: 0 0 4px;
    font-size: var(--el-font-size-base);
    font-weight: 600;
  }

  section {
    margin-bottom: 16px;
  }
}

.settings-links {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
  column-gap: 20px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.settings-link {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 54px;
  padding: 8px 4px;
  border-bottom: 1px solid var(--el-border-color-light);

  span {
    font-weight: 500;
    color: var(--el-color-primary);
  }

  small {
    font-size: var(--el-font-size-small);
    color: var(--el-text-color-regular);
  }
}

.settings-link:focus-visible,
.settings-advanced > summary:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.settings-advanced {
  padding: 0 12px;
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-border-radius-base);

  > summary {
    padding: 10px 0;
    font-weight: 600;
    cursor: pointer;
  }
}
</style>
