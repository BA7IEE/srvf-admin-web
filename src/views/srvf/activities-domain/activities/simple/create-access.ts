import { getAdminMe, getMyPermissions } from "@/api/user";
import { getSimpleOrganizations } from "@/api/srvf-simple-activity";
import {
  getRecentAccountId,
  hasPerms,
  isCurrentSessionEpoch
} from "@/utils/auth";

export class CreationAccessError extends Error {
  constructor(
    message: string,
    readonly changed = false,
    readonly otherOrganizations = false
  ) {
    super(message);
  }
}

export function creationAccess(owner: string, member: string, epoch: number) {
  function current() {
    const account = getRecentAccountId();
    return isCurrentSessionEpoch(epoch) && (!account || account === owner);
  }
  async function verify(organizationId?: string) {
    if (!current())
      throw new CreationAccessError(
        "登录信息已改变，请关闭窗口并刷新页面。",
        true
      );
    const [grants, scopes] = await Promise.all([
      getMyPermissions(),
      getSimpleOrganizations()
    ]);
    // 最后核对绑定，避免直接沿用列表加载时的身份。
    const me = await getAdminMe();
    if (
      me.code !== 0 ||
      !me.data?.userId ||
      grants.code !== 0 ||
      scopes.code !== 0 ||
      !Array.isArray(scopes.data) ||
      !Array.isArray(grants.data?.permissions)
    )
      throw Error("无法核对创建资格");
    if (!current() || me.data.userId !== owner || me.data.memberId !== member)
      throw new CreationAccessError(
        "登录账号或绑定的队员已改变。请关闭窗口并刷新页面。",
        true
      );
    if (
      me.data.status !== "ACTIVE" ||
      !hasPerms("activity.create.record") ||
      !grants.data.permissions.includes("activity.create.record")
    )
      throw new CreationAccessError(
        "当前账号不能发起活动。请联系管理员核对创建权限。"
      );
    if (!scopes.data.length)
      throw new CreationAccessError(
        "当前没有可发起的组织。请联系管理员核对队员身份和发起资格。"
      );
    if (
      organizationId &&
      !scopes.data.some(org => org.organizationId === organizationId)
    )
      throw new CreationAccessError(
        "当前不能在原承办组织发起活动。请联系管理员核对发起资格。",
        false,
        true
      );
    return scopes.data;
  }
  return { current, verify };
}
