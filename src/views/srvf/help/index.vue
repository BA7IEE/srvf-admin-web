<script setup lang="ts">
import { showEntry } from "@/views/srvf/menu-access";
import { ref } from "vue";
import { useRoute } from "vue-router";
import {
  APPROVALS_PATH,
  visibleApprovalQueues
} from "@/views/srvf/workbench/utils/queues";

defineOptions({
  name: "SrvfHelp"
});

/**
 * 使用手册（UX 升级蓝图 §4.7 帮助体系）：按「你想做什么」组织的任务指南,
 * 每篇 ≤ 一屏、步骤贴当前界面的真实按钮名。静态内容,随界面演进人工同步。
 */
const { query } = useRoute();
const fromWorkbench = query.from === "workbench";
const originalQueue = fromWorkbench
  ? visibleApprovalQueues().find(queue => queue.task === query.task)
  : undefined;

const goBack = fromWorkbench
  ? {
      label: originalQueue ? `返回${originalQueue.label}` : "返回工作台",
      to: {
        path: APPROVALS_PATH,
        query: originalQueue && {
          task: originalQueue.task,
          ...(originalQueue.task === "registrations" &&
          query.status === "waitlisted"
            ? { status: "waitlisted" }
            : {})
        }
      }
    }
  : query.from === "home"
    ? { label: "返回首页", to: "/welcome" }
    : undefined;

type Guide = {
  key: string;
  title: string;
  audience: string;
  steps: string[];
  tips?: string[];
  entry?: { label: string; path: string };
};

const GUIDES: Guide[] = [
  {
    key: "activity",
    title: "筹备活动、发布和处理考勤",
    audience: "活动负责人",
    steps: [
      "在「活动列表」打开筹备入口，填好活动安排后保存草稿。已有活动可直接点名称进入。",
      "提交前核对场次、报名条件和发布范围。提交后先看审核状态，显示「已发布」后再确认报名是否开放。",
      "在活动详情的「报名」里处理申请。先核对活动、场次和报名人，再选择相应操作。",
      "在活动详情查看「打卡记录」，核对名单和实际到场情况。需要补录时请先在队员端处理异常。",
      "活动结束后，按场次核对考勤并送审。审核通过后，在手机端「活动收尾」中完成结算和完结。"
    ],
    tips: [
      "找不到适用的活动类型时，请管理员在「队务设置 → 选项管理」确认可用选项。"
    ],
    entry: { label: "去活动列表", path: "/srvf/activities-domain/activities" }
  },
  {
    key: "approval",
    title: "处理待办审批",
    audience: "值班人员、队部管理员",
    steps: [
      "在「工作台」首屏的「工作台待办列表」选审批队列。右上角「我的待办」也可以直达对应队列。",
      "核对活动、申请人和具体内容。发布审核可打开申请详情，核对提交内容后处理。",
      "发布或结算审核完成后，可点「下一条待审」。需要核对当前安排时，可从审核详情点「查看活动」。"
    ],
    entry: { label: "去工作台", path: "/srvf/workbench/approvals" }
  },
  {
    key: "recruitment",
    title: "招募志愿者和办理入队",
    audience: "招募负责人",
    steps: [
      "在「招新总览」选好轮次，点阶段人数看名单。打开申请详情，可以直接评定或办理入队。",
      "打开招新轮次处理报名及考核。符合条件后，先用「发号预检」核对名单，再发放队员编号。",
      "在「入队轮次」处理已提交的入队申请。通过评定后，从申请人允许加入的部门中选一个办理入队。"
    ],
    tips: ["预检发现资料不全时，按该人的提示补齐，再确认能否发放编号。"],
    entry: { label: "去招新总览", path: "/srvf/recruitment-domain/overview" }
  },
  {
    key: "notify",
    title: "发布通知和发送提醒",
    audience: "通知、宣传负责人",
    steps: [
      "在「通知管理」填写正文、可见范围和提醒渠道。保存草稿便于复核，队员此时还看不到。",
      "确认收件范围后点「发布」。目标受众可在站内查看。微信提醒取决于所选渠道、订阅或绑定情况。",
      "确需发短信时，在已发布的通知行内点「发送短信」。核对收件人数和费用后再确认。"
    ],
    tips: ["发布后可查站内通知，外部提醒以实际发送结果为准。"],
    entry: {
      label: "去通知管理",
      path: "/srvf/notification-domain/notifications"
    }
  },
  {
    key: "member",
    title: "查队员档案",
    audience: "有队员查看权限的人员",
    steps: [
      "点右上角「搜业务记录」，或按 Ctrl/Cmd + K。用姓名或编号查找，再从结果选中正确的队员。",
      "打开档案先看概览。然后按要办的事切换到组织归属、任职、证书、活动履历或考勤等资料。",
      "需要核对生效的时长或贡献值，可在对应记录查看统计范围。",
      "在「队员 → 保险审核」集中核验自购保险。核对队员、保险公司、保单号和起止日期后，选择「核验通过」或「驳回」。"
    ],
    entry: { label: "去队员列表", path: "/srvf/members-domain/members" }
  },
  {
    key: "grant",
    title: "办理任命和授权",
    audience: "系统、人事管理员",
    steps: [
      "从队员档案或系统账号打开「权限与职务」，核对在任职务和已授业务角色。点「任命职务」即可发起任命。",
      "点「授予角色」可给登录账号授予全队角色。限定组织或活动时，选择「按队员授权」或「按账号授权」，再选范围和任期。",
      "给人办授权前，先确认要办的事、角色和适用范围。约定只处理一个组织时，核对授权对象及组织名称。",
      "需要确认实际权限时，可用「角色绑定」里的「权限诊断」按人员和事项核对。"
    ],
    entry: { label: "去队务设置", path: "/srvf/settings-center" }
  },
  {
    key: "setup",
    title: "首次准备队务设置",
    audience: "系统管理员",
    steps: [
      "从「队务设置」开始，按负责人分工完成各项配置。",
      "先确认活动类型、职务定义和贡献值规则，方便录入和汇总。",
      "为业务负责人准备登录账号，按实际分工授予权限。",
      "需要启用存储、短信、微信或实名核验时，由负责该服务的管理员配置。",
      "在隔离验收环境试办一次从报名到考勤的流程，核对可见范围、填写项和结果。"
    ],
    entry: { label: "去队务设置", path: "/srvf/settings-center" }
  }
];

