import type {
  CreateMemberProfileBody,
  UpdateMemberProfileBody,
  ProfileFields,
  MemberProfileItem,
  MedicalNoteItem
} from "@/api/srvf-member-profile";

const sensitive = new Set<keyof ProfileFields>([
  "documentNumber",
  "birthDate",
  "mobile",
  "landline",
  "email",
  "qq",
  "wechat",
  "heightCm",
  "weightKg",
  "bloodTypeCode",
  "eyesight",
  "medicalNotes"
]);

const masked = (value: unknown) =>
  typeof value === "string" && /[*＊]/u.test(value);

// 组织范围以本条响应为准。旧接口没有标识，或权限缓存与响应不一致时，编辑按脱敏处理。
export function lockedProfile(
  profile: MemberProfileItem,
  hasSensitive: boolean
) {
  return (
    !hasSensitive ||
    profile.sensitiveMasked !== false ||
    masked(profile.documentNumber) ||
    masked(profile.mobile)
  );
}

export function beijingText(
  value: string | null | undefined,
  time = false
): string {
  if (!value) return "";
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) return "";
  return new Date(instant + 8 * 3600000)
    .toISOString()
    .slice(0, time ? 16 : 10)
    .replace("T", " ");
}

export const consentText = (value: boolean | null | undefined) =>
  value == null ? "未确认" : value ? "已授权" : "未授权";

// 只映射可写字段。数组逐项复制，避免表单操作改动只读详情和比较基准。
export function maskedContact(text?: string | null) {
  return text && /^(?:\*{4}|.{3}\*{4}.{4}|.{6}(?:\*{5}|\*{8}).{4})$/u.test(text)
    ? text
    : "";
}

export function profileForm(p?: MemberProfileItem, locked = false) {
  // 旧响应或权限已变化时，禁用的输入框中也不能残留明文。
  const visible = locked ? undefined : p;
  return {
    genderCode: p?.genderCode ?? "",
    birthDate: beijingText(visible?.birthDate),
    documentTypeCode: p?.documentTypeCode ?? "",
    documentNumber: locked
      ? maskedContact(p?.documentNumber)
      : (p?.documentNumber ?? ""),
    mobile: locked ? maskedContact(p?.mobile) : (p?.mobile ?? ""),
    email: visible?.email ?? "",
    privacyConsentSigned: p?.privacyConsentSigned ?? null,
    privacyConsentSignedAt: beijingText(p?.privacyConsentSignedAt),
    volunteerNo: p?.volunteerNo ?? "",
    ethnicityCode: p?.ethnicityCode ?? "",
    politicalStatusCode: p?.politicalStatusCode ?? "",
    isVeteran: p?.isVeteran ?? null,
    maritalStatusCode: p?.maritalStatusCode ?? "",
    educationCode: p?.educationCode ?? "",
    major: p?.major ?? "",
    workNatureCode: p?.workNatureCode ?? "",
    residenceArea: p?.residenceArea ?? "",
    workArea: p?.workArea ?? "",
    landline: visible?.landline ?? "",
    qq: visible?.qq ?? "",
    wechat: visible?.wechat ?? "",
    heightCm: visible?.heightCm ?? undefined,
    weightKg: visible?.weightKg ?? undefined,
    bloodTypeCode: visible?.bloodTypeCode ?? "",
    eyesight: visible?.eyesight ?? "",
    medicalNotes: Array.isArray(visible?.medicalNotes)
      ? visible.medicalNotes.map(row => ({ ...row }))
      : ([] as MedicalNoteItem[]),
    hasVehicle: p?.hasVehicle ?? null,
    vehicleType: p?.vehicleType ?? "",
    exerciseFrequencyCode: p?.exerciseFrequencyCode ?? "",
    exerciseSportCode: p?.exerciseSportCode ?? "",
    exerciseMethods: [...(p?.exerciseMethods ?? [])],
    firstAidKnowledgeCode: p?.firstAidKnowledgeCode ?? "",
    firstAidSkills: [...(p?.firstAidSkills ?? [])],
    otherSkills: p?.otherSkills ?? "",
    noCriminalRecordSigned: p?.noCriminalRecordSigned ?? null
  } satisfies Required<ProfileFields>;
}

