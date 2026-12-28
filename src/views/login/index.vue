<script setup lang="ts">
import Motion from "./utils/motion";
import { useRoute, useRouter } from "vue-router";
import { message } from "@/utils/message";
import { loginRules } from "./utils/rule";
import { ref, toRaw, reactive, watch, onMounted, onBeforeUnmount } from "vue";
import {
  exchangeLogin,
  type LoginInput,
  sendLoginSms,
  startWecomLogin,
  WecomBindingRequired
} from "@/api/user";
import {
  phonePattern,
  codePattern,
  loginFeedback
} from "./utils/loginFeedback";
import {
  wecomClient,
  wecomDestination,
  beginWecomLogin,
  takeWecomReturn
} from "./utils/wecomReturn";
import { useNav } from "@/layout/hooks/useNav";
import { useEventListener } from "@vueuse/core";
import type { FormInstance } from "element-plus";
import { useLayout } from "@/layout/hooks/useLayout";
import { useUserStoreHook } from "@/store/modules/user";
import { initRouter, getTopMenu } from "@/router/utils";
import {
  rememberPostLoginTarget,
  resolvePostLoginPath,
  takePostLoginTarget
} from "./utils/pathAfterLogin";
import { bg, avatar, illustration } from "./utils/static";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { useDataThemeChange } from "@/layout/hooks/useDataThemeChange";

import dayIcon from "@/assets/svg/day.svg?component";
import darkIcon from "@/assets/svg/dark.svg?component";
import Phone from "~icons/ri/smartphone-line";
import Wecom from "~icons/ant-design/wechat-work-filled";
import Code from "~icons/ri/message-2-line";
import Lock from "~icons/ri/lock-fill";
import User from "~icons/ri/user-3-fill";
import Tenant from "~icons/ri/home-gear-line";

defineOptions({
  name: "Login"
});

const router = useRouter();
const route = useRoute();
const loginError = ref("");
const ruleFormRef = ref<FormInstance>();

const { initStorage } = useLayout();
initStorage();

const { dataTheme, themeMode, dataThemeChange } = useDataThemeChange();
dataThemeChange(themeMode.value);
const { title } = useNav();
const { VITE_ENABLE_TENANT } = import.meta.env;

const method = ref<"password" | "sms">("password");
const busy = ref<"password" | "sms" | "send" | "wecom" | null>(null);
const smsNote = ref("");
const cooldown = ref(0);
let timer: ReturnType<typeof setInterval> | undefined;
const form = reactive({
  tenant: "",
  username: "",
  password: "",
  phone: "",
  code: ""
});
const client = wecomClient(navigator.userAgent);

watch(method, () => {
  loginError.value = "";
  form.password = "";
  form.code = "";
  ruleFormRef.value?.clearValidate();
});
watch(
  () => form.phone,
  () => {
    form.code = "";
    smsNote.value = "";
    loginError.value = "";
  }
);

function startCooldown() {
  const end = Date.now() + 60_000;
  cooldown.value = 60;
  clearInterval(timer);
  timer = setInterval(() => {
    cooldown.value = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    if (!cooldown.value) clearInterval(timer);
  }, 1000);
}
onBeforeUnmount(() => clearInterval(timer));

async function requestCode() {
  if (busy.value || cooldown.value) return;
  smsNote.value = "";
  loginError.value = "";
  if (!phonePattern.test(form.phone)) {
    await ruleFormRef.value?.validateField("phone").catch(() => undefined);
    return;
  }
  busy.value = "send";
  try {
    const res = await sendLoginSms(form.phone);
    if (res.code !== 0 || !res.data?.expiresInSeconds) throw new Error();
    form.code = "";
    smsNote.value = "如该手机号已绑定可用账号，请留意短信。";
    startCooldown();
  } catch (error) {
    loginError.value = loginFeedback("send", error);
  } finally {
    busy.value = null;
  }
}

