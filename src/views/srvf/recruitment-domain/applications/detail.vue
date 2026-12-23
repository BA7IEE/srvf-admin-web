<script setup lang="ts">
import { computed } from "vue";
import dayjs from "dayjs";
import {
  THRESHOLD_CODES,
  MANUAL_THRESHOLD_CODES,
  THRESHOLD_LABEL,
  APP_STATUS_LABEL,
  type RecruitmentApplication
} from "@/api/srvf-recruitment";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";
import CertificateClaimsPanel from "./certificate-claims-panel.vue";

/** 证件类型 code → 中文（document_type 字典;不可用时提供中文提示） */
const dict = useSrvfDictStoreHook();
dict.ensureType("document_type");
const gender = new Map([
  ["male", "男"],
  ["female", "女"],
  ["unknown", "未知"],
  ["unspecified", "未说明"]
]);
const age = new Map([
  ["under-18", "未满 18 岁"],
  ["18-25", "18 至 25 岁"],
  ["26-35", "26 至 35 岁"],
  ["36-45", "36 至 45 岁"],
  ["46-60", "46 至 60 岁"],
  ["over-60", "超过 60 岁"]
]);
const verification = new Map([
  ["matched", "核验一致"],
  ["mismatch", "姓名或证件号码不一致"],
  ["manual", "人工核验"],
  ["skipped", "已跳过"],
  ["forgery_warning", "证件防伪检查有疑问"],
  ["ocr_unclear", "证件照片不清晰"],
  ["ocr_error", "暂时无法识别证件"],
  ["category_mismatch", "证件类别不符"]
]);
const elimination = new Map([
  ["manual", "人工复核"],
  ["evaluation", "综合评定"],
  ["threshold-timeout", "参加条件核对"]
]);
function label(options: Map<string, string>, value?: string | null) {
  return value ? (options.get(value) ?? "待核对") : "—";
}
function documentName(value: string | null) {
  const name = dict.label("document_type", value);
  return name === value ? "证件类型暂不可用" : name;
}

type ThresholdCode = (typeof MANUAL_THRESHOLD_CODES)[number];

/**
 * 这一项能不能手工标。
 *
 * 急救资质与 BSAFE **已改成证书申报审核结论的派生投影**，手工传这两个 code
 * 后端一律以 28063「该门槛由证书申报审核结论自动派生」拒绝。所以这两项只读展示。
 * 驱动它们的是下方「证书材料」面板的审核结论（P7-4）。
 */
function isManual(code: string) {
  return (MANUAL_THRESHOLD_CODES as readonly string[]).includes(code);
}

/**
 * 招新报名详情(drawer 内只读 PII + 门槛开关)。marked/可编辑由父 hook 控制,toggle 经 emit 回父处理。
 *
 * `showCertificateClaims` 默认 **false**：本组件被招新与入队两个作战室共用，
 * 而 `certificate-claims` 只挂在**招新报名**下，拿入队报名 id 去调必 404（28002）。
 * 所以只有招新那侧显式打开它。
 */
const props = withDefaults(
  defineProps<{
    app: RecruitmentApplication | null;
    canMark: boolean;
    showCertificateClaims?: boolean;
  }>(),
  { showCertificateClaims: false }
);
const emit = defineEmits<{
  (e: "mark", code: ThresholdCode, completed: boolean): void;
  (e: "certificate-changed", applicationId: string): void;
}>();

/** 仅 verified/pending_evaluation 可标门槛（后端口径） */
const THRESHOLD_EDITABLE_STATUS = ["verified", "pending_evaluation"];
const markEnabled = computed(
  () =>
    props.canMark &&
    !!props.app &&
    THRESHOLD_EDITABLE_STATUS.includes(props.app.statusCode)
);

function fmt(t?: string | null) {
  return t ? dayjs(t).format("YYYY-MM-DD HH:mm") : "—";
}
function marked(code: string) {
  return Boolean(props.app?.thresholdMarks?.[code]);
}
/**
 * 模板里 `v-for` 出的是全部五项，类型上无法收窄到「可手标的三项」，
 * 所以在这里守一道：非手标项一律不发事件（正常情况下也渲染不出开关）。
 */
function onToggle(code: string, val: boolean) {
  if (!isManual(code)) return;
  emit("mark", code as ThresholdCode, val);
}
</script>

