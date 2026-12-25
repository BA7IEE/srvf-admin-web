import assert from "node:assert/strict";
import test from "node:test";
import { businessMessage } from "../src/api/srvf-error.ts";
import {
  profileForm,
  newProfileRequest,
  editProfileRequest,
  profileChanges,
  profileInputProblem,
  consentText,
  beijingText,
  lockedProfile
} from "../src/views/srvf/members-domain/profile/utils/fields.ts";

const profile = {
  id: "p",
  memberId: "m",
  sensitiveMasked: false,
  documentNumber: "TEST-001",
  documentTypeCode: "test",
  birthDate: "1990-01-01T16:05:00.000Z",
  genderCode: "male",
  mobile: "13900000001",
  email: "test@example.org",
  major: "原专业",
  hasVehicle: true,
  vehicleType: "轿车",
  isVeteran: null,
  privacyConsentSigned: true,
  privacyConsentSignedAt: "2026-04-03T18:21:44.762Z",
  medicalNotes: [{ categoryCode: "t", note: "原备注" }],
  exerciseMethods: ["swim"],
  firstAidSkills: ["cpr"],
  landline: "123456",
  heightCm: 175
};

test("新档案三种布尔和授权均不默认勾选，单字段即可新建", () => {
  const blank = profileForm();
  for (const field of [
    "privacyConsentSigned",
    "isVeteran",
    "hasVehicle",
    "noCriminalRecordSigned"
  ])
    assert.equal(blank[field], null);
  assert.deepEqual(profileChanges(blank, undefined, true), {});
  assert.match(profileInputProblem(blank, undefined, true), /至少填写/);
  for (const data of [
    { volunteerNo: "001" },
    { mobile: profile.mobile },
    { birthDate: "1990-03-02" },
    { privacyConsentSigned: false },
    { heightCm: 0 }
  ]) {
    const model = { ...blank, ...data };
    assert.equal(profileInputProblem(model, undefined, true), "");
    assert.deepEqual(profileChanges(model, undefined, true), data);
  }
  assert.deepEqual([null, false, true].map(consentText), [
    "未确认",
    "未授权",
    "已授权"
  ]);
});

test("补录和清空只传改动字段，日历按北京，旧时间不截断", () => {
  const form = profileForm(profile);
  assert.equal(form.birthDate, "1990-01-02");
  assert.equal(form.privacyConsentSignedAt, "2026-04-04");
  assert.equal(beijingText(null), "");
  assert.deepEqual(profileChanges(form, profile, true), {});
  form.volunteerNo = "  0002 ";
  assert.deepEqual(profileChanges(form, profile, true), {
    volunteerNo: "0002"
  });
  form.email = "";
  form.hasVehicle = null;
  form.exerciseMethods.splice(0, 1);
  form.firstAidSkills = [];
  form.medicalNotes[0].note = "已核对";
  assert.equal(profile.medicalNotes[0].note, "原备注");
  assert.deepEqual(profile.exerciseMethods, ["swim"]);
  assert.deepEqual(profileChanges(form, profile, true), {
    volunteerNo: "0002",
    email: null,
    hasVehicle: null,
    exerciseMethods: null,
    firstAidSkills: null,
    medicalNotes: [{ categoryCode: "t", note: "已核对" }]
  });
});

test("逐项清空保留 null、未知布尔值和数值零，不联动车型或授权", () => {
  for (const field of [
    "major",
    "genderCode",
    "birthDate",
    "mobile",
    "documentNumber",
    "email",
    "privacyConsentSigned",
    "privacyConsentSignedAt",
    "heightCm",
    "medicalNotes"
  ]) {
    const form = profileForm(profile);
    form[field] = field === "medicalNotes" ? [] : null;
    assert.deepEqual(profileChanges(form, profile, true), { [field]: null });
  }
  assert.deepEqual(
    profileChanges(
      { ...profileForm(profile), isVeteran: false, heightCm: 0 },
      profile,
      true
    ),
    { isVeteran: false, heightCm: 0 }
  );
});

test("队员范围、掩码和旧响应任一不可见时，敏感字段及绑定的证件类型不得回写", () => {
  for (const [row, access] of [
    [{ ...profile, sensitiveMasked: true }, true],
    [profile, false],
    [{ ...profile, sensitiveMasked: undefined }, true],
    [{ ...profile, mobile: "139****0001" }, true]
  ]) {
    assert.equal(lockedProfile(row, access), true);
    const model = {
      ...profileForm(row),
      major: "新专业",
      birthDate: null,
      mobile: "13900000002",
      heightCm: 0,
      email: "",
      documentTypeCode: null,
      documentNumber: "",
      landline: "",
      medicalNotes: []
    };
    assert.deepEqual(profileChanges(model, row, access), { major: "新专业" });
  }
});