async function login(input: LoginInput) {
  try {
    // 只传入交换函数，避免表单原文成为 Pinia action 参数。
    await useUserStoreHook().login(() => exchangeLogin(input));
    await initRouter();
    const next = resolvePostLoginPath(
      router.currentRoute.value.fullPath,
      getTopMenu(true).path,
      takePostLoginTarget(route.query.redirect)
    );
    const failed = await router.push(next);
    if (!failed) message("登录成功", { type: "success" });
  } catch (error) {
    if (input.method === "sms") form.code = "";
    loginError.value =
      error instanceof WecomBindingRequired
        ? "该企业微信尚未绑定。请先在队员端绑定，或使用密码、短信登录。"
        : loginFeedback(input.method, error);
  } finally {
    busy.value = null;
  }
}

async function submit() {
  if (busy.value || !ruleFormRef.value) return;
  busy.value = method.value;
  loginError.value = "";
  const valid = await ruleFormRef.value.validate().catch(() => false);
  if (!valid) {
    busy.value = null;
    return;
  }
  if (method.value === "password") {
    await login({
      method: "password",
      username: form.username,
      password: form.password
    });
  } else {
    await login({ method: "sms", phone: form.phone, code: form.code });
  }
}

async function openWecom() {
  if (busy.value) return;
  busy.value = "wecom";
  loginError.value = "";
  form.password = "";
  form.code = "";
  try {
    const res = await startWecomLogin(client);
    if (res.code !== 0 || !res.data?.authorizeUrl) throw new Error();
    const target = wecomDestination(res.data.authorizeUrl, client);
    if (typeof route.query.redirect === "string")
      rememberPostLoginTarget(route.query.redirect);
    beginWecomLogin();
    window.location.assign(target);
  } catch (error) {
    loginError.value = loginFeedback("wecom", error);
    busy.value = null;
  }
}

useEventListener(window, "pageshow", (event: PageTransitionEvent) => {
  if (event.persisted && busy.value === "wecom") busy.value = null;
});

onMounted(() => {
  const result = takeWecomReturn();
  if (!result) return;
  if (result.kind !== "exchange") {
    loginError.value =
      result.kind === "expired"
        ? "授权已过期或窗口已变更，请重新发起企业微信登录"
        : "企业微信授权未完成，请重新发起登录";
    return;
  }
  busy.value = "wecom";
  void login({ method: "wecom", code: result.code, state: result.state });
});
</script>