<template>
  <div v-if="app" class="app-detail">
    <el-descriptions title="报名信息" :column="2" border size="small">
      <el-descriptions-item label="临时编号">
        {{ app.tempNo ?? "—" }}
      </el-descriptions-item>
      <el-descriptions-item label="状态">
        <span :title="app.statusCode">
          {{ APP_STATUS_LABEL[app.statusCode] ?? "未知状态" }}
        </span>
      </el-descriptions-item>
      <el-descriptions-item label="姓名">
        {{ app.realName ?? "—" }}
      </el-descriptions-item>
      <el-descriptions-item label="证件类型">
        {{ documentName(app.documentTypeCode) }}
      </el-descriptions-item>
      <el-descriptions-item label="证件号">
        {{ app.idCardNumber ?? "—" }}
      </el-descriptions-item>
      <el-descriptions-item label="手机">
        {{ app.phone ?? "—" }}
      </el-descriptions-item>
      <el-descriptions-item label="性别">
        {{ label(gender, app.genderCode) }}
      </el-descriptions-item>
      <el-descriptions-item label="年龄段">
        {{ label(age, app.ageGroup) }}
      </el-descriptions-item>
      <el-descriptions-item label="城市/区">
        {{ app.cityDistrict ?? "—" }}
      </el-descriptions-item>
      <el-descriptions-item label="非大陆证件">
        {{ app.isNonMainlandDocument ? "是" : "否" }}
      </el-descriptions-item>
      <el-descriptions-item label="核验结果">
        {{ label(verification, app.verifyOutcome) }}
      </el-descriptions-item>
      <el-descriptions-item label="淘汰阶段">
        {{ label(elimination, app.eliminationStage) }}
      </el-descriptions-item>
      <el-descriptions-item
        v-if="app.reviewNote"
        label="人工复核说明"
        :span="2"
      >
        {{ app.reviewNote }}
      </el-descriptions-item>
      <el-descriptions-item label="评定备注" :span="2">
        {{ app.evaluationNote ?? "—" }}
      </el-descriptions-item>
      <el-descriptions-item label="报名时间" :span="2">
        {{ fmt(app.createdAt) }}
      </el-descriptions-item>
    </el-descriptions>

    <!-- 门槛跟踪（巡山×2/培训可手标；急救资质与 BSAFE 由证书审核派生，只读） -->
    <div class="app-detail__thresholds-title">
      入队门槛<span v-if="!markEnabled" class="app-detail__hint"
        >（核验通过或等待综合评定时可以修改）</span
      >
    </div>
    <div class="app-detail__thresholds">
      <div
        v-for="code in THRESHOLD_CODES"
        :key="code"
        class="app-detail__threshold"
      >
        <span class="app-detail__threshold-label">
          {{ THRESHOLD_LABEL[code] }}
        </span>
        <el-switch
          v-if="markEnabled && isManual(code)"
          :model-value="marked(code)"
          @change="(val: any) => onToggle(code, !!val)"
        />
        <el-tag v-else :type="marked(code) ? 'success' : 'info'" size="small">
          {{ marked(code) ? "已完成" : "未完成" }}
        </el-tag>
      </div>
    </div>
    <div class="app-detail__hint app-detail__thresholds-note">
      急救资质与 BSAFE
      不能在这里手工标——它们由下方「证书材料」的审核结论自动得出。
    </div>

    <CertificateClaimsPanel
      v-if="showCertificateClaims"
      :application-id="app.id"
      :promoted-member-id="app.promotedMemberId"
      @changed="emit('certificate-changed', $event)"
    />
  </div>
  <el-empty v-else description="暂无详情" />
</template>

<style scoped lang="scss">
.app-detail__thresholds-note {
  margin-top: 8px;
  line-height: 1.6;
}

.app-detail__thresholds-title {
  margin: 18px 0 10px;
  font-weight: 600;
}

.app-detail__hint {
  margin-left: 6px;
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.app-detail__thresholds {
  display: flex;
  flex-wrap: wrap;
  gap: 18px;
}

.app-detail__threshold {
  display: flex;
  gap: 8px;
  align-items: center;
  min-width: 120px;
}

.app-detail__threshold-label {
  min-width: 48px;
}
</style>
