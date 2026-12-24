<script setup lang="ts">
import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  shallowRef,
  watch
} from "vue";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  phoneChange,
  type MemberPhoneChangeDto,
  type MemberPhoneReviewResponseDto
} from "@/api/srvf-member-phone";
import { hasPerms, recentSessionEpoch } from "@/utils/auth";
import { message } from "@/utils/message";

const props = defineProps<{ memberId: string; userId: string }>();
const emit = defineEmits<{ updated: [] }>();
const state = shallowRef<MemberPhoneReviewResponseDto>();
const pending = shallowRef<MemberPhoneChangeDto>();
const visible = ref(false);
const busy = ref(false);
const uncertain = ref(false);
const done = ref(false);
const notice = ref("");
const passwordInvalidated = ref(false);
const session = recentSessionEpoch.value;
let active = true;
let generation = 0;
// 只在本页记住回读所需的操作号和风险标记，关闭弹窗即清除号码和凭据。
let unresolved: { operationKey?: string; suspected: boolean } | undefined;
function live(version: number) {
  return (
    active && generation === version && session === recentSessionEpoch.value
  );
}
const memberNo = ref("");
const phone = ref("");
const password = ref("");
const reason = ref<MemberPhoneChangeDto["reason"]>("NORMAL");
const identity = ref<MemberPhoneChangeDto["identityCheck"]>();
const reviewed = ref(false);
const reasons = {
  NORMAL: "本人正常换号",
  LOST: "原号遗失或停用",
  SUSPECTED: "疑似错绑或他人登录"
};
const checks = {
  ORIGINAL_DOCUMENT: "当面核对本人有效证件原件",
  TEAM_ID_AND_WITNESS: "当面核对队员证并由知情人见证"
};
const mustIsolate = computed(
  () => reason.value === "SUSPECTED" && !state.value?.isolated
);
const ready = computed(
  () =>
    memberNo.value.trim() === state.value?.memberNo &&
    password.value.length > 0 &&
    (mustIsolate.value ||
      (/^1[3-9]\d{9}$/.test(phone.value) && identity.value && reviewed.value))
);
const newMasked = computed(() =>
  pending.value?.phone.replace(/^(\d{3})\d{4}(\d{4})$/, "$1****$2")
);
const verified = computed(
  () => !!pending.value && state.value?.verification === "VERIFIED"
);
const statusText = computed(() => {
  if (uncertain.value) return "结果待核对";
  if (done.value) return "已完成换号";
  if (verified.value) return "队员本人已核验";
  if (pending.value) return "等待队员本人核验";
  return state.value?.isolated
    ? "已隔离，账号停用中"
    : state.value?.disabled
      ? "账号已停用"
      : "账号正常";
});

function clearForm() {
  password.value = phone.value = memberNo.value = notice.value = "";
  passwordInvalidated.value =
    reviewed.value =
    uncertain.value =
    done.value =
      false;
  pending.value = identity.value = undefined;
  reason.value = state.value?.disabled ? "SUSPECTED" : "NORMAL";
}
function closed() {
  if (visible.value) return;
  if (uncertain.value) {
    unresolved = {
      operationKey: pending.value?.operationKey,
      suspected: pending.value?.reason === "SUSPECTED"
    };
  }
  clearForm();
}
function reset() {
  generation++;
  answer(false);
  unresolved = undefined;
  visible.value = busy.value = false;
  state.value = undefined;
  clearForm();
}
function leave() {
  active = false;
  reset();
}
watch(recentSessionEpoch, leave, { flush: "sync" });
watch(
  [() => props.memberId, () => props.userId],
  () => {
    reset();
    if (active) void initialize();
  },
  { flush: "sync" }
);
onBeforeUnmount(leave);
onDeactivated(leave);
onActivated(() => {
  if (!active && session === recentSessionEpoch.value) {
    active = true;
    void initialize();
  }
});

function failure(error: unknown, fallback: string) {
  const response = (
    error as { response?: { status?: number; data?: { code?: number } } }
  )?.response;
  if (response?.data?.code === 24002)
    return "此号码已被占用，可能关联历史账号。请核对后另行处理，不能抢占。";
  return bizErrorMessage(error, fallback);
}

