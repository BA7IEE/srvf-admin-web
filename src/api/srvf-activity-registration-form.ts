import { http } from "@/utils/http";
import type { ApiEnvelope } from "./user";

export const registrationQuestionTypes = [
  ["short_text", "短文字"],
  ["long_text", "长文字"],
  ["number", "数字"],
  ["date", "日期"],
  ["single_choice", "单选"],
  ["multi_choice", "多选"],
  ["file", "附件"],
  ["confirmation", "确认勾选"]
] as const;

export const registrationQuestionVisibilities = [
  ["self_and_registration_staff", "本人和报名审核人员"],
  ["self_and_owner", "本人和活动负责人"],
  ["self_only", "仅本人"]
] as const;

export type FormQuestion = {
  fieldCode: string;
  typeCode: (typeof registrationQuestionTypes)[number][0];
  label: string;
  helpText: string | null;
  required: boolean;
  visibilityCode: (typeof registrationQuestionVisibilities)[number][0];
  exportable: boolean;
  sortOrder: number;
  minLength: number | null;
  maxLength: number | null;
  maxSelections: number | null;
  options: { value: string; label: string }[] | null;
  governance?: {
    purposeCode: string;
    dataClassCode: string;
    retentionPolicyCode: string;
    maskingPolicyCode: string;
    prefillSourceCode: unknown;
  };
};

export type ReadFormQuestion = FormQuestion & {
  minValue: string | null;
  maxValue: string | null;
};

export type WriteFormQuestion = FormQuestion & {
  minValue: number | null;
  maxValue: number | null;
};
type RegistrationForm = { version: number; fields: ReadFormQuestion[] };

const formPath = (id: string) =>
  `/api/admin/v1/activities/${encodeURIComponent(id)}/registration-form`;

export const getActivityRegistrationForm = (id: string) =>
  http.request<ApiEnvelope<RegistrationForm | null>>("get", formPath(id));

export const putActivityRegistrationForm = (
  id: string,
  fields: WriteFormQuestion[]
) =>
  http.request<ApiEnvelope<RegistrationForm | null>>("put", formPath(id), {
    data: { form: fields.length ? { fields } : null }
  });