export type ProfileFormModel = ReturnType<typeof profileForm>;

function normalized(value: ProfileFormModel[keyof ProfileFormModel]) {
  if (typeof value === "string") return value.trim() || null;
  if (Array.isArray(value) && !value.length) return null;
  return value ?? null;
}

export function profileChanges(
  form: ProfileFormModel,
  current: MemberProfileItem | undefined,
  hasSensitive: boolean
): ProfileFields {
  const locked = current && lockedProfile(current, hasSensitive);
  const before = profileForm(current, locked);
  const fields = Object.keys(before) as (keyof ProfileFormModel)[];
  const body: ProfileFields = {};
  for (const field of fields) {
    if (
      locked &&
      (sensitive.has(field) ||
        (field === "documentTypeCode" && current.documentNumber))
    )
      continue;
    const value = normalized(form[field]);
    if ((field === "documentNumber" || field === "mobile") && masked(value))
      continue;
    if (
      field === "privacyConsentSignedAt" &&
      form.privacyConsentSigned !== true &&
      value != null
    )
      continue;
    // 遗留日期不是新凭据。明确重新登记时，即使同日也必须传入选择的日期。
    const registeringDate =
      field === "privacyConsentSignedAt" &&
      current?.privacyConsentSigned !== true &&
      form.privacyConsentSigned === true &&
      value != null;
    if (
      !registeringDate &&
      JSON.stringify(value) === JSON.stringify(normalized(before[field]))
    )
      continue;
    Object.assign(body, { [field]: value });
  }
  return body;
}

// 仅检查本次改动。既有资料中缺项或旧字典停用不应妨碍补填其他字段。
// 邮箱不再附加其他必填条件，实际格式以接口的邮箱校验为准。
export function profileInputProblem(
  form: ProfileFormModel,
  current: MemberProfileItem | undefined,
  hasSensitive: boolean
) {
  const locked = current && lockedProfile(current, hasSensitive);
  if (!locked && (masked(form.mobile) || masked(form.documentNumber)))
    return "请填写实际的证件号码或联系电话，不能使用掩码";
  const changes = profileChanges(form, current, hasSensitive);
  if (!Object.keys(changes).length && !current)
    return "请至少填写一项已知资料，未知的可以留空";
  if (
    ("documentNumber" in changes || "documentTypeCode" in changes) &&
    form.documentNumber?.trim() &&
    !form.documentTypeCode
  )
    return "填写证件号码时，请同时选择证件类型";
  const phone = /^(?=(?:\D*\d){6})[0-9+\-() ]{6,32}$/u;
  if (changes.mobile && !phone.test(changes.mobile))
    return "请核对联系电话，至少填写六位数字";
  if (changes.landline && !phone.test(changes.landline))
    return "请核对座机，至少填写六位数字";
  if (
    changes.email &&
    (!changes.email.includes("@") ||
      !changes.email.split("@").at(-1)?.includes("."))
  )
    return "请填写有效的邮箱地址";
  if (
    changes.heightCm != null &&
    (!Number.isInteger(changes.heightCm) ||
      changes.heightCm < 0 ||
      changes.heightCm > 999)
  )
    return "身高请填写 0 至 999 之间的整数";
  if (
    changes.weightKg != null &&
    (!Number.isInteger(changes.weightKg) ||
      changes.weightKg < 0 ||
      changes.weightKg > 500)
  )
    return "体重请填写 0 至 500 之间的整数";
  if (changes.medicalNotes?.some(item => !item.categoryCode?.trim()))
    return "请补充已添加的病史分类，或移除这条记录";
  return "";
}

// 协议和版本只在提交时附加。旧页面读取的档案没有版本，不能猜作初始版本。
export function newProfileRequest(
  fields: ProfileFields
): CreateMemberProfileBody {
  return { ...fields, writeProtocol: "profile-v2" };
}

export function editProfileRequest(
  fields: ProfileFields,
  current: MemberProfileItem
): UpdateMemberProfileBody | null {
  const expectedRevision = current.revision;
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    return null;
  return { ...newProfileRequest(fields), expectedRevision };
}
