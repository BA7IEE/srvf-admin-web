import { bizErrorMessage } from "@/api/srvf-error";
import { computed, h, ref } from "vue";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import ResetForm, { type ResetFormModel } from "../reset-form.vue";
import {
  getStorageSettings,
  updateStorageSettings,
  resetStorageCredentials,
  getSmsSettings,
  updateSmsSettings,
  resetSmsCredentials,
  getWechatSettings,
  updateWechatSettings,
  resetWechatCredentials,
  getRealnameSettings,
  updateRealnameSettings,
  resetRealnameCredentials,
  type StorageSettings,
  type SmsSettings,
  type SmsProviderType,
  type UpdateSmsSettingsBody,
  type WechatSettings,
  type RealnameSettings
} from "@/api/srvf-system-settings";

type StorageModel = {
  providerType: string;
  enabled: boolean;
  bucket: string;
  region: string;
  envPrefix: string;
  uploadUrlTtlSeconds: number;
  downloadUrlTtlSeconds: number;
  lifecycleDays: number;
  enableSignedUrl: boolean;
  enableVersioning: boolean;
  remarks: string;
};
function toSmsDraft(saved: SmsSettings | null) {
  return {
    providerType: saved?.providerType ?? ("" as const),
    enabled: saved?.enabled ?? false,
    sdkAppId: saved?.sdkAppId ?? "",
    signName: saved?.signName ?? "",
    region: saved?.region ?? "",
    templateIdVerifyCode: saved?.templateIdVerifyCode ?? "",
    templateIdBirthday: saved?.templateIdBirthday ?? "",
    templateIdNotification: saved?.templateIdNotification ?? "",
    remarks: saved?.remarks ?? ""
  };
}
type WechatModel = {
  providerType: string;
  enabled: boolean;
  appId: string;
  remarks: string;
};
type RealnameModel = {
  providerType: string;
  enabled: boolean;
  region: string;
  remarks: string;
};

