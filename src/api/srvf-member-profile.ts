import { http } from "@/utils/http";
import type {
  ApiEnvelope,
  CreateMemberProfileDto,
  UpdateMemberProfileDto,
  MedicalNoteItemDto,
  MemberProfileResponseDto
} from "../../.generated/admin/types";

// 所有资料字段的可空性与后端同源。证件号、手机号可能是掩码，隐藏值由 sensitiveMasked 标识。
export type MedicalNoteItem = MedicalNoteItemDto;
export type MemberProfileItem = MemberProfileResponseDto;
export type CreateMemberProfileBody = CreateMemberProfileDto;
export type ProfileFields = Omit<CreateMemberProfileBody, "writeProtocol">;
export type UpdateMemberProfileBody = UpdateMemberProfileDto &
  Required<Pick<UpdateMemberProfileDto, "expectedRevision">>;
export type MemberProfileMutationResult = ApiEnvelope<MemberProfileItem>;

/** 一名队员最多一份个人档案，未建档时 data 为 null。 */
export const getMemberProfile = (memberId: string) =>
  http.request<ApiEnvelope<MemberProfileItem | null>>(
    "get",
    "/api/admin/v1/members/" + memberId + "/profile"
  );

export const createMemberProfile = (
  memberId: string,
  body: CreateMemberProfileBody
) =>
  http.request<MemberProfileMutationResult>(
    "post",
    `/api/admin/v1/members/${memberId}/profile`,
    { data: body }
  );

/** 仅提交变动的资料字段，null 表示主动清空。 */
export const updateMemberProfile = (
  memberId: string,
  body: UpdateMemberProfileBody
) =>
  http.request<MemberProfileMutationResult>(
    "patch",
    `/api/admin/v1/members/${memberId}/profile`,
    { data: body }
  );
