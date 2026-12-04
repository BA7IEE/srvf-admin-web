<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useSystemSettings } from "./utils/hook";
import { SrvfPageIntro, SrvfPermEmpty } from "@/srvf-kit";
import {
  CREDENTIAL_STATUS_LABEL,
  CREDENTIAL_STATUS_TAG
} from "@/api/srvf-labels";

defineOptions({
  name: "SrvfSystemSettings"
});

const {
  loading,
  canReadStorage,
  canReadSms,
  canReadWechat,
  canReadRealname,
  canResetStorage,
  canResetSms,
  canUpdateSms,
  canResetWechat,
  canResetRealname,
  storage,
  sms,
  wechat,
  realname,
  storageModel,
  smsModel,
  smsReady,
  smsBusy,
  smsProviderChanged,
  smsSwitchClearsCredentials,
  selectSmsProvider,
  discardSmsDraft,
  reloadSms,
  wechatModel,
  realnameModel,
  loadAll,
  saveStorage,
  saveSms,
  saveWechat,
  saveRealname,
  openReset
} = useSystemSettings();

onMounted(() => {
  loadAll();
});

const anyRead =
  canReadStorage || canReadSms || canReadWechat || canReadRealname;

/**
 * 显式锚定默认激活 tab：EP el-tabs 无 v-model/default-value 时 currentName 默认 "0"，
 * 与所有具名 tab-pane 都不匹配 → 首屏所有 pane 被 v-show 隐藏（只剩 tab 头），点一下才显示。
 * 这里初始化为第一个「有读权限」的 pane（pane 由 v-if=canRead* 决定渲染），保证首屏即落到一个可见 pane。
 */
const activeTab = ref(
  canReadStorage
    ? "storage"
    : canReadSms
      ? "sms"
      : canReadWechat
        ? "wechat"
        : canReadRealname
          ? "realname"
          : ""
);

function credentialLabel(status?: string | null) {
  if (!status) return "未配置";
  return CREDENTIAL_STATUS_LABEL[status] ?? status;
}

function credentialTag(status?: string | null) {
  return (status && CREDENTIAL_STATUS_TAG[status]) || "info";
}
</script>