export function useSystemSettings() {
  const formRef = ref();

  // 读权限(确认码:*-setting.read.singleton);重置凭证仅 SUPER_ADMIN(*-setting.reset.credentials,码不绑 ops-admin)
  const canReadStorage = hasPerms("storage-setting.read.singleton");
  const canReadSms = hasPerms("sms-setting.read.singleton");
  const canReadWechat = hasPerms("wechat-setting.read.singleton");
  const canReadRealname = hasPerms("realname-setting.read.singleton");
  const canResetStorage = hasPerms("storage-setting.reset.credentials");
  const canUpdateSms = hasPerms("sms-setting.update.singleton");
  const canResetSms = hasPerms("sms-setting.reset.credentials");
  const canResetWechat = hasPerms("wechat-setting.reset.credentials");
  const canResetRealname = hasPerms("realname-setting.reset.credentials");

  const loading = ref(false);
  const storage = ref<StorageSettings | null>(null);
  const sms = ref<SmsSettings | null>(null);
  const wechat = ref<WechatSettings | null>(null);
  const realname = ref<RealnameSettings | null>(null);

  const storageModel = ref<StorageModel>({
    providerType: "",
    enabled: false,
    bucket: "",
    region: "",
    envPrefix: "",
    uploadUrlTtlSeconds: 0,
    downloadUrlTtlSeconds: 0,
    lifecycleDays: 0,
    enableSignedUrl: false,
    enableVersioning: false,
    remarks: ""
  });
  const smsModel = ref(toSmsDraft(null));
  const smsReady = ref(false);
  const smsBusy = ref(false);
  const smsProviderChanged = computed(
    () =>
      !!smsModel.value.providerType &&
      smsModel.value.providerType !== sms.value?.providerType
  );
  const smsSwitchClearsCredentials = computed(
    () =>
      smsProviderChanged.value &&
      !!sms.value &&
      (sms.value.providerType === "ALIYUN_SMS" ||
        smsModel.value.providerType === "ALIYUN_SMS")
  );
  const wechatModel = ref<WechatModel>({
    providerType: "",
    enabled: false,
    appId: "",
    remarks: ""
  });
  const realnameModel = ref<RealnameModel>({
    providerType: "",
    enabled: false,
    region: "",
    remarks: ""
  });

  function discardSmsDraft() {
    smsModel.value = toSmsDraft(sms.value);
  }

  function selectSmsProvider(provider: SmsProviderType) {
    if (!smsReady.value || !canUpdateSms || smsBusy.value || sms.value?.enabled)
      return;
    discardSmsDraft();
    smsModel.value.providerType = provider;
  }

  async function readSms() {
    const { code, data, message: detail } = await getSmsSettings();
    if (code !== 0) throw { response: { data: { code, message: detail } } };
    return data;
  }

  async function reloadSms(preserveDraft = false) {
    smsReady.value = false;
    try {
      const current = await readSms();
      const currentDraft = toSmsDraft(current);
      const savedConfigChanged =
        JSON.stringify(currentDraft) !== JSON.stringify(toSmsDraft(sms.value));
      if (!preserveDraft || savedConfigChanged) {
        smsModel.value = currentDraft;
      }
      if (preserveDraft && savedConfigChanged) {
        message("短信配置已在别处更新，已重新读取，请核对后再操作", {
          type: "warning"
        });
      }
      sms.value = current;
      smsReady.value = true;
    } catch (error) {
      message(bizErrorMessage(error, "无法读取短信配置，请重新读取"), {
        type: "error"
      });
    }
  }

  async function smsSnapshotIsCurrent() {
    const current = await readSms();
    const saved = sms.value;
    if (
      current?.id === saved?.id &&
      current?.providerType === saved?.providerType &&
      current?.updatedAt === saved?.updatedAt
    )
      return true;

    sms.value = current;
    discardSmsDraft();
    message("短信配置已在别处更新，已重新读取，请核对后再操作", {
      type: "warning"
    });
    return false;
  }

  async function loadAll() {
    loading.value = true;
    try {
      if (canReadSms) await reloadSms();
      if (canReadStorage) {
        const { code, data } = await getStorageSettings();
        if (code === 0 && data) {
          storage.value = data;
          storageModel.value = {
            providerType: data.providerType,
            enabled: data.enabled,
            bucket: data.bucket ?? "",
            region: data.region ?? "",
            envPrefix: data.envPrefix ?? "",
            uploadUrlTtlSeconds: data.uploadUrlTtlSeconds,
            downloadUrlTtlSeconds: data.downloadUrlTtlSeconds,
            lifecycleDays: data.lifecycleDays,
            enableSignedUrl: data.enableSignedUrl,
            enableVersioning: data.enableVersioning,
            remarks: data.remarks ?? ""
          };
        }
      }
      if (canReadWechat) {
        const { code, data } = await getWechatSettings();
        if (code === 0 && data) {
          wechat.value = data;
          wechatModel.value = {
            providerType: data.providerType,
            enabled: data.enabled,
            appId: data.appId ?? "",
            remarks: data.remarks ?? ""
          };
        }
      }
      if (canReadRealname) {
        const { code, data } = await getRealnameSettings();
        if (code === 0 && data) {
          realname.value = data;
          realnameModel.value = {
            providerType: data.providerType,
            enabled: data.enabled,
            region: data.region ?? "",
            remarks: data.remarks ?? ""
          };
        }
      }
    } catch (error: any) {
      message(bizErrorMessage(error, "加载系统设置失败"), {
        type: "error"
      });
    } finally {
      loading.value = false;
    }
  }

  async function saveStorage() {
    try {
      const { code, data } = await updateStorageSettings(storageModel.value);
      if (code === 0) {
        storage.value = data;
        message("存储设置已保存", { type: "success" });
      }
    } catch (error: any) {
      message(bizErrorMessage(error, "保存失败"), { type: "error" });
    }
  }
  async function saveSms() {
    if (!canUpdateSms || !smsReady.value || smsBusy.value) return;
    const draft = smsModel.value;
    const saved = sms.value;
    const { providerType, enabled, signName, templateIdVerifyCode, remarks } =
      draft;
    if (!providerType) return;

    let body: UpdateSmsSettingsBody;
    if (smsProviderChanged.value) {
      if (saved?.enabled) {
        message("请先关闭并保存当前短信通道，再切换供应商", {
          type: "warning"
        });
        return;
      }
      body = { providerType, enabled: false };
    } else if (providerType === "ALIYUN_SMS") {
      if (enabled && !saved?.enabled) {
        if (
          saved?.credentialStatus !== "configured" ||
          !saved.signName?.trim() ||
          !saved.templateIdVerifyCode?.trim() ||
          signName !== saved.signName ||
          templateIdVerifyCode !== saved.templateIdVerifyCode ||
          remarks !== (saved.remarks ?? "")
        ) {
          message("请先保存签名和验证码模板并录入有效凭证，再单独启用", {
            type: "warning"
          });
          return;
        }
        body = { enabled };
      } else {
        body = { enabled, signName, templateIdVerifyCode, remarks };
      }
    } else {
      body = {
        enabled,
        signName,
        templateIdVerifyCode,
        remarks,
        sdkAppId: draft.sdkAppId,
        region: draft.region,
        templateIdBirthday: draft.templateIdBirthday,
        ...(providerType === "TENCENT_SMS" &&
          draft.templateIdNotification !==
            (saved?.templateIdNotification ?? "") && {
            templateIdNotification: draft.templateIdNotification
          })
      };
    }

    smsBusy.value = true;
    try {
      if (!(await smsSnapshotIsCurrent())) return;
      const { code, message: detail } = await updateSmsSettings(body);
      if (code !== 0) throw { response: { data: { code, message: detail } } };
      await reloadSms();
      if (smsReady.value) message("短信设置已保存", { type: "success" });
      else
        message("保存请求已成功，但未能确认当前配置，请重新读取", {
          type: "warning"
        });
    } catch (error) {
      message(bizErrorMessage(error, "保存短信设置失败"), { type: "error" });
    } finally {
      smsBusy.value = false;
    }
  }

  async function saveSmsCredentials(cur: ResetFormModel, aliyun: boolean) {
    if (
      !canResetSms ||
      !smsReady.value ||
      smsBusy.value ||
      smsProviderChanged.value
    ) {
      return false;
    }

    smsBusy.value = true;
    try {
      if (!(await smsSnapshotIsCurrent())) return false;
      const { code } = await resetSmsCredentials({
        secretId: cur.secretId,
        secretKey: cur.secretKey,
        ...(aliyun && { providerType: "ALIYUN_SMS" })
      });
      if (code !== 0) throw { response: { data: { code } } };
      await reloadSms(true);
      if (smsReady.value) message("凭证已重置", { type: "success" });
      else
        message("凭证重置请求已成功，但未能确认当前状态，请重新读取", {
          type: "warning"
        });
      return true;
    } catch (error) {
      const code = (error as { response?: { data?: { code?: number } } })
        ?.response?.data?.code;
      // 不展示凭证端点的原始错误消息，避免服务端回显输入。
      message(
        code === 30100
          ? "您没有重置短信凭证的权限"
          : "重置短信凭证失败，请核对已保存的供应商和凭证后重试",
        { type: "error" }
      );
      return false;
    } finally {
      cur.secretId = "";
      cur.secretKey = "";
      smsBusy.value = false;
    }
  }
  async function saveWechat() {
    try {
      const { code, data } = await updateWechatSettings(wechatModel.value);
      if (code === 0) {
        wechat.value = data;
        message("微信设置已保存", { type: "success" });
      }
    } catch (error: any) {
      message(bizErrorMessage(error, "保存失败"), { type: "error" });
    }
  }
  async function saveRealname() {
    try {
      const { code, data } = await updateRealnameSettings(realnameModel.value);
      if (code === 0) {
        realname.value = data;
        message("实名核验设置已保存", { type: "success" });
      }
    } catch (error: any) {
      message(bizErrorMessage(error, "保存失败"), { type: "error" });
    }
  }

  /** 重置凭证(仅 SUPER_ADMIN)；cloud=secretId/secretKey,wechat=appSecret */
  function openReset(kind: "storage" | "sms" | "wechat" | "realname") {
    if (
      kind === "sms" &&
      (!canResetSms ||
        !smsReady.value ||
        smsBusy.value ||
        smsProviderChanged.value)
    )
      return;
    const smsProvider = sms.value?.providerType;
    const aliyun = kind === "sms" && smsProvider === "ALIYUN_SMS";
    const mode = kind === "wechat" ? "wechat" : aliyun ? "aliyun" : "cloud";
    addDialog({
      title: `重置${{ storage: "存储", sms: "短信", wechat: "微信", realname: "实名核验" }[kind]}凭证`,
      width: "40%",
      draggable: true,
      closeOnClickModal: false,
      ...(kind === "sms" && {
        showClose: false,
        closeOnPressEscape: false,
        beforeCancel: (done: () => void) => {
          if (!smsBusy.value) done();
        }
      }),
      sureBtnLoading: true,
      props: {
        formInline: {
          secretId: "",
          secretKey: "",
          appSecret: ""
        } as ResetFormModel,
        mode
      },
      contentRenderer: () => h(ResetForm, { ref: formRef }),
      closeCallBack: ({ options }) => {
        if (kind === "sms") {
          const cur = options.props.formInline as ResetFormModel;
          cur.secretId = "";
          cur.secretKey = "";
        }
      },
      beforeSure: (done, { options, closeLoading }) => {
        const cur = options.props.formInline as ResetFormModel;
        formRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          if (kind === "sms") {
            if (smsProvider !== sms.value?.providerType) {
              message("已保存的供应商已变更，请重新打开凭证弹窗", {
                type: "warning"
              });
              done();
            } else if (await saveSmsCredentials(cur, aliyun)) {
              done();
            } else if (smsProvider !== sms.value?.providerType) {
              done();
            } else {
              closeLoading();
            }
            return;
          }
          try {
            if (kind === "wechat") {
              await resetWechatCredentials({ appSecret: cur.appSecret });
            } else {
              const body = { secretId: cur.secretId, secretKey: cur.secretKey };
              if (kind === "storage") await resetStorageCredentials(body);
              else await resetRealnameCredentials(body);
            }
            message("凭证已重置", { type: "success" });
            done();
            loadAll();
          } catch (error: any) {
            message(bizErrorMessage(error, "重置失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    });
  }

  return {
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
  };
}