test("证件、联系方式和授权日期按当前组合判断", () => {
  const form = profileForm(profile);
  form.documentTypeCode = "";
  assert.match(profileInputProblem(form, profile, true), /证件类型/);
  form.documentNumber = "";
  assert.equal(profileInputProblem(form, profile, true), "");
  assert.deepEqual(profileChanges(form, profile, true), {
    documentNumber: null,
    documentTypeCode: null
  });
  form.email = "invalid";
  assert.match(profileInputProblem(form, profile, true), /邮箱/);
  form.email = "";
  form.landline = "----";
  assert.match(profileInputProblem(form, profile, true), /座机/);
  form.landline = "";
  form.mobile = "------";
  assert.match(profileInputProblem(form, profile, true), /电话/);
  assert.deepEqual(
    profileChanges(
      { ...profileForm(profile), privacyConsentSigned: false },
      profile,
      true
    ),
    { privacyConsentSigned: false }
  );
});

test("明确缺项提示不覆盖其他报名错误，也不透传未知原文", () => {
  const age = "本活动有年龄要求，请先补充出生日期。",
    gender = "本活动有性别要求，请先补充性别资料。";
  assert.equal(businessMessage(21040, age, "失败"), age);
  for (const code of [21034, 21040])
    assert.equal(businessMessage(code, gender, "失败"), gender);
  assert.equal(
    businessMessage(21040, age + "原文", "失败"),
    "尚未满足报名条件"
  );
  assert.equal(businessMessage(21034, age, "失败"), "不符合本次活动的性别要求");
});

test("重新授权的实填日期恰好等于遗留日，仍发送新登记日期", () => {
  const prior = { ...profile, privacyConsentSigned: false };
  const form = profileForm(prior);
  assert.deepEqual(
    profileChanges({ ...form, volunteerNo: "T1" }, prior, true),
    { volunteerNo: "T1" }
  );
  form.privacyConsentSigned = true;
  assert.deepEqual(profileChanges(form, prior, true), {
    privacyConsentSigned: true,
    privacyConsentSignedAt: "2026-04-04"
  });
});

test("权限缓存过期时，禁用控件也没有明文或敏感数组", () => {
  const form = profileForm(profile, true);
  for (const key of [
    "birthDate",
    "documentNumber",
    "mobile",
    "email",
    "landline",
    "qq",
    "wechat",
    "bloodTypeCode",
    "eyesight"
  ])
    assert.equal(form[key], "");
  assert.equal(form.heightCm, undefined);
  assert.deepEqual(form.medicalNotes, []);
  assert.equal(
    profileForm({ ...profile, mobile: "139****0001" }, true).mobile,
    "139****0001"
  );
  assert.equal(
    profileForm({ ...profile, mobile: "139*0000001" }, true).mobile,
    ""
  );
  assert.deepEqual(profileChanges(form, profile, false), {});
});
test("数值超界只在主动修改时提示，不替用户截断", () => {
  const old = { ...profile, heightCm: 1024 };
  const form = profileForm(old);
  form.major = "新专业";
  assert.deepEqual(profileChanges(form, old, true), { major: "新专业" });
  assert.equal(profileInputProblem(form, old, true), "");
  form.heightCm = 1000;
  assert.match(profileInputProblem(form, old, true), /身高/);
  form.heightCm = 178;
  form.weightKg = 56.5;
  assert.match(profileInputProblem(form, old, true), /体重/);
});

test("档案写入带明确协议，编辑只用读取时版本，保留否和清空", () => {
  const fields = { privacyConsentSigned: false };
  assert.deepEqual(newProfileRequest(fields), {
    writeProtocol: "profile-v2",
    privacyConsentSigned: false
  });
  for (const revision of [0, 1, 19]) {
    const current = { ...profile, revision };
    const form = {
      ...profileForm(current),
      isVeteran: false,
      hasVehicle: null
    };
    assert.deepEqual(
      editProfileRequest(profileChanges(form, current, true), current),
      {
        writeProtocol: "profile-v2",
        expectedRevision: revision,
        isVeteran: false,
        hasVehicle: null
      }
    );
  }
  for (const revision of [undefined, null, -1, "0", 0.5, NaN]) {
    assert.equal(editProfileRequest(fields, { ...profile, revision }), null);
  }
  assert.deepEqual(fields, { privacyConsentSigned: false });
});