const activeGuide = ref<string[]>([fromWorkbench ? "approval" : "activity"]);
</script>

<template>
  <div class="main">
    <header class="guide-header">
      <h1 class="srvf-page-title">使用手册</h1>
      <RouterLink v-if="goBack" class="srvf-list-link" :to="goBack.to">
        {{ goBack.label }}
      </RouterLink>
    </header>
    <el-card shadow="never">
      <el-collapse v-model="activeGuide">
        <el-collapse-item
          v-for="g in GUIDES"
          :key="g.key"
          :name="g.key"
          class="guide-item"
        >
          <template #title>
            <span class="guide-heading">
              <span class="guide-title">{{ g.title }}</span>
              <span class="guide-audience">{{ g.audience }}</span>
            </span>
          </template>
          <ol class="guide-steps">
            <li v-for="(s, i) in g.steps" :key="i">{{ s }}</li>
          </ol>
          <el-alert
            v-for="(t, i) in g.tips ?? []"
            :key="i"
            :title="t"
            type="info"
            show-icon
            :closable="false"
            class="mt-2"
          />
          <RouterLink
            v-if="g.entry && showEntry(g.entry.path)"
            class="guide-entry srvf-list-link"
            :to="g.entry.path"
          >
            {{ g.entry.label }}
          </RouterLink>
        </el-collapse-item>
      </el-collapse>
    </el-card>
  </div>
</template>

<style scoped lang="scss">
.main {
  margin: 24px 24px 0 !important;
}

.guide-header,
.guide-heading {
  display: flex;
  flex-wrap: wrap;
  column-gap: 12px;
  align-items: center;
}

.guide-header {
  justify-content: space-between;
  margin-bottom: 12px;
}

.guide-entry {
  display: inline-block;
  margin-top: 12px;
}

.guide-title {
  font-weight: 600;
}

.guide-audience {
  color: var(--el-text-color-secondary);
}

.guide-steps {
  padding-left: 20px;
  margin: 4px 0;

  li {
    margin: 6px 0;
    line-height: 1.7;
    list-style: decimal;
  }
}
</style>
