import { globalPage, showEntry } from "@/views/srvf/menu-access";
import { hasPerms } from "@/utils/auth";
import type { NavigationGuard } from "vue-router";
import CalendarEventIcon from "~icons/ri/calendar-event-line";
import ActivityListIcon from "~icons/ri/flag-line";
import TeamIcon from "~icons/ri/team-line";
import SettingsIcon from "~icons/ri/settings-3-line";

const Layout = () => import("@/layout/index.vue");

type SrvfRouteConfig = Omit<RouteConfigsTable, "children"> & {
  children?: Array<
    RouteChildrenConfigsTable & { beforeEnter?: NavigationGuard }
  >;
};

function requireReadPermission(permission: string): NavigationGuard {
  return () => hasPerms(permission) || { path: "/error/403" };
}

export default [
  {
    path: "/srvf/activities-domain",
    name: "SrvfActivitiesDomain",
    component: Layout,
    redirect: "/srvf/activities-domain/activities",
    meta: {
      icon: CalendarEventIcon,
      title: "活动",
      rank: 2
    },
    children: [
      {
        path: "/srvf/activities-domain/activities",
        name: "SrvfActivities",
        component: () =>
          import("@/views/srvf/activities-domain/activities/index.vue"),
        meta: {
          icon: ActivityListIcon,
          title: "活动列表"
        }
      },
      {
        path: "/srvf/activities-domain/activities/:id/simple-draft",
        name: "SrvfSimpleActivityDraft",
        component: () =>
          import("@/views/srvf/activities-domain/activities/simple-draft.vue"),
        meta: {
          title: "本人活动草稿",
          showLink: false,
          activePath: "/srvf/activities-domain/activities"
        }
      },
      {
        // 活动作战室（实体详情页）：由活动列表行「管理」router.push 进入，非侧栏菜单项。
        // showLink:false 不进侧栏；activePath 指回活动列表，停留时「活动列表」菜单保持高亮。
        path: "/srvf/activities-domain/activities/:id",
        name: "SrvfActivityCockpit",
        component: () =>
          import("@/views/srvf/activities-domain/activities/cockpit.vue"),
        meta: {
          title: "活动详情",
          showLink: false,
          activePath: "/srvf/activities-domain/activities"
        }
      },
      {
        // 参与月报（隐藏叶）：从工作台摘要区入口进，不占侧栏位置。
        // 数据范围由「场次考勤读取」∩「活动报名读」两码的可见组织范围求交决定，
        // 入口按两码同时持有显隐（后端对无交集者返空数组而非报错）。
        path: "/srvf/activities-domain/participation",
        name: "SrvfParticipationOverview",
        component: () =>
          import("@/views/srvf/activities-domain/participation/index.vue"),
        meta: {
          title: "参与月报",
          showLink: false,
          activePath: "/srvf/activities-domain/activities"
        }
      }
    ]
  },
  {
    path: "/srvf/members-domain",
    name: "SrvfMembersDomain",
    component: Layout,
    redirect: "/srvf/members-domain/members",
    meta: {
      icon: TeamIcon,
      title: "队员",
      rank: 3
    },
    children: [
      {
        path: "/srvf/members-domain/members",
        name: "SrvfMembers",
        component: () =>
          import("@/views/srvf/members-domain/members/index.vue"),
        meta: {
          get showLink() {
            return showEntry("/srvf/members-domain/members");
          },
          icon: "ri/user-3-line",
          title: "队员列表"
        }
      },
      {
        path: "/srvf/members-domain/team-insurance",
        name: "SrvfTeamInsurancePolicies",
        component: () =>
          import("@/views/srvf/members-domain/team-insurance/index.vue").then(
            module =>
              globalPage(
                "SrvfTeamInsurancePolicies",
                "team-insurance-policy.read.record",
                module.default
              )
          ),
        meta: {
          get showLink() {
            return showEntry("/srvf/members-domain/team-insurance");
          },
          icon: "ri/shield-check-line",
          title: "队保单"
        }
      },
      {
        path: "/srvf/members-domain/insurance-review",
        name: "SrvfInsuranceReview",
        component: () =>
          import("@/views/srvf/members-domain/insurance-review/index.vue").then(
            module =>
              globalPage(
                "SrvfInsuranceReview",
                "member-insurance.read.other",
                module.default
              )
          ),
        beforeEnter: requireReadPermission("member-insurance.read.other"),
        meta: {
          get showLink() {
            return showEntry("/srvf/members-domain/insurance-review");
          },
          icon: "ri/shield-user-line",
          title: "保险审核",
          auths: ["member-insurance.read.other"]
        }
      },
      {
        // 证书工作台（跨队员横扫，按 status 找该核验/快到期的证）。与队员档案的证书 tab
        // 是互补的两种任务视图：沿轴下钻看一个人，横扫看全队某一状态。
        path: "/srvf/members-domain/certificates",
        name: "SrvfCertificateWorkbench",
        component: () =>
          import("@/views/srvf/members-domain/certificates-workbench/index.vue"),
        meta: {
          get showLink() {
            return showEntry("/srvf/members-domain/certificates");
          },
          icon: "ri/award-line",
          title: "证书管理",
          auths: ["certificate.read.record"]
        }
      },
      {
        // 队员作战室（实体详情页）：由队员列表行「管理」router.push 进入，非侧栏菜单项。
        // showLink:false 不进侧栏；activePath 指回队员列表，停留时「队员列表」菜单保持高亮。
        path: "/srvf/members-domain/members/:id",
        name: "SrvfMemberCockpit",
        component: () =>
          import("@/views/srvf/members-domain/members/cockpit.vue"),
        meta: {
          title: "队员档案",
          showLink: false,
          activePath: "/srvf/members-domain/members"
        }
      }
    ]
  },
  {
    // 队务设置（IA v3,UX 升级蓝图 §4.3.2）：原「系统管理」7 页 +「基础数据」5 页 +
    // 附件库/微信模板 共 14 个配置运维页撤出一级导航,收敛为一个「设置中心」卡片页入口;
    // 各页路径/组件/权限门控全部不变（showLink:false + activePath 指回设置中心,书签/页签不断链）。
    path: "/srvf/system",
    name: "SrvfSystem",
    component: Layout,
    redirect: "/srvf/settings-center",
    meta: {
      icon: SettingsIcon,
      title: "队务设置",
      rank: 8
    },
    children: [
      {
        path: "/srvf/settings-center",
        name: "SrvfSettingsCenter",
        component: () => import("@/views/srvf/settings-center/index.vue"),
        meta: {
          get showLink() {
            return showEntry("/srvf/settings-center");
          },
          icon: SettingsIcon,
          title: "队务设置"
        }
      },
      {
        path: "/srvf/system/users",
        name: "SrvfUsers",
        component: () => import("@/views/srvf/system/users/index.vue"),
        meta: {
          icon: "ri/user-settings-line",
          title: "系统账号",
          roles: ["SUPER_ADMIN", "ADMIN"],
          showLink: false,
          activePath: "/srvf/settings-center"
        }
      },
      {
        path: "/srvf/system/rbac",
        name: "SrvfRbac",
        component: () =>
          import("@/views/srvf/system/rbac/index.vue").then(module =>
            globalPage("SrvfRbac", "rbac.role.read", module.default)
          ),
        meta: {
          icon: "ri/shield-keyhole-line",
          title: "角色权限",
          auths: ["rbac.role.read"],
          showLink: false,
          activePath: "/srvf/settings-center"
        }
      },
      {
        // 权限点管理（RBAC 管理面 2/3：蓝图 §3 标注"谨慎评估，需独立决策"，用户已明确选择开做）
        path: "/srvf/system/permissions",
        name: "SrvfPermissions",
        component: () => import("@/views/srvf/system/permissions/index.vue"),
        beforeEnter: requireReadPermission("rbac.permission.read"),
        meta: {
          icon: "ri/key-2-line",
          title: "权限管理",
          auths: ["rbac.permission.read"],
          showLink: false,
          activePath: "/srvf/settings-center"
        }
      },
      {
        // 角色绑定（后端 handoff §2.6 定位其为系统管理配置面;权限四入口聚拢在设置中心「账号与权限」区）
        path: "/srvf/org-hr/role-bindings",
        name: "SrvfRoleBindings",
        component: () =>
          import("@/views/srvf/org-hr/role-bindings/index.vue").then(module =>
            globalPage(
              "SrvfRoleBindings",
              "role-binding.read.record",
              module.default
            )
          ),
        meta: {
          icon: "ri/user-follow-line",
          title: "角色绑定",
          auths: ["role-binding.read.record"],
          showLink: false,
          activePath: "/srvf/settings-center"
        }
      },
      {
        path: "/srvf/system/audit-logs",
        name: "SrvfAuditLogs",
        component: () => import("@/views/srvf/system/audit-logs/index.vue"),
        beforeEnter: requireReadPermission("audit-log.read.entry"),
        meta: {
          icon: "ri/file-list-3-line",
          title: "审计日志",
          auths: ["audit-log.read.entry"],
          showLink: false,
          activePath: "/srvf/settings-center"
        }
      },
      {
        path: "/srvf/system/sms-logs",
        name: "SrvfSmsLogs",
        component: () =>
          import("@/views/srvf/system/sms-logs/index.vue").then(module =>
            globalPage("SrvfSmsLogs", "sms-send-log.read.list", module.default)
          ),
        meta: {
          icon: "ri/message-2-line",
          title: "短信日志",
          showLink: false,
          activePath: "/srvf/settings-center"
        }
      },
      {
        path: "/srvf/system/settings",
        name: "SrvfSystemSettings",
        component: () => import("@/views/srvf/system/settings/index.vue"),
        meta: {
          icon: "ri/tools-line",
          title: "系统设置",
          showLink: false,
          activePath: "/srvf/settings-center"
        }
      }
    ]
  },
  {
    // 一次性运维工具组：后端 handoff（announcement-import,PR11）明确「平时不用,不建议加进导航树」，
    // 整组 showLink:false——不进侧栏、无菜单高亮，只能靠直接 URL 访问。
    path: "/srvf/tools",
    name: "SrvfTools",
    component: Layout,
    redirect: "/srvf/tools/announcement-import",
    meta: {
      title: "运维工具",
      showLink: false
    },
    children: [
      {
        path: "/srvf/tools/announcement-import",
        name: "SrvfAnnouncementImport",
        component: () =>
          import("@/views/srvf/tools/announcement-import/index.vue"),
        meta: {
          title: "公告导入（一次性工具）",
          showLink: false
        }
      }
    ]
  }
] satisfies Array<SrvfRouteConfig>;
