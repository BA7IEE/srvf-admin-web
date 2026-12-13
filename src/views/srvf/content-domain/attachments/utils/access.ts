import { computed, shallowRef, ref } from "vue";
import { http } from "@/utils/http";

// 仅通用附件。报名临时件、考勤导入、头像及标准照走各自的业务入口。
const OWNER_TYPE_PERM: Record<
  string,
  { view?: string[]; upload?: string[]; update?: string[]; delete?: string[] }
> = {
  member: {
    view: ["attachment.view.member.other", "attachment.view.member.self"],
    upload: ["attachment.upload.member.other", "attachment.upload.member.self"],
    update: ["attachment.update.member.other", "attachment.update.member.self"],
    delete: ["attachment.delete.member.other", "attachment.delete.member.self"]
  },
  certificate: {
    view: [
      "attachment.view.certificate.other",
      "attachment.view.certificate.self"
    ],
    upload: [
      "attachment.upload.certificate.other",
      "attachment.upload.certificate.self"
    ],
    update: [
      "attachment.update.certificate.other",
      "attachment.update.certificate.self"
    ],
    delete: [
      "attachment.delete.certificate.other",
      "attachment.delete.certificate.self"
    ]
  },
  activity: {
    view: ["attachment.view.activity"],
    upload: ["attachment.upload.activity"],
    update: ["attachment.update.activity"],
    delete: ["attachment.delete.activity"]
  },
  "content-image": {
    upload: ["attachment.upload.content-image"],
    delete: ["attachment.delete.content-image"]
  },
  "content-file": {
    upload: ["attachment.upload.content-file"],
    delete: ["attachment.delete.content-file"]
  }
};

export function useLibraryAccess() {
  const permissions = shallowRef(new Set<string>());
  const failed = ref(false);
  const pending = ref(true);
  let revision = 0;
  function has(code: string) {
    return permissions.value.has(code);
  }
  function check(
    owner: string,
    action: "view" | "upload" | "update" | "delete"
  ) {
    return OWNER_TYPE_PERM[owner]?.[action]?.some(has) ?? false;
  }
  const allowed = computed(() =>
    Object.keys(OWNER_TYPE_PERM).some(owner => check(owner, "view"))
  );
  function clear() {
    ++revision;
    permissions.value = new Set();
    failed.value = false;
    pending.value = true;
  }
  async function refresh() {
    clear();
    const current = revision;
    try {
      // 附件库逐行使用 RbacService 的全局授权。登录合并的任职、分管等范围码不能替代。
      const result = await http.request<{
        code: number;
        data: { permissions: string[] };
      }>("get", "/api/system/v1/rbac/me/permissions");
      if (current !== revision) return false;
      if (result.code !== 0 || !Array.isArray(result.data?.permissions)) {
        failed.value = true;
        return false;
      }
      permissions.value = new Set(result.data.permissions);
      return allowed.value;
    } catch {
      if (current === revision) failed.value = true;
      return false;
    } finally {
      if (current === revision) pending.value = false;
    }
  }
  return { allowed, has, check, clear, refresh, failed, pending };
}