<template>
  <div class="main">
    <SrvfPageIntro
      class="mb-2"
      title="平台参数（管理员专用）：存储、短信、微信、实名核验的云服务配置，配置错误会影响全队使用，改前请确认。"
    />
    <el-card v-if="anyRead" v-loading="loading" shadow="never">
      <el-tabs v-model="activeTab">
        <!-- 存储 -->
        <el-tab-pane v-if="canReadStorage" label="存储" name="storage">
          <el-form
            :model="storageModel"
            label-width="130px"
            class="settings-form"
          >
            <el-form-item label="Provider">
              <el-input v-model="storageModel.providerType" />
            </el-form-item>
            <el-form-item label="启用">
              <el-switch v-model="storageModel.enabled" />
            </el-form-item>
            <el-form-item label="Bucket">
              <el-input v-model="storageModel.bucket" />
            </el-form-item>
            <el-form-item label="Region">
              <el-input v-model="storageModel.region" />
            </el-form-item>
            <el-form-item label="环境前缀">
              <el-input v-model="storageModel.envPrefix" />
            </el-form-item>
            <el-form-item label="上传URL TTL(s)">
              <el-input-number
                v-model="storageModel.uploadUrlTtlSeconds"
                :min="0"
              />
            </el-form-item>
            <el-form-item label="下载URL TTL(s)">
              <el-input-number
                v-model="storageModel.downloadUrlTtlSeconds"
                :min="0"
              />
            </el-form-item>
            <el-form-item label="生命周期(天)">
              <el-input-number v-model="storageModel.lifecycleDays" :min="0" />
            </el-form-item>
            <el-form-item label="签名URL">
              <el-switch v-model="storageModel.enableSignedUrl" />
            </el-form-item>
            <el-form-item label="版本控制">
              <el-switch v-model="storageModel.enableVersioning" />
            </el-form-item>
            <el-form-item label="备注">
              <el-input
                v-model="storageModel.remarks"
                type="textarea"
                :rows="2"
              />
            </el-form-item>
            <el-form-item label="凭证状态">
              <el-tag :type="credentialTag(storage?.credentialStatus)">
                {{ credentialLabel(storage?.credentialStatus) }}
              </el-tag>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="saveStorage">保存</el-button>
              <el-button v-if="canResetStorage" @click="openReset('storage')">
                重置凭证
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <!-- 短信 -->
        <el-tab-pane v-if="canReadSms" label="短信" name="sms">
          <el-form
            :model="smsModel"
            :disabled="!smsReady || smsBusy"
            label-width="130px"
            class="settings-form"
          >
            <el-form-item label="短信供应商">
              <el-select
                :model-value="smsModel.providerType"
                :disabled="!canUpdateSms || sms?.enabled"
                placeholder="请选择供应商"
                @change="selectSmsProvider"
              >
                <el-option label="腾讯云短信" value="TENCENT_SMS" />
                <el-option label="阿里云短信" value="ALIYUN_SMS" />
                <el-option label="开发模拟通道" value="DEV_STUB" />
              </el-select>
              <div v-if="canUpdateSms && sms?.enabled">
                切换供应商前，请先关闭短信并保存。
              </div>
            </el-form-item>
            <el-form-item v-if="smsProviderChanged">
              <el-alert
                v-if="smsSwitchClearsCredentials"
                title="保存切换会清除旧供应商的签名、模板等配置和加密凭证。请先确认能从受控来源恢复旧配置及凭证；回切后需重新录入。"
                type="warning"
                :closable="false"
              />
              <span v-else>保存后通道保持关闭，再配置所选供应商。</span>
            </el-form-item>
            <template v-else-if="smsModel.providerType">
              <el-form-item label="启用">
                <el-switch
                  v-model="smsModel.enabled"
                  :disabled="!canUpdateSms"
                />
              </el-form-item>
              <el-form-item
                v-if="smsModel.providerType !== 'ALIYUN_SMS'"
                label="SdkAppId"
              >
                <el-input
                  v-model="smsModel.sdkAppId"
                  :disabled="!canUpdateSms"
                />
              </el-form-item>
              <el-form-item label="签名">
                <el-input
                  v-model="smsModel.signName"
                  :disabled="!canUpdateSms"
                />
              </el-form-item>
              <el-form-item
                v-if="smsModel.providerType !== 'ALIYUN_SMS'"
                label="Region"
              >
                <el-input v-model="smsModel.region" :disabled="!canUpdateSms" />
              </el-form-item>
              <el-form-item label="验证码模板ID">
                <el-input
                  v-model="smsModel.templateIdVerifyCode"
                  :disabled="!canUpdateSms"
                />
                <div v-if="smsModel.providerType === 'ALIYUN_SMS'">
                  仅填写已审核且只含 code
                  变量的验证码模板。保存签名和模板、录入凭证后，再启用通道。
                </div>
              </el-form-item>
              <el-form-item
                v-if="smsModel.providerType !== 'ALIYUN_SMS'"
                label="生日模板ID"
              >
                <el-input
                  v-model="smsModel.templateIdBirthday"
                  :disabled="!canUpdateSms"
                />
              </el-form-item>
              <el-form-item
                v-if="smsModel.providerType === 'TENCENT_SMS'"
                label="通知模板ID"
              >
                <el-input
                  v-model="smsModel.templateIdNotification"
                  :disabled="!canUpdateSms"
                />
              </el-form-item>
              <el-form-item label="备注">
                <el-input
                  v-model="smsModel.remarks"
                  type="textarea"
                  :rows="2"
                  :disabled="!canUpdateSms"
                />
              </el-form-item>
            </template>
            <el-form-item label="已保存凭证状态">
              <el-tag :type="credentialTag(sms?.credentialStatus)">
                {{
                  smsReady ? credentialLabel(sms?.credentialStatus) : "未确认"
                }}
              </el-tag>
            </el-form-item>
            <el-form-item v-if="smsReady && (canUpdateSms || canResetSms)">
              <el-button
                v-if="canUpdateSms && smsModel.providerType"
                type="primary"
                :loading="smsBusy"
                @click="saveSms"
              >
                {{ smsProviderChanged ? "保存供应商" : "保存" }}
              </el-button>
              <el-button v-if="smsProviderChanged" @click="discardSmsDraft">
                取消切换
              </el-button>
              <el-button
                v-if="canResetSms && !smsProviderChanged"
                @click="openReset('sms')"
              >
                重置凭证
              </el-button>
            </el-form-item>
          </el-form>
          <el-button
            v-if="!smsReady && !loading"
            :disabled="smsBusy"
            @click="reloadSms()"
          >
            重新读取短信配置
          </el-button>
        </el-tab-pane>

        <!-- 微信 -->
        <el-tab-pane v-if="canReadWechat" label="微信" name="wechat">
          <el-form
            :model="wechatModel"
            label-width="130px"
            class="settings-form"
          >
            <el-form-item label="Provider">
              <el-input v-model="wechatModel.providerType" />
            </el-form-item>
            <el-form-item label="启用">
              <el-switch v-model="wechatModel.enabled" />
            </el-form-item>
            <el-form-item label="AppId">
              <el-input v-model="wechatModel.appId" />
            </el-form-item>
            <el-form-item label="备注">
              <el-input
                v-model="wechatModel.remarks"
                type="textarea"
                :rows="2"
              />
            </el-form-item>
            <el-form-item label="凭证状态">
              <el-tag :type="credentialTag(wechat?.credentialStatus)">
                {{ credentialLabel(wechat?.credentialStatus) }}
              </el-tag>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="saveWechat">保存</el-button>
              <el-button v-if="canResetWechat" @click="openReset('wechat')">
                重置凭证
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>

        <!-- 实名核验 -->
        <el-tab-pane v-if="canReadRealname" label="实名核验" name="realname">
          <el-form
            :model="realnameModel"
            label-width="130px"
            class="settings-form"
          >
            <el-form-item label="Provider">
              <el-input v-model="realnameModel.providerType" />
            </el-form-item>
            <el-form-item label="启用">
              <el-switch v-model="realnameModel.enabled" />
            </el-form-item>
            <el-form-item label="Region">
              <el-input v-model="realnameModel.region" />
            </el-form-item>
            <el-form-item label="备注">
              <el-input
                v-model="realnameModel.remarks"
                type="textarea"
                :rows="2"
              />
            </el-form-item>
            <el-form-item label="凭证状态">
              <el-tag :type="credentialTag(realname?.credentialStatus)">
                {{ credentialLabel(realname?.credentialStatus) }}
              </el-tag>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="saveRealname">保存</el-button>
              <el-button v-if="canResetRealname" @click="openReset('realname')">
                重置凭证
              </el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>
    <SrvfPermEmpty v-else action="查看系统设置" />
  </div>
</template>

<style scoped lang="scss">
.main {
  margin: 24px 24px 0 !important;
}

.settings-form {
  max-width: 560px;
}
</style>
