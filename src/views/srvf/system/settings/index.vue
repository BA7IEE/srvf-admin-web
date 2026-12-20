<script setup lang="ts">
import { onMounted, ref } from "vue";
import ReCol from "@/components/ReCol";
import { useSystemSettings } from "./utils/hook";
import { hasPerms } from "@/utils/auth";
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
  canResetWechat,
  canResetRealname,
  storage,
  sms,
  wechat,
  realname,
  storageModel,
  smsModel,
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

const services = {
  storage: { value: "COS", label: "腾讯云对象存储", legacy: "LOCAL" },
  sms: { value: "TENCENT_SMS", label: "腾讯云短信", legacy: "DEV_STUB" },
  wechat: { value: "WECHAT", label: "微信小程序", legacy: "DEV_STUB" },
  realname: {
    value: "TENCENT_CLOUD",
    label: "腾讯云实名核验",
    legacy: "DEV_STUB"
  }
} as const;

const canEditStorage = hasPerms("storage-setting.update.singleton");
const canEditSms = hasPerms("sms-setting.update.singleton");
const canEditWechat = hasPerms("wechat-setting.update.singleton");
const canEditRealname = hasPerms("realname-setting.update.singleton");

function providerOptions(section: keyof typeof services, current?: string) {
  const { value, label, legacy } = services[section];
  const options: { value: string; label: string }[] = [{ value, label }];
  if (current && current !== value) {
    const originalLabel =
      current !== legacy
        ? `已配置的服务（${current}）`
        : section === "storage"
          ? "本地存储（当前配置）"
          : "模拟服务（当前配置）";
    options.unshift({ value: current, label: originalLabel });
  }
  return options;
}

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
    <h1 class="srvf-page-title mb-2!">系统设置</h1>
    <SrvfPageIntro
      class="mb-3"
      title="服务设置会影响全队。更换服务商前，请先确认对应的账号和凭证。"
    />
    <el-card v-if="anyRead" v-loading="loading" shadow="never">
      <el-tabs v-model="activeTab">
        <!-- 存储 -->
        <el-tab-pane v-if="canReadStorage" label="存储" name="storage">
          <div class="settings-pane">
            <div class="settings-status-bar">
              <div class="settings-status-item">
                <span class="settings-status-label">凭证状态</span>
                <el-tag :type="credentialTag(storage?.credentialStatus)">
                  {{ credentialLabel(storage?.credentialStatus) }}
                </el-tag>
              </div>
              <div class="settings-status-item">
                <span class="settings-status-label">启用状态</span>
                <el-switch
                  v-model="storageModel.enabled"
                  :disabled="!canEditStorage"
                  aria-label="启用"
                />
              </div>
            </div>
            <el-form
              :model="storageModel"
              label-position="top"
              :disabled="!canEditStorage"
              class="settings-form"
            >
              <el-row :gutter="20">
                <re-col :value="12" :xs="24">
                  <el-form-item label="服务商">
                    <el-select
                      v-model="storageModel.providerType"
                      aria-label="服务商"
                      placeholder="请选择服务商"
                      class="w-full!"
                    >
                      <el-option
                        v-for="option in providerOptions(
                          'storage',
                          storage?.providerType
                        )"
                        :key="option.value"
                        :label="option.label"
                        :value="option.value"
                      />
                    </el-select>
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="24">
                  <el-form-item label="存储桶名称">
                    <el-input v-model="storageModel.bucket" />
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="24">
                  <el-form-item label="服务地域">
                    <el-input v-model="storageModel.region" />
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="24">
                  <el-form-item label="环境前缀">
                    <el-input v-model="storageModel.envPrefix" />
                  </el-form-item>
                </re-col>
                <re-col :value="8" :xs="24" :sm="12">
                  <el-form-item label="上传时效（秒）">
                    <el-input-number
                      v-model="storageModel.uploadUrlTtlSeconds"
                      :min="0"
                      controls-position="right"
                      class="w-full!"
                    />
                  </el-form-item>
                </re-col>
                <re-col :value="8" :xs="24" :sm="12">
                  <el-form-item label="下载时效（秒）">
                    <el-input-number
                      v-model="storageModel.downloadUrlTtlSeconds"
                      :min="0"
                      controls-position="right"
                      class="w-full!"
                    />
                  </el-form-item>
                </re-col>
                <re-col :value="8" :xs="24" :sm="12">
                  <el-form-item label="生命周期（天）">
                    <el-input-number
                      v-model="storageModel.lifecycleDays"
                      :min="0"
                      controls-position="right"
                      class="w-full!"
                    />
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="12">
                  <el-form-item label="使用签名链接">
                    <el-switch v-model="storageModel.enableSignedUrl" />
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="12">
                  <el-form-item label="版本控制">
                    <el-switch v-model="storageModel.enableVersioning" />
                  </el-form-item>
                </re-col>
                <re-col>
                  <el-form-item label="备注">
                    <el-input
                      v-model="storageModel.remarks"
                      type="textarea"
                      :rows="2"
                    />
                  </el-form-item>
                </re-col>
              </el-row>
            </el-form>
            <div
              v-if="canEditStorage || canResetStorage"
              class="settings-actions"
            >
              <el-button
                v-if="canEditStorage"
                type="primary"
                :disabled="!storageModel.providerType"
                @click="saveStorage"
              >
                保存
              </el-button>
              <el-button v-if="canResetStorage" @click="openReset('storage')">
                重置凭证
              </el-button>
            </div>
          </div>
        </el-tab-pane>

        <!-- 短信 -->
        <el-tab-pane v-if="canReadSms" label="短信" name="sms">
          <div class="settings-pane">
            <div class="settings-status-bar">
              <div class="settings-status-item">
                <span class="settings-status-label">凭证状态</span>
                <el-tag :type="credentialTag(sms?.credentialStatus)">
                  {{ credentialLabel(sms?.credentialStatus) }}
                </el-tag>
              </div>
              <div class="settings-status-item">
                <span class="settings-status-label">启用状态</span>
                <el-switch
                  v-model="smsModel.enabled"
                  :disabled="!canEditSms"
                  aria-label="启用"
                />
              </div>
            </div>
            <el-form
              :model="smsModel"
              label-position="top"
              :disabled="!canEditSms"
              class="settings-form"
            >
              <el-row :gutter="20">
                <re-col :value="12" :xs="24">
                  <el-form-item label="服务商">
                    <el-select
                      v-model="smsModel.providerType"
                      aria-label="服务商"
                      placeholder="请选择服务商"
                      class="w-full!"
                    >
                      <el-option
                        v-for="option in providerOptions(
                          'sms',
                          sms?.providerType
                        )"
                        :key="option.value"
                        :label="option.label"
                        :value="option.value"
                      />
                    </el-select>
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="24">
                  <el-form-item label="服务地域">
                    <el-input v-model="smsModel.region" />
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="24">
                  <el-form-item label="短信应用 ID">
                    <el-input v-model="smsModel.sdkAppId" />
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="24">
                  <el-form-item label="签名">
                    <el-input v-model="smsModel.signName" />
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="24">
                  <el-form-item label="验证码模板 ID">
                    <el-input v-model="smsModel.templateIdVerifyCode" />
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="24">
                  <el-form-item label="生日模板 ID">
                    <el-input v-model="smsModel.templateIdBirthday" />
                  </el-form-item>
                </re-col>
                <re-col>
                  <el-form-item label="备注">
                    <el-input
                      v-model="smsModel.remarks"
                      type="textarea"
                      :rows="2"
                    />
                  </el-form-item>
                </re-col>
              </el-row>
            </el-form>
            <div v-if="canEditSms || canResetSms" class="settings-actions">
              <el-button
                v-if="canEditSms"
                type="primary"
                :disabled="!smsModel.providerType"
                @click="saveSms"
              >
                保存
              </el-button>
              <el-button v-if="canResetSms" @click="openReset('sms')">
                重置凭证
              </el-button>
            </div>
          </div>
        </el-tab-pane>

        <!-- 微信 -->
        <el-tab-pane v-if="canReadWechat" label="微信" name="wechat">
          <div class="settings-pane">
            <div class="settings-status-bar">
              <div class="settings-status-item">
                <span class="settings-status-label">凭证状态</span>
                <el-tag :type="credentialTag(wechat?.credentialStatus)">
                  {{ credentialLabel(wechat?.credentialStatus) }}
                </el-tag>
              </div>
              <div class="settings-status-item">
                <span class="settings-status-label">启用状态</span>
                <el-switch
                  v-model="wechatModel.enabled"
                  :disabled="!canEditWechat"
                  aria-label="启用"
                />
              </div>
            </div>
            <el-form
              :model="wechatModel"
              label-position="top"
              :disabled="!canEditWechat"
              class="settings-form"
            >
              <el-row :gutter="20">
                <re-col :value="12" :xs="24">
                  <el-form-item label="服务商">
                    <el-select
                      v-model="wechatModel.providerType"
                      aria-label="服务商"
                      placeholder="请选择服务商"
                      class="w-full!"
                    >
                      <el-option
                        v-for="option in providerOptions(
                          'wechat',
                          wechat?.providerType
                        )"
                        :key="option.value"
                        :label="option.label"
                        :value="option.value"
                      />
                    </el-select>
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="24">
                  <el-form-item label="小程序 AppID">
                    <el-input v-model="wechatModel.appId" />
                  </el-form-item>
                </re-col>
                <re-col>
                  <el-form-item label="备注">
                    <el-input
                      v-model="wechatModel.remarks"
                      type="textarea"
                      :rows="2"
                    />
                  </el-form-item>
                </re-col>
              </el-row>
            </el-form>
            <div
              v-if="canEditWechat || canResetWechat"
              class="settings-actions"
            >
              <el-button
                v-if="canEditWechat"
                type="primary"
                :disabled="!wechatModel.providerType"
                @click="saveWechat"
              >
                保存
              </el-button>
              <el-button v-if="canResetWechat" @click="openReset('wechat')">
                重置凭证
              </el-button>
            </div>
          </div>
        </el-tab-pane>

        <!-- 实名核验 -->
        <el-tab-pane v-if="canReadRealname" label="实名核验" name="realname">
          <div class="settings-pane">
            <div class="settings-status-bar">
              <div class="settings-status-item">
                <span class="settings-status-label">凭证状态</span>
                <el-tag :type="credentialTag(realname?.credentialStatus)">
                  {{ credentialLabel(realname?.credentialStatus) }}
                </el-tag>
              </div>
              <div class="settings-status-item">
                <span class="settings-status-label">启用状态</span>
                <el-switch
                  v-model="realnameModel.enabled"
                  :disabled="!canEditRealname"
                  aria-label="启用"
                />
              </div>
            </div>
            <el-form
              :model="realnameModel"
              label-position="top"
              :disabled="!canEditRealname"
              class="settings-form"
            >
              <el-row :gutter="20">
                <re-col :value="12" :xs="24">
                  <el-form-item label="服务商">
                    <el-select
                      v-model="realnameModel.providerType"
                      aria-label="服务商"
                      placeholder="请选择服务商"
                      class="w-full!"
                    >
                      <el-option
                        v-for="option in providerOptions(
                          'realname',
                          realname?.providerType
                        )"
                        :key="option.value"
                        :label="option.label"
                        :value="option.value"
                      />
                    </el-select>
                  </el-form-item>
                </re-col>
                <re-col :value="12" :xs="24">
                  <el-form-item label="服务地域">
                    <el-input v-model="realnameModel.region" />
                  </el-form-item>
                </re-col>
                <re-col>
                  <el-form-item label="备注">
                    <el-input
                      v-model="realnameModel.remarks"
                      type="textarea"
                      :rows="2"
                    />
                  </el-form-item>
                </re-col>
              </el-row>
            </el-form>
            <div
              v-if="canEditRealname || canResetRealname"
              class="settings-actions"
            >
              <el-button
                v-if="canEditRealname"
                type="primary"
                :disabled="!realnameModel.providerType"
                @click="saveRealname"
              >
                保存
              </el-button>
              <el-button v-if="canResetRealname" @click="openReset('realname')">
                重置凭证
              </el-button>
            </div>
          </div>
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

.settings-pane {
  max-width: 820px;
  padding: 4px 10px 0;
}

.settings-status-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 32px;
  align-items: center;
  padding: 10px 16px;
  margin-bottom: 16px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base);
}

.settings-status-item {
  display: inline-flex;
  gap: 10px;
  align-items: center;
}

.settings-status-label {
  font-size: var(--el-font-size-small);
  font-weight: 500;
  color: var(--el-text-color-regular);
}

.settings-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 16px;
  margin-top: 4px;
  border-top: 1px solid var(--el-border-color-lighter);
}
</style>
