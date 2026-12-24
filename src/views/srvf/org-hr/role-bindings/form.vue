<script setup lang="ts">
import { businessMessage } from "@/api/srvf-error";
import { computed, ref } from "vue";
import type { FormRules } from "element-plus";
import { SrvfRemoteSelect } from "@/srvf-kit";
import { RESOURCE_TYPE_LABEL } from "@/api/srvf-authz";
import type { RoleOptionItem } from "@/api/srvf-role";
import type { createPrincipalSearch } from "./utils/create-binding";
import MemberSearchSelect from "@/views/srvf/components/member-search-select.vue";
import type { OrgOptionItem } from "@/api/srvf-organization";
import type { ActivityOptionItem } from "@/api/srvf-activity";
import FormLabelTip from "@/views/srvf/components/form-label-tip.vue";
import type {
  PrincipalType,
  ScopeType,
  RoleBindingPreviewConflict
} from "@/api/srvf-role-binding";

export type RoleBindingFormModel = {
  principalType: PrincipalType;
  /** SYSTEM 类型不填 */
  principalId: string;
  roleId: string;
  scopeType: ScopeType;
  scopeOrgId: string;
  scopeActivityId: string;
  scopeResourceType: string;
  scopeResourceId: string;
  startedAt: string;
  endedAt: string;
  note: string;
};

const RESOURCE_TYPE_OPTIONS = Object.entries(RESOURCE_TYPE_LABEL).map(
  ([value, label]) => ({ value, label })
);

const props = withDefaults(
  defineProps<{
    formInline?: RoleBindingFormModel;
    principalLabel?: string;
    roleOptions?: RoleOptionItem[];
    principalSearch: ReturnType<typeof createPrincipalSearch>;
    orgOptions?: OrgOptionItem[];
    activityOptions?: ActivityOptionItem[];
    /** 预检 conflicts（beforeSure 校验不通过时写回,同一份 options.props,响应式内联展示） */
    conflicts?: RoleBindingPreviewConflict[];
  }>(),
  {
    formInline: () => ({
      principalType: "MEMBER",
      principalId: "",
      roleId: "",
      scopeType: "GLOBAL",
      scopeOrgId: "",
      scopeActivityId: "",
      scopeResourceType: "",
      scopeResourceId: "",
      startedAt: "",
      endedAt: "",
      note: ""
    }),
    roleOptions: () => [],
    orgOptions: () => [],
    activityOptions: () => [],
    conflicts: () => []
  }
);

const form = props.formInline;
const formRef = ref();
const principal = props.principalSearch.state;
function resetPrincipal() {
  form.principalId = "";
  props.principalSearch.reset();
}
function searchPrincipal(q: string) {
  return props.principalSearch.search(form.principalType, q);
}

/** SrvfRemoteSelect 吃 {value,label}；本页 activityOptions 是 {id,label}（对齐 el-option :value="opt.id" 原写法） */
const activitySelectOptions = computed(() =>
  props.activityOptions.map(opt => ({ value: opt.id, label: opt.label }))
);

const needsPrincipalId = computed(() => form.principalType !== "SYSTEM");
const needsScopeOrg = computed(
  () =>
    form.scopeType === "ORGANIZATION" || form.scopeType === "ORGANIZATION_TREE"
);
const needsScopeActivity = computed(() => form.scopeType === "ACTIVITY");
const needsScopeResource = computed(() => form.scopeType === "RESOURCE");

