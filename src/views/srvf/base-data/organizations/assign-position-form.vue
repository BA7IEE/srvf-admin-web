<script setup lang="ts">
import { businessMessage } from "@/api/srvf-error";
import { ref, onMounted } from "vue";
import type { FormRules } from "element-plus";
import MemberSearchSelect from "@/views/srvf/components/member-search-select.vue";
import {
  getPositionOptions,
  type PositionOptionItem
} from "@/api/srvf-position";
import { getOrgOptions, type OrgOptionItem } from "@/api/srvf-organization";
import type { PositionAssignmentViolation } from "@/api/srvf-position-assignment";

export type AssignPositionFormModel = {
  organizationId: string;
  positionId: string;
  memberId: string;
  startedAt: string;
  endedAt: string;
  isConcurrent: boolean;
  appointmentSource: string;
  note: string;
};

const props = withDefaults(
  defineProps<{
    formInline?: AssignPositionFormModel;
    orgLabel?: string;
    memberLabel?: string;
    /** 预检 violations（由 beforeSure 在校验不通过时写回,与 dialog 同一份 options.props,天然响应式） */
    violations?: PositionAssignmentViolation[];
  }>(),
  {
    formInline: () => ({
      organizationId: "",
      positionId: "",
      memberId: "",
      startedAt: "",
      endedAt: "",
      isConcurrent: false,
      appointmentSource: "",
      note: ""
    }),
    violations: () => []
  }
);

const positions = ref<PositionOptionItem[]>([]);
const organizations = ref<OrgOptionItem[]>([]);
const positionFailed = ref(false);
const orgFailed = ref(false);
let orgRequest = 0;
let posRequest = 0;
async function searchOrganizations(q: string) {
  const request = ++orgRequest;
  try {
    const { code, data } = await getOrgOptions({
      q: q || undefined,
      limit: 100
    });
    if (code !== 0) throw Error();
    if (request === orgRequest) {
      organizations.value = data.items;
      orgFailed.value = false;
    }
  } catch {
    if (request === orgRequest) orgFailed.value = true;
  }
}

async function searchPositions(q: string) {
  const request = ++posRequest;
  try {
    const { code, data } = await getPositionOptions({
      q: q || undefined,
      limit: 100
    });
    if (code !== 0) throw Error();
    if (request === posRequest) {
      positions.value = data.items;
      positionFailed.value = false;
    }
  } catch {
    if (request === posRequest) positionFailed.value = true;
  }
}

onMounted(() => {
  if (!props.orgLabel) void searchOrganizations("");
  void searchPositions("");
});

const form = props.formInline;
const formRef = ref();

const rules: FormRules = {
  organizationId: [
    { required: true, message: "请选择组织", trigger: "change" }
  ],
  positionId: [{ required: true, message: "请选择职务", trigger: "change" }],
  memberId: [{ required: true, message: "请选择队员", trigger: "change" }],
  startedAt: [
    { required: true, message: "请选择任期起始日期", trigger: "change" }
  ]
};

function getRef() {
  return formRef.value;
}
defineExpose({ getRef });
</script>

<template>
  <el-form ref="formRef" :model="form" :rules="rules" label-width="96px">
    <el-alert
      v-if="props.violations.length"
      class="mb-3"
      type="error"
      show-icon
      :closable="false"
      title="预检未通过，以下问题需先解决"
    >
      <ul class="violation-list">
        <li v-for="(v, i) in props.violations" :key="i">
          {{
            businessMessage(v.bizCode, v.message, "请核对任职人员、职务和任期")
          }}
        </li>
      </ul>
    </el-alert>
    <el-form-item label="任职组织" prop="organizationId">
      <span v-if="orgLabel">{{ orgLabel }}</span>
      <el-select
        v-else
        v-model="form.organizationId"
        filterable
        remote
        :remote-method="searchOrganizations"
        placeholder="搜索队或组"
      >
        <el-option
          v-for="opt in organizations"
          :key="opt.id"
          :label="opt.label"
          :value="opt.id"
        />
      </el-select>
      <el-button
        v-if="orgFailed"
        link
        type="primary"
        @click="searchOrganizations('')"
        >组织读取失败，重试</el-button
      >
    </el-form-item>
    <el-row :gutter="16">
      <el-col :span="12" :xs="24">
        <el-form-item label="职务" prop="positionId">
          <el-select
            v-model="form.positionId"
            filterable
            remote
            :remote-method="searchPositions"
            placeholder="选择职务"
            class="w-full"
          >
            <el-option
              v-for="opt in positions"
              :key="opt.id"
              :label="opt.label"
              :value="opt.id"
            />
          </el-select>
          <el-button
            v-if="positionFailed"
            link
            type="primary"
            @click="searchPositions('')"
            >职务读取失败，重试</el-button
          >
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="队员" prop="memberId">
          <span v-if="memberLabel">{{ memberLabel }}</span>
          <MemberSearchSelect v-else v-model="form.memberId" />
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="任期起" prop="startedAt">
          <el-date-picker
            v-model="form.startedAt"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="选择日期"
            class="w-full!"
          />
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="任期止" prop="endedAt">
          <el-date-picker
            v-model="form.endedAt"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="可空"
            class="w-full!"
          />
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="兼任标记" prop="isConcurrent">
          <el-switch v-model="form.isConcurrent" />
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="任命来源" prop="appointmentSource">
          <el-input
            v-model="form.appointmentSource"
            clearable
            placeholder="选填，可填写任命公告名称"
          />
        </el-form-item>
      </el-col>
      <el-col :span="24">
        <el-form-item label="备注" prop="note">
          <el-input
            v-model="form.note"
            type="textarea"
            :rows="2"
            maxlength="200"
            show-word-limit
            placeholder="可空"
          />
        </el-form-item>
      </el-col>
    </el-row>
  </el-form>
</template>

<style scoped lang="scss">
.violation-list {
  padding-left: 18px;
  margin: 4px 0 0;
  list-style: disc;
}
</style>