<template>
  <div class="login-screen select-none">
    <img :src="bg" class="wave" alt="" />
    <div class="flex-c absolute right-5 top-3">
      <!-- 主题 -->
      <el-switch
        v-model="dataTheme"
        inline-prompt
        :active-icon="dayIcon"
        :inactive-icon="darkIcon"
        @change="dataThemeChange"
      />
    </div>
    <div class="login-container">
      <div class="img">
        <component :is="toRaw(illustration)" />
      </div>
      <div class="login-box">
        <div class="login-form">
          <avatar class="avatar" />
          <Motion>
            <h2 class="outline-hidden">{{ title }}</h2>
          </Motion>

          <el-segmented
            v-model="method"
            class="login-methods"
            :disabled="!!busy"
            size="large"
            aria-label="登录方式"
            :options="[
              { label: '密码登录', value: 'password' },
              { label: '短信登录', value: 'sms' }
            ]"
          />
          <el-form
            ref="ruleFormRef"
            :model="form"
            :rules="loginRules"
            size="large"
            :disabled="!!busy"
            @submit.prevent="submit"
          >
            <el-form-item
              v-if="VITE_ENABLE_TENANT === 'true'"
              :rules="[
                { required: true, message: '请输入租户名', trigger: 'blur' }
              ]"
              prop="tenant"
            >
              <el-input
                v-model="form.tenant"
                clearable
                placeholder="租户名"
                :prefix-icon="useRenderIcon(Tenant)"
              />
            </el-form-item>
            <template v-if="method === 'password'">
              <el-form-item
                prop="username"
                :rules="[
                  { required: true, message: '请输入账号', trigger: 'blur' }
                ]"
              >
                <el-input
                  v-model="form.username"
                  clearable
                  placeholder="账号"
                  aria-label="账号"
                  autocomplete="username"
                  :prefix-icon="useRenderIcon(User)"
                />
              </el-form-item>
              <el-form-item prop="password">
                <el-input
                  v-model="form.password"
                  type="password"
                  clearable
                  show-password
                  autocomplete="current-password"
                  placeholder="密码"
                  aria-label="密码"
                  :prefix-icon="useRenderIcon(Lock)"
                />
              </el-form-item>
            </template>
            <template v-else>
              <el-form-item
                prop="phone"
                :rules="[
                  {
                    required: true,
                    pattern: phonePattern,
                    message: '请输入正确的 11 位手机号',
                    trigger: 'blur'
                  }
                ]"
              >
                <el-input
                  v-model.trim="form.phone"
                  type="tel"
                  inputmode="numeric"
                  autocomplete="tel-national"
                  maxlength="11"
                  clearable
                  placeholder="登录手机号"
                  aria-label="登录手机号"
                  :prefix-icon="useRenderIcon(Phone)"
                />
              </el-form-item>
              <el-form-item
                prop="code"
                :rules="[
                  {
                    required: true,
                    pattern: codePattern,
                    message: '请输入 6 位验证码',
                    trigger: 'blur'
                  }
                ]"
              >
                <div class="sms-row">
                  <el-input
                    v-model.trim="form.code"
                    inputmode="numeric"
                    maxlength="6"
                    autocomplete="one-time-code"
                    aria-label="短信验证码"
                    placeholder="6 位验证码"
                    :prefix-icon="useRenderIcon(Code)"
                  />
                  <el-button
                    native-type="button"
                    :loading="busy === 'send'"
                    :disabled="!!cooldown || !!busy"
                    @click="requestCode"
                  >
                    {{ cooldown ? cooldown + " 秒后重发" : "获取验证码" }}
                  </el-button>
                </div>
              </el-form-item>
            </template>
            <p
              v-if="loginError"
              class="login-feedback login-error"
              role="alert"
            >
              {{ loginError }}
            </p>
            <p
              v-else-if="method === 'sms' && smsNote"
              class="login-feedback"
              role="status"
            >
              {{ smsNote }}
            </p>
            <el-button
              class="w-full"
              size="large"
              type="primary"
              native-type="submit"
              :loading="busy === method"
              :disabled="!!busy"
              >登录</el-button
            >
          </el-form>
          <el-divider>其他登录方式</el-divider>
          <el-button
            class="w-full"
            size="large"
            :icon="useRenderIcon(Wecom)"
            :loading="busy === 'wecom'"
            :disabled="!!busy"
            @click="openWecom"
            >{{
              client === "srvf-admin-web" ? "企业微信扫码登录" : "企业微信登录"
            }}</el-button
          >
        </div>
      </div>
    </div>
    <footer>
      <span>Copyright © 2008-2026 SRVF. All Rights Reserved.</span>
      <span>技术支持：23074 邓旺</span>
    </footer>
  </div>
</template>

<style scoped>
@import url("@/style/login.css");

.login-screen {
  position: relative;
  height: 100vh;
  height: 100dvh;
  overflow-y: auto;
}

.login-container {
  height: auto;
  min-height: calc(100% - 54px);
  padding: 52px 28px 28px;
}

.login-form {
  max-width: 100%;
}

.login-form .avatar {
  max-width: 100%;
}

.login-form h2 {
  margin: 10px 0 22px;
  font-family: inherit;
  font-size: 24px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--el-text-color-primary);
}

.login-methods {
  width: 100%;
  margin-bottom: 22px;
}

.sms-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  width: 100%;
}

.login-feedback {
  margin: 0 0 12px;
  font-size: 14px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
  text-align: left;
}

.login-error {
  color: var(--el-color-danger);
}

footer {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
  justify-content: center;
  padding: 8px 20px 18px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
  text-align: center;
}

@media (width > 968px) {
  footer {
    margin-left: 50%;
  }
}

@media (width <= 420px) {
  .login-container {
    padding-right: 18px;
    padding-left: 18px;
  }

  .login-form {
    width: 100%;
  }
}

@media (height <= 640px) {
  .login-form .avatar {
    height: 52px;
  }

  .login-form h2 {
    margin: 4px 0 14px;
    font-size: 22px;
  }
}
</style>
