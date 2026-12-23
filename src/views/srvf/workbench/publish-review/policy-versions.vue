<script setup lang="ts">
import { policyVersionLabel, type PolicyCoverage } from "./policy-binding";
import PolicyRules from "./policy-rules.vue";
defineOptions({ name: "SrvfReviewReferencedPolicyVersions" });
defineProps<{ coverage: PolicyCoverage }>();
function when(value: string | null) {
  return value === null
    ? "无结束限制"
    : new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Shanghai",
        dateStyle: "medium",
        timeStyle: "short",
        hour12: false
      }).format(new Date(value)) + "（北京时间）";
}
</script>

<template>
  <section
    data-testid="referenced-policy-versions"
    class="referenced-policy-versions"
  >
    <h3 class="srvf-subtitle">本次申请采用的规则</h3>
    <p>
      这里列出原安排和本次申请使用的规则。历史版本仅供核对，提交审核结果时会再次检查。
    </p>
    <el-card
      v-for="version in coverage.versions"
      :key="version.kind + version.versionId"
      shadow="never"
      class="policy-version"
    >
      <h4 class="srvf-subtitle">
        {{ version.kind === "time" ? "时长规则" : "贡献分规则" }} ·
        {{ policyVersionLabel(coverage.versions, version) }}
      </h4>
      <p>
        生效时间：{{ when(version.effectiveFrom) }} 至
        {{ when(version.effectiveUntil) }}
      </p>
      <details>
        <summary>技术详情（仅排查用）</summary>
        <p>
          规则编号：{{ version.policyId }}，版本编号：{{ version.versionId }}
        </p>
        <p>
          定义格式 {{ version.schemaVersion }}，解释器
          {{ version.evaluatorVersion }}
        </p>
        <p>规则内容摘要：{{ version.definitionHash }}</p>
        <ul>
          <li v-for="use in version.uses" :key="use">{{ use }}</li>
        </ul>
      </details>
      <PolicyRules :kind="version.kind" :definition="version.definition" />
    </el-card>
  </section>
</template>

<style scoped lang="scss">
.referenced-policy-versions {
  margin-top: 16px;
  overflow-wrap: anywhere;
}

.policy-version {
  margin-top: 12px;
}
</style>