function forgetWhenDenied(error: unknown) {
  const status = (error as { response?: { status?: number } })?.response
    ?.status;
  if (status === 401 || status === 403 || status === 404 || status === 409) {
    reset();
    return true;
  }
  return false;
}

async function read() {
  const version = generation;
  if (!live(version)) throw new Error("已离开页面");
  const { data } = await phoneChange
    .review(props.memberId, {
      operationKey: pending.value?.operationKey ?? unresolved?.operationKey
    })
    .catch((error: unknown) => {
      if (!live(version)) throw error;
      const opened = visible.value;
      if (forgetWhenDenied(error) && opened)
        message(failure(error, "当前账号已不可操作，请刷新队员详情"), {
          type: "error"
        });
      throw error;
    });
  if (!live(version)) throw new Error("页面已切换");
  if (data.userId !== props.userId) {
    reset();
    throw new Error("关联账号已变化");
  }
  return data;
}

async function open() {
  const version = generation;
  if (!live(version) || busy.value) return;
  busy.value = true;
  clearForm();
  try {
    await refresh();
    if (live(version) && state.value) visible.value = true;
  } catch (error) {
    if (active && session === recentSessionEpoch.value)
      message(failure(error, "无法核对账号，请刷新队员详情"), {
        type: "error"
      });
  } finally {
    if (live(version)) busy.value = false;
  }
}

async function initialize() {
  const version = generation;
  try {
    const current = await read();
    if (live(version)) state.value = current;
  } catch {
    // 只有服务端已确认是本人以外的普通队员账号，才展示操作。
    if (live(version)) state.value = undefined;
  }
}
onMounted(initialize);

async function refresh() {
  const version = generation;
  const current = await read();
  if (!live(version)) return;
  const wasUncertain = uncertain.value || !!unresolved;
  const previous = unresolved;
  unresolved = undefined;
  state.value = current;
  uncertain.value = false;
  notice.value = "";
  if (current.verification === "APPLIED") {
    const suspected =
      pending.value?.reason === "SUSPECTED" || previous?.suspected;
    clearForm();
    passwordInvalidated.value = !!suspected;
    done.value = true;
    emit("updated");
    return;
  }
  if (!pending.value) {
    clearForm();
    if (wasUncertain) {
      if (previous?.operationKey)
        notice.value = "未查到上次操作已完成，请先核对当前绑定和操作记录。";
      emit("updated");
    }
  } else if (
    current.expectedVersion !== pending.value.expectedVersion ||
    current.verification === "INVALID" ||
    current.verification === "NONE"
  ) {
    clearForm();
    notice.value =
      "本次核验已失效或账号有变动。请核对当前绑定和操作记录，再决定是否重新发起。";
  }
}

// 密码错误和操作者被降级都可能返回 10008。先清除证明，重新向服务端核实操作权。
async function checkAccess(error: unknown): Promise<never> {
  const version = generation;
  clearForm();
  try {
    await refresh();
  } catch {
    if (live(version)) {
      reset();
      message("无法核实当前操作权限，请刷新后重试", { type: "error" });
    }
  }
  throw error;
}

async function run(action: () => Promise<void>) {
  const version = generation;
  if (!live(version) || !visible.value || busy.value) return;
  busy.value = true;
  notice.value = "";
  try {
    await action();
  } catch (error) {
    if (live(version)) notice.value = failure(error, "暂时无法完成操作");
  } finally {
    if (live(version)) {
      password.value = "";
      busy.value = false;
    }
  }
}

// 写请求结果未知时只回读。未取得明确状态前不再开放任何写动作。
async function write(action: () => Promise<unknown>) {
  const version = generation;
  if (!live(version) || !visible.value) return;
  try {
    await action();
    if (!live(version)) return;
  } catch (error) {
    if (!live(version)) return;
    const status = (error as { response?: { status?: number } })?.response
      ?.status;
    if (status && status >= 400 && status < 500) {
      if (!verified.value) pending.value = undefined;
      if (
        (error as { response?: { data?: { code?: number } } }).response?.data
          ?.code === 10008
      ) {
        return checkAccess(error);
      } else if (status === 401 || status === 403 || status === 404) {
        forgetWhenDenied(error);
        message(failure(error, "已失去操作权限"), { type: "error" });
      } else if (status === 409 || verified.value) {
        try {
          await refresh();
        } catch {
          if (live(version)) uncertain.value = true;
        }
      }
      throw error;
    }
    uncertain.value = true;
    notice.value = "未收到明确回执，请先查询当前状态，勿重复提交。";
    return;
  }
  uncertain.value = true;
  await refresh();
}

