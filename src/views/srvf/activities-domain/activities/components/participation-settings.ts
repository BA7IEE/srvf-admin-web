export const registrationModeOptions = [
  { value: "open_apply", label: "公开报名" },
  { value: "invitation_only", label: "仅邀请" },
  { value: "admin_only", label: "仅管理员" },
  { value: "paused", label: "暂停报名" }
] as const;

export const activityVisibilityOptions = [
  { value: "internal", label: "队员可见" },
  { value: "invitation", label: "仅受邀人员可见" }
] as const;

export type RegistrationMode =
  (typeof registrationModeOptions)[number]["value"];
export type ActivityVisibility =
  (typeof activityVisibilityOptions)[number]["value"];

export type LocationSelection = {
  address: string;
  longitude: number;
  latitude: number;
  coordinateSystem: "wgs84";
};
