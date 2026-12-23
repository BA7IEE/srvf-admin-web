import assert from "node:assert/strict";
import test from "node:test";
import {
  bizErrorMessage,
  businessMessage,
  friendlyText
} from "../src/api/srvf-error.ts";
import {
  smsTemplateName,
  smsProviderName
} from "../src/views/srvf/system/sms-logs/utils/labels.ts";
import {
  formatName,
  ownerName
} from "../src/views/srvf/system/attachment-config/utils/labels.ts";

import { optionLabel } from "../src/srvf-kit/utils/option-label.ts";
import {
  permissionModules,
  permissionResources
} from "../src/views/srvf/system/permissions/utils/filter-choices.ts";

const raw = "property userId should not exist";
const fallback = "暂时无法保存";
const failure = (code, message, status = 400) => ({
  response: { status, data: { code, message } }
});
test("已知错误码使用中文说明，保留可读的业务校验提示", () => {
  for (const [code, expected] of [
    [21032, "名额已满"],
    [22084, "这张二维码无效"],
    [30100, "当前账号暂无此操作权限，请联系管理员开通"],
    [42900, "操作太频繁，请稍后再试"]
  ]) {
    assert.equal(bizErrorMessage(failure(code, raw), fallback), expected);
    assert.equal(businessMessage(code, "不应覆盖", fallback), expected);
  }
  assert.equal(
    bizErrorMessage(failure(40000, "标题不能为空"), fallback),
    "标题不能为空"
  );
  assert.equal(
    bizErrorMessage(failure(50000, raw, 502), fallback),
    "服务暂时不可用，请稍后再试"
  );
});

test("原始校验、技术文本、内部编号、英文及意外结构均不回显", () => {
  for (const value of [
    raw,
    "status must be one of the following values",
    ["isString"],
    "Bad Request",
    "审批失败 HTTP 500",
    "姓名字段校验失败",
    "幂等操作冲突",
    "原记录 123456789",
    "数据库连接失败",
    "状态：user_mobile",
    null,
    { message: "错误" }
  ]) {
    assert.equal(friendlyText(value, fallback), fallback);
    assert.equal(
      bizErrorMessage(failure(40000, value), fallback),
      "填写的内容有误，请检查后再提交"
    );
    assert.equal(businessMessage(99000, value, fallback), fallback);
  }
  assert.equal(
    bizErrorMessage(failure(99000, raw, 400), fallback),
    "请检查填写的内容后再提交"
  );
});

test("短信记录和附件设置使用业务名称，未知取值不显示原码", () => {
  assert.deepEqual(
    ["verify-code", "birthday-greeting", "notification", "unknown"].map(
      smsTemplateName
    ),
    ["短信验证码", "生日祝福", "队内通知", "其他短信"]
  );
  assert.deepEqual(
    ["TENCENT_SMS", "DEV_STUB", "UNKNOWN"].map(smsProviderName),
    ["腾讯云短信", "模拟发送", "其他发送方式"]
  );
  assert.equal(formatName("image/png"), "图片（PNG）");
  assert.equal(formatName("application/private"), "其他文件格式");
  assert.equal(ownerName("Member"), "队员标准照");
  assert.equal(ownerName("member"), "队员");
  assert.equal(ownerName("__proto__"), "其他归属");
});

test("字典加载中或缺少权限时显示常用中文，未知项不泄露原始选项值", () => {
  const empty = { label: (_, code) => code };
  assert.equal(optionLabel(empty, "member_grade", "level-1"), "正式队员 1 级");
  assert.equal(
    optionLabel(empty, "member_grade", "future_option"),
    "等级待核对"
  );
  assert.equal(optionLabel(empty, "attendance_role", "instructor"), "讲师");
  assert.equal(
    optionLabel(empty, "attendance_role", "NEW_ROLE"),
    "考勤角色待核对"
  );
  assert.equal(
    optionLabel(empty, "emergency_relation", "legacy_key"),
    "选项名称暂不可用"
  );
  assert.equal(
    optionLabel(
      { label: () => "紧急联系人" },
      "emergency_relation",
      "legacy_key"
    ),
    "紧急联系人"
  );
});

test("权限筛选只给出中文名称，提交时按原模块和记录类型精确查询", () => {
  for (const [filter, count, query, name, code] of [
    [permissionModules, 51, "附件", "附件设置", "attachment-config"],
    [permissionResources, 61, "权限", "角色权限", "role-permission"]
  ]) {
    let all;
    filter.suggest("", items => {
      all = items;
    });
    assert.equal(all.length, count);
    assert.equal(
      new Set(all.map(({ value }) => filter.codeFor(value))).size,
      count
    );
    for (const { value } of all) {
      assert.match(value, /^[\p{Script=Han}]+$/u);
      assert.match(filter.codeFor(value), /^[a-z-]+$/);
    }
    filter.suggest(query, items =>
      assert.ok(items.some(i => i.value === name))
    );
    assert.equal(filter.codeFor(name), code);
    assert.equal(filter.codeFor("custom-filter"), "custom-filter");
    assert.equal(filter.codeFor(""), "");
  }
});