const rules: FormRules = {
  principalType: [
    { required: true, message: "请选择对象类型", trigger: "change" }
  ],
  principalId: [
    {
      validator: (_rule, value, callback) => {
        if (needsPrincipalId.value && !value) {
          callback(new Error("请选择授权对象"));
        } else {
          callback();
        }
      },
      trigger: "change"
    }
  ],
  roleId: [{ required: true, message: "请选择角色", trigger: "change" }],
  scopeType: [{ required: true, message: "请选择生效范围", trigger: "change" }],
  scopeOrgId: [
    {
      validator: (_rule, value, callback) => {
        if (needsScopeOrg.value && !value) {
          callback(new Error("请选择组织"));
        } else {
          callback();
        }
      },
      trigger: "change"
    }
  ],
  scopeActivityId: [
    {
      validator: (_rule, value, callback) => {
        if (needsScopeActivity.value && !value) {
          callback(new Error("请选择活动"));
        } else {
          callback();
        }
      },
      trigger: "change"
    }
  ],
  scopeResourceType: [
    {
      validator: (_rule, value, callback) => {
        if (needsScopeResource.value && !value) {
          callback(new Error("请选择记录类型"));
        } else {
          callback();
        }
      },
      trigger: "change"
    }
  ],
  scopeResourceId: [
    {
      validator: (_rule, value, callback) => {
        if (needsScopeResource.value && !value?.trim()) {
          callback(new Error("请填写记录编号"));
        } else {
          callback();
        }
      },
      trigger: "blur"
    }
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
      v-if="props.conflicts.length"
      class="mb-3"
      type="error"
      show-icon
      :closable="false"
      title="暂时不能授权，请先解决以下问题"
    >
      <ul class="conflict-list">
        <li v-for="(c, i) in props.conflicts" :key="i">
          {{
            businessMessage(
              c.bizCode,
              c.message,
              "请核对授权对象、生效范围和任期"
            )
          }}
        </li>
      </ul>
    </el-alert>
    <el-row :gutter="16">
      <el-col :span="12" :xs="24">
        <el-form-item prop="principalType">
          <template #label>
            <FormLabelTip
              label="对象类型"
              tip="可授权给账号、队员或某个职务的任职人。按职务授权时，卸任后权限自动失效。"
            />
          </template>
          <el-select
            v-model="form.principalType"
            :disabled="!!props.principalLabel"
            class="w-full"
            @change="resetPrincipal"
          >
            <el-option label="队员" value="MEMBER" />
            <el-option label="用户" value="USER" />
            <el-option label="任职" value="POSITION_ASSIGNMENT" />
            <el-option label="系统" value="SYSTEM" />
          </el-select>
        </el-form-item>
      </el-col>
      <el-col v-if="needsPrincipalId" :span="12" :xs="24">
        <el-form-item label="授权对象" prop="principalId">
          <strong v-if="props.principalLabel">{{
            props.principalLabel
          }}</strong>
          <MemberSearchSelect
            v-else-if="form.principalType === 'MEMBER'"
            v-model="form.principalId"
          />
          <el-select
            v-else
            :key="form.principalType"
            v-model="form.principalId"
            filterable
            remote
            clearable
            value-on-clear=""
            :remote-method="searchPrincipal"
            :loading="principal.loading"
            :no-data-text="
              principal.failed ? '读取失败，请重新搜索' : '没有匹配的记录'
            "
            :placeholder="
              form.principalType === 'USER'
                ? '搜索用户名、昵称、邮箱或手机号'
                : '搜索队员姓名、编号、职务或组织'
            "
            class="w-full"
            @visible-change="open => open && searchPrincipal('')"
          >
            <el-option
              v-for="opt in principal.options"
              :key="opt.id"
              :label="opt.label"
              :value="opt.id"
            />
          </el-select>
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="角色" prop="roleId">
          <el-select
            v-model="form.roleId"
            filterable
            placeholder="选择角色"
            class="w-full"
          >
            <el-option
              v-for="opt in props.roleOptions"
              :key="opt.id"
              :label="opt.label"
              :value="opt.id"
            />
          </el-select>
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item prop="scopeType">
          <template #label>
            <FormLabelTip
              label="生效范围"
              tip="选择这个角色能管理的范围。只管理一个组织或活动时，请选对应的组织或活动。"
            />
          </template>
          <el-select v-model="form.scopeType" class="w-full">
            <el-option label="全队" value="GLOBAL" />
            <el-option label="指定组织" value="ORGANIZATION" />
            <el-option label="组织+下级" value="ORGANIZATION_TREE" />
            <el-option label="指定活动" value="ACTIVITY" />
            <el-option label="指定记录" value="RESOURCE" />
            <el-option label="仅自己" value="SELF" />
          </el-select>
        </el-form-item>
      </el-col>
      <el-col v-if="form.scopeType === 'GLOBAL'" :span="24">
        <el-alert
          type="warning"
          :closable="false"
          class="mb-3"
          title="此角色对全队生效。只管理一个组织或活动时，请先调整生效范围。"
        />
      </el-col>
      <el-col v-if="needsScopeOrg" :span="12" :xs="24">
        <el-form-item label="范围组织" prop="scopeOrgId">
          <el-select
            v-model="form.scopeOrgId"
            filterable
            placeholder="选择组织"
            class="w-full"
          >
            <el-option
              v-for="opt in props.orgOptions"
              :key="opt.id"
              :label="opt.label"
              :value="opt.id"
            />
          </el-select>
        </el-form-item>
      </el-col>
      <el-col v-if="needsScopeActivity" :span="12" :xs="24">
        <el-form-item label="范围活动" prop="scopeActivityId">
          <SrvfRemoteSelect
            v-model="form.scopeActivityId"
            :options="activitySelectOptions"
            :clearable="false"
            placeholder="选择活动"
          />
        </el-form-item>
      </el-col>
      <template v-if="needsScopeResource">
        <el-col :span="12" :xs="24">
          <el-form-item prop="scopeResourceType">
            <template #label>
              <FormLabelTip
                label="记录类型"
                tip="只授权一条记录时填写。日常管理一般选组织或活动。"
              />
            </template>
            <el-select
              v-model="form.scopeResourceType"
              filterable
              placeholder="选择记录类型"
              class="w-full"
            >
              <el-option
                v-for="opt in RESOURCE_TYPE_OPTIONS"
                :key="opt.value"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12" :xs="24">
          <el-form-item prop="scopeResourceId">
            <template #label>
              <FormLabelTip
                label="记录编号"
                tip="填入要授权的具体记录编号。不确定时请先核对。"
              />
            </template>
            <el-input
              v-model="form.scopeResourceId"
              clearable
              placeholder="填写指定记录的编号"
            />
          </el-form-item>
        </el-col>
      </template>
      <el-col :span="12" :xs="24">
        <el-form-item label="任期起">
          <el-date-picker
            v-model="form.startedAt"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="不填则从保存时起生效"
            class="w-full!"
          />
        </el-form-item>
      </el-col>
      <el-col :span="12" :xs="24">
        <el-form-item label="任期止">
          <el-date-picker
            v-model="form.endedAt"
            type="date"
            value-format="YYYY-MM-DD"
            placeholder="可空"
            class="w-full!"
          />
        </el-form-item>
      </el-col>
      <el-col :span="24">
        <el-form-item label="备注">
          <el-input
            v-model="form.note"
            type="textarea"
            :rows="2"
            placeholder="可空"
          />
        </el-form-item>
      </el-col>
    </el-row>
  </el-form>
</template>

<style scoped lang="scss">
.conflict-list {
  padding-left: 18px;
  margin: 4px 0 0;
  list-style: disc;
}
</style>