// 确认框隶属于当前账号组件。离页、换人和退出登录会同时取消尚未答复的确认。
const confirmation = shallowRef<{
  text: string;
  title: string;
  resolve: (value: boolean) => void;
}>();
function confirm(text: string, title: string) {
  return new Promise<boolean>(resolve => {
    confirmation.value = { text, title, resolve };
  });
}
function answer(ok: boolean) {
  const item = confirmation.value;
  confirmation.value = undefined;
  item?.resolve(ok);
}

function begin() {
  const current = state.value;
  if (
    !current ||
    !ready.value ||
    uncertain.value ||
    pending.value ||
    done.value
  )
    return;
  void run(async () => {
    if (
      mustIsolate.value &&
      !(await confirm(
        `立即停用 ${current.realName}（${current.memberNo}）的账号并撤销旧登录。换号前无法重新启用。`,
        "停用并隔离"
      ))
    )
      return;
    if (!visible.value || current !== state.value) return;
    const version = generation;
    const { data } = await phoneChange
      .stepUp(password.value)
      .catch((error: unknown) => {
        if (live(version)) {
          const response = (
            error as { response?: { data?: { code?: number } } }
          )?.response;
          if (response?.data?.code === 10008) return checkAccess(error);
          if (forgetWhenDenied(error))
            message(failure(error, "已失去操作权限"), { type: "error" });
        }
        throw error;
      });
    if (!live(version) || !visible.value || current !== state.value) return;
    password.value = "";
    const evidence = {
      expectedVersion: current.expectedVersion,
      stepUpToken: data.stepUpToken,
      memberNo: memberNo.value.trim()
    };
    if (mustIsolate.value) {
      await write(() => phoneChange.isolate(props.memberId, evidence));
      return;
    }
    if (!identity.value) return;
    const body: MemberPhoneChangeDto = {
      ...evidence,
      operationKey: crypto.randomUUID(),
      phone: phone.value,
      reason: reason.value,
      identityCheck: identity.value,
      accessReviewed: reviewed.value
    };
    pending.value = body;
    await write(() => phoneChange.request(props.memberId, body));
  });
}

function submit() {
  const current = state.value;
  const body = pending.value;
  if (!current || !body || !verified.value || uncertain.value || done.value)
    return;
  void run(async () => {
    const warning = current.disabled
      ? "将使旧密码失效，账号仍保持停用。"
      : "原账号与授权保留。";
    if (
      !(await confirm(
        `将 ${current.realName}（${current.memberNo}）的登录手机号从 ${current.maskedPhone} 改为 ${newMasked.value}。旧登录立即失效。${warning}档案联系电话不变。`,
        "确认换号"
      )) ||
      !visible.value ||
      pending.value !== body
    )
      return;
    await write(() => phoneChange.confirm(props.memberId, body));
  });
}

function removeBinding(type: "wechat" | "wecom") {
  const original = state.value;
  if (
    !original?.isolated ||
    !original.isolationVersion ||
    pending.value ||
    uncertain.value ||
    !hasPerms(`user.${type}.clear`)
  )
    return;
  const label = type === "wechat" ? "微信" : "企业微信";
  void run(async () => {
    if (
      !(await confirm(
        `单独解除此账号的${label}绑定，原身份不能再登录。仅在查明归属有误时执行，恢复须由本人重新绑定。`,
        `解除${label}绑定`
      ))
    )
      return;
    if (!visible.value || state.value !== original) return;
    const current = await read();
    if (!visible.value || state.value !== original) return;
    if (
      !current.isolated ||
      !current.isolationVersion ||
      current.isolationVersion !== original.isolationVersion ||
      current.expectedVersion !== state.value?.expectedVersion
    ) {
      state.value = current;
      clearForm();
      notice.value = "账号已变化，请重新核对。";
      return;
    }
    const condition = { isolationVersion: current.isolationVersion };
    await write(() =>
      type === "wechat"
        ? phoneChange.clearWechat(current.userId, condition)
        : phoneChange.clearWecom(current.userId, condition)
    );
  });
}
</script>

