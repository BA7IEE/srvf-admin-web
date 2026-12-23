import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import {
  auditFilterCode,
  auditEvents,
  eventLabel,
  auditResourceLabel
} from "../src/views/srvf/system/audit-logs/utils/business.ts";
const tools =
  "data:text/javascript," +
  encodeURIComponent(`
 export const hasPerms=()=>true
 export const useSrvfList=spec=>({onSearch:spec.buildParams})
 export const http={}
`);
const plug = registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === "@/api/srvf-error")
      return {url:new URL("../src/api/srvf-error.ts",import.meta.url).href,shortCircuit:true};
    if(ctx.parentURL?.endsWith("/system/sms-logs/utils/hook.ts") && specifier==="./labels")return next("./labels.ts",ctx);

    if (
      ctx.parentURL?.endsWith("/system/sms-logs/utils/hook.ts") &&
      specifier === "@/api/srvf-system-settings"
    )
      return {
        url: new URL("../src/api/srvf-system-settings.ts", import.meta.url)
          .href,
        shortCircuit: true
      };
    if (
      (ctx.parentURL?.endsWith("/system/sms-logs/utils/hook.ts") ||
        ctx.parentURL?.endsWith("/src/api/srvf-system-settings.ts")) &&
      specifier.startsWith("@/")
    )
      return { url: tools, shortCircuit: true };
    return next(specifier, ctx);
  }
});
const { useSmsLogs } =
  await import("../src/views/srvf/system/sms-logs/utils/hook.ts");
const { SMS_STATUS_LABEL, SMS_STATUS_TAG } =
  await import("../src/api/srvf-system-settings.ts");
plug.deregister();
test("短信查询只发送选择的状态，和手机号可合用、独立清空", () => {
  const ctx = useSmsLogs();
  assert.deepEqual(ctx.onSearch(), {});
  ctx.status.value = "SENT";
  assert.deepEqual(ctx.onSearch(), { status: "SENT" });
  ctx.phone.value = "19900004457";
  ctx.status.value = "FAILED";
  assert.deepEqual(ctx.onSearch(), { status: "FAILED", phone: "19900004457" });
  ctx.status.value = undefined;
  assert.deepEqual(ctx.onSearch(), { phone: "19900004457" });
});
test("短信只记录通道提交结果，不宣告终端收到", () => {
  assert.deepEqual(Object.keys(SMS_STATUS_TAG).sort(), ["FAILED", "SENT"]);
  assert.deepEqual(SMS_STATUS_LABEL, {
    SENT: "已提交通道",
    FAILED: "发送失败"
  });
});
test("组织、任职和分管的审计事件可按实际代码或中文定位", () => {
  for (const [event, subject, label, resource] of [
    ["organization.create", "organization", "新建组织", "组织"],
    [
      "position-assignment.create",
      "position_assignment",
      "职务任命",
      "任命记录"
    ],
    [
      "supervision-assignment.create",
      "supervision_assignment",
      "新增分管",
      "分管记录"
    ]
  ]) {
    assert.equal(eventLabel(event), label);
    assert.equal(auditFilterCode(auditEvents, label), event);
    assert.equal(auditResourceLabel(subject), resource);
  }
});
