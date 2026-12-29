import { globalPage, showEntry } from "@/views/srvf/menu-access";
import OrganizationIcon from "~icons/ri/community-line";

const Layout = () => import("@/layout/index.vue");

/**
 * 组织与人事包含组织架构、归属总表、任命记录和分管总表。
 * 部门归属冲突检查从归属总表进入。
 * meta.auths 为细权限码门控意图标注（fork 范式）;实际守卫在页面级 canRead + 空态。
 */
export default [
  {
    path: "/srvf/org-hr",
    name: "SrvfOrgHr",
    component: Layout,
    redirect: "/srvf/base-data/organizations",
    meta: {
      icon: OrganizationIcon,
      title: "组织与人事",
      rank: 4
    },
    children: [
      {
        // 组织架构（自「系统管理」组迁入;路径与组件不变,仅菜单归组调整）
        path: "/srvf/base-data/organizations",
        name: "SrvfOrganizations",
        component: () =>
          import("@/views/srvf/base-data/organizations/index.vue").then(
            module =>
              globalPage("SrvfOrganizations", "org.read.node", module.default)
          ),
        meta: {
          get showLink() {
            return showEntry("/srvf/base-data/organizations");
          },
          icon: "ri/organization-chart",
          title: "组织架构",
          auths: ["org.read.node"]
        }
      },
      {
        path: "/srvf/org-hr/memberships",
        name: "SrvfMemberships",
        component: () =>
          import("@/views/srvf/org-hr/memberships/index.vue").then(module =>
            globalPage(
              "SrvfMemberships",
              "membership.list.record",
              module.default
            )
          ),
        meta: {
          get showLink() {
            return showEntry("/srvf/org-hr/memberships");
          },
          icon: "ri/exchange-2-line",
          title: "归属总表",
          auths: ["membership.list.record"]
        }
      },
      {
        // IA v3：体检页退出侧栏,入口收敛到「归属总表」页头按钮（同一份数据的检查视图）。
        path: "/srvf/org-hr/membership-conflicts",
        name: "SrvfMembershipConflicts",
        component: () =>
          import("@/views/srvf/org-hr/membership-conflicts/index.vue"),
        meta: {
          icon: "ri/search-eye-line",
          title: "部门归属冲突检查",
          auths: ["membership.list.record"],
          showLink: false,
          activePath: "/srvf/org-hr/memberships"
        }
      },
      {
        // P1-C 任职总表(全新建,fork 亦无;任命创建入口在组织架构页「在任职务」面板)
        path: "/srvf/org-hr/position-assignments",
        name: "SrvfPositionAssignments",
        component: () =>
          import("@/views/srvf/org-hr/position-assignments/index.vue").then(
            module =>
              globalPage(
                "SrvfPositionAssignments",
                "position-assignment.read.record",
                module.default
              )
          ),
        meta: {
          get showLink() {
            return showEntry("/srvf/org-hr/position-assignments");
          },
          icon: "ri/user-star-line",
          title: "任命记录",
          auths: ["position-assignment.read.record"]
        }
      },
      {
        // P1-D(2/3) 督导/分管(自 7.11.0 fork 移植 + 补 v0.36 分页/coverage-preview;
        // 与职务正交,不要求分管人持职务)
        path: "/srvf/org-hr/supervision-assignments",
        name: "SrvfSupervisionAssignments",
        component: () =>
          import("@/views/srvf/org-hr/supervision-assignments/index.vue").then(
            module =>
              globalPage(
                "SrvfSupervisionAssignments",
                "supervision-assignment.read.record",
                module.default
              )
          ),
        meta: {
          get showLink() {
            return showEntry("/srvf/org-hr/supervision-assignments");
          },
          icon: "ri/eye-line",
          title: "分管总表",
          auths: ["supervision-assignment.read.record"]
        }
      }
    ]
  }
] satisfies Array<RouteConfigsTable>;