<template>
  <el-button
    v-if="state"
    type="primary"
    :loading="busy && !visible"
    @click="open"
  >
    更换登录手机号
  </el-button>
  <el-dialog
    v-if="state"
    v-model="visible"
    title="更换登录手机号"
    width="min(620px, 94vw)"
    align-center
    append-to-body
    destroy-on-close
    :close-on-click-modal="false"
    :close-on-press-escape="!busy"
    :show-close="!busy"
    @closed="closed"
  >
    <div class="phone-change">
      <div class="heading">
        <strong>{{ state.realName }} · {{ state.memberNo }}</strong>
        <el-tag :type="uncertain || state.disabled ? 'warning' : 'success'">{{
          statusText
        }}</el-tag>
      </div>
      <el-descriptions :column="2" border size="small">
        <el-descriptions-item
          :label="uncertain ? '上次读取的号码' : '当前登录号'"
          >{{ state.maskedPhone }}</el-descriptions-item
        >
        <el-descriptions-item label="新登录号">{{
          newMasked || (done ? "已更新" : "待核验")
        }}</el-descriptions-item>
        <el-descriptions-item label="微信">
          {{ state.wechatMasked || "未绑定" }}
          <el-button
            v-if="
              state.isolated &&
              state.wechatBound &&
              !pending &&
              hasPerms('user.wechat.clear')
            "
            type="danger"
            link
            :disabled="busy || uncertain"
            @click="removeBinding('wechat')"
            >单独解除</el-button
          >
        </el-descriptions-item>
        <el-descriptions-item label="企业微信">
          {{ state.wecomMasked || "未绑定" }}
          <div v-if="state.wecomBoundAt">
            绑定于
            {{ new Date(state.wecomBoundAt).toLocaleDateString("zh-CN") }}
          </div>
          <el-button
            v-if="
              state.isolated &&
              state.wecomBound &&
              !pending &&
              hasPerms('user.wecom.clear')
            "
            type="danger"
            link
            :disabled="busy || uncertain"
            @click="removeBinding('wecom')"
            >单独解除</el-button
          >
        </el-descriptions-item>
        <el-descriptions-item label="有效角色" :span="2">{{
          state.roleNames.join("、") || "暂无"
        }}</el-descriptions-item>
      </el-descriptions>

      <el-alert
        v-if="done"
        :type="state.disabled ? 'warning' : 'success'"
        :closable="false"
        show-icon
        :title="
          (passwordInvalidated ? '本次换号已使旧密码失效。' : '') +
          (state.disabled
            ? '换号已完成，账号仍停用。请复核身份、授权和第三方绑定，确认安全后另行启用。'
            : '原账号、任职与授权均已保留。旧登录已失效，请用新号码重新登录。')
        "
      />
      <template v-else-if="pending">
        <el-descriptions :column="1" size="small">
          <el-descriptions-item label="换号原因">{{
            reasons[pending.reason]
          }}</el-descriptions-item>
          <el-descriptions-item label="身份核实">{{
            checks[pending.identityCheck]
          }}</el-descriptions-item>
          <el-descriptions-item label="号码归属"
            >本人在手机端验证短信</el-descriptions-item
          >
        </el-descriptions>
        <el-alert
          v-if="!uncertain"
          :type="verified ? 'success' : 'info'"
          :closable="false"
          show-icon
          :title="
            verified
              ? '新号码已由队员本人核验，请复核后确认换号。'
              : '请队员打开手机端登录页或账号页，点「核验管理员协助换号」，由本人输入验证码。'
          "
          description="切勿代收验证码。请在管理员二次验证后 5 分钟内完成，关闭后需重新发起。"
        />
      </template>
      <el-form
        v-else-if="!uncertain"
        :disabled="busy"
        label-width="108px"
        label-position="left"
        @submit.prevent="begin"
      >
        <el-form-item label="换号原因">
          <el-select
            v-model="reason"
            :disabled="state.disabled"
            @change="reviewed = false"
          >
            <el-option
              v-for="(label, value) in reasons"
              :key="value"
              :label="label"
              :value="value"
            />
          </el-select>
        </el-form-item>
        <el-alert
          v-if="mustIsolate || state.isolated"
          type="warning"
          :closable="false"
          show-icon
          :title="
            mustIsolate
              ? '先停用并隔离，阻断旧登录，再逐项核查。'
              : '请核实原密码是否可能泄露，切勿索要队员密码或验证码。与本人或企微管理员核对身份和授权，归属不明时保持隔离，确认错绑再单独解除。换号后原密码失效，账号仍停用。'
          "
        />
        <el-alert
          v-else
          type="info"
          :closable="false"
          show-icon
          title="如可自助，请队员在手机端「账号」换绑。疑似他人登录或绑定归属不明时，改选「疑似错绑或他人登录」。"
        />
        <el-form-item label="队员编号">
          <el-input
            v-model="memberNo"
            placeholder="请重新输入完整队员编号"
            autocomplete="off"
            maxlength="32"
          />
        </el-form-item>
        <template v-if="!mustIsolate">
          <el-form-item label="身份核实">
            <el-select v-model="identity" placeholder="选择已完成的核实方式">
              <el-option
                v-for="(label, value) in checks"
                :key="value"
                :label="label"
                :value="value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="新登录手机号">
            <el-input
              v-model="phone"
              placeholder="11 位手机号，由队员本人接收短信"
              type="tel"
              maxlength="11"
              autocomplete="off"
            />
          </el-form-item>
          <el-form-item label="登录安全">
            <el-checkbox v-model="reviewed"
              >已核查密码风险、原授权与全部保留的登录身份归属</el-checkbox
            >
          </el-form-item>
        </template>
        <el-form-item label="管理员密码">
          <el-input
            v-model="password"
            placeholder="输入当前管理员的登录密码二次验证"
            type="password"
            autocomplete="off"
          />
        </el-form-item>
      </el-form>
      <el-alert
        v-if="notice || uncertain"
        type="warning"
        :closable="false"
        :title="notice || '请先查询当前状态，勿重复提交。'"
      />
      <span class="hint"
        >登录号与档案联系电话相互独立。换号保留原账号、任职和授权，旧登录失效。</span
      >
    </div>
    <template #footer>
      <el-button :disabled="busy" @click="visible = false">{{
        done ? "完成" : "关闭"
      }}</el-button>
      <el-button
        v-if="uncertain || pending"
        :type="verified && !uncertain ? 'default' : 'primary'"
        :loading="busy"
        @click="run(refresh)"
      >
        查询核验状态
      </el-button>
      <el-button
        v-if="!uncertain && pending && verified"
        type="primary"
        :loading="busy"
        @click="submit"
        >确认换号</el-button
      >
      <el-button
        v-if="!uncertain && !pending && !done"
        :disabled="!ready"
        :loading="busy"
        :type="mustIsolate ? 'danger' : 'primary'"
        @click="begin"
        >{{ mustIsolate ? "停用并隔离" : "发送本人核验短信" }}</el-button
      >
    </template>
  </el-dialog>
  <el-dialog
    v-if="state && confirmation"
    class="phone-change-confirm"
    :model-value="true"
    :title="confirmation.title"
    width="min(460px, 92vw)"
    align-center
    append-to-body
    :close-on-click-modal="false"
    @close="answer(false)"
  >
    <p>{{ confirmation.text }}</p>
    <template #footer>
      <el-button @click="answer(false)">取消</el-button>
      <el-button type="danger" @click="answer(true)">{{
        confirmation.title
      }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped lang="scss">
.phone-change {
  display: grid;
  gap: 14px;

  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 16px;
  }

  .hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  :deep(.el-form-item) {
    margin-bottom: 12px;
  }

  :deep(.el-form-item:last-child) {
    margin-bottom: 0;
  }

  :deep(.el-form .el-alert) {
    margin-bottom: 14px;
  }

  :deep(.el-checkbox__label) {
    line-height: 1.5;
    white-space: normal;
  }
}
</style>
