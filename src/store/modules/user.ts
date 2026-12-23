import { defineStore } from "pinia";
import {
  type userType,
  store,
  router,
  resetRouter,
  routerArrays,
  storageLocal
} from "../utils";
import {
  type LoginResult,
  getLogin,
  refreshTokenApi,
  getAdminMe,
  getMyPermissions,
  logoutApi
} from "@/api/user";
import { useMultiTagsStoreHook } from "./multiTags";
import {
  type DataInfo,
  getToken,
  setToken,
  removeToken,
  userKey,
  recentSessionEpoch,
  isCurrentSessionEpoch,
  suspendRecentSession,
  parseDurationMs
} from "@/utils/auth";

let pendingLogin: { epoch: number; refreshToken?: string } | undefined;

export const useUserStore = defineStore("pure-user", {
  state: (): userType => ({
    // 头像
    avatar: storageLocal().getItem<DataInfo<number>>(userKey)?.avatar ?? "",
    // 用户名
    username: storageLocal().getItem<DataInfo<number>>(userKey)?.username ?? "",
    // 昵称
    nickname: storageLocal().getItem<DataInfo<number>>(userKey)?.nickname ?? "",
    // 页面级别权限
    roles: storageLocal().getItem<DataInfo<number>>(userKey)?.roles ?? [],
    // 按钮级别权限
    permissions:
      storageLocal().getItem<DataInfo<number>>(userKey)?.permissions ?? [],
    // 是否勾选了登录页的免登录
    isRemembered: false,
    // 登录页的免登录存储几天，默认7天
    loginDay: 7
  }),
  actions: {
    /** 存储头像 */
    SET_AVATAR(avatar: string) {
      this.avatar = avatar;
    },
    /** 存储用户名 */
    SET_USERNAME(username: string) {
      this.username = username;
    },
    /** 存储昵称 */
    SET_NICKNAME(nickname: string) {
      this.nickname = nickname;
    },
    /** 存储角色 */
    SET_ROLES(roles: Array<string>) {
      this.roles = roles;
    },
    /** 存储按钮级别权限 */
    SET_PERMS(permissions: Array<string>) {
      this.permissions = permissions;
    },
    /** 存储是否勾选了登录页的免登录 */
    SET_ISREMEMBERED(bool: boolean) {
      this.isRemembered = bool;
    },
    /** 设置登录页的免登录存储几天 */
    SET_LOGINDAY(value: number) {
      this.loginDay = Number(value);
    },
    /**
     * 登入（NestJS 真实后端：登录 + 身份 + 权限「三段式」组合）
     * 三段式登录的历史说明见 `docs/archive/srvf-api-integration-guide.md` §4。
     */
    async loginByUsername(data): Promise<LoginResult> {
      suspendRecentSession();
      const sessionEpoch = recentSessionEpoch.value;
      const attempt: NonNullable<typeof pendingLogin> = { epoch: sessionEpoch };
      pendingLogin = attempt;
      try {
        const res = await getLogin(data); // POST /api/auth/v1/login
        // 业务失败是 HTTP 4xx，axios 已 reject 进 catch；此处再防御性校验
        if (res?.code !== 0) {
          return Promise.reject(res?.message ?? "登录失败");
        }
        if (recentSessionEpoch.value !== sessionEpoch) {
          return Promise.reject("登录会话已变更");
        }
        const t = res.data;
        // gotcha B：expiresIn 是 "15m" 时长串，需现算 access 过期时间戳
        const expires = Date.now() + parseDurationMs(t.expiresIn);
        // 先落 token，后面两个 authed 请求才能带上 Authorization
        setToken({
          accessToken: t.accessToken,
          refreshToken: t.refreshToken,
          expires,
          refreshExpiresAt: t.refreshExpiresAt
        });
        attempt.refreshToken = t.refreshToken;
        // 身份 + 权限（两个 authed 端点并行取）
        const [meRes, permRes] = await Promise.all([
          getAdminMe(), // GET /api/admin/v1/me
          getMyPermissions() // GET /api/system/v1/authz/me/effective-permissions
        ]);
        if (recentSessionEpoch.value !== sessionEpoch) {
          return Promise.reject("登录会话已变更");
        }
        const current = getToken();
        if (!current?.accessToken) throw new Error("登录凭证已失效");
        if (current.refreshToken !== attempt.refreshToken) {
          return Promise.reject("登录会话已变更");
        }
        const me = meRes.data;
        const perm = permRes.data;
        // 组装进 user store 期望形状并持久化。
        // roles 用「系统角色」(me.role) 驱动静态菜单粗粒度门控
        //   （src/router/modules/srvf.ts 的 meta.roles 用的就是 SUPER_ADMIN/ADMIN）；
        //   真正的按钮级鉴权用 permissions[]（真实点格式码）。
        //
        // 权限出口换到 authz/me/effective-permissions 后，响应里不再有 RBAC 业务角色
        // (effectiveRoles)，故 roles 只剩系统角色。**门控不受影响**——全站 meta.roles
        // 与设置中心的 roles 判断取值只有 SUPER_ADMIN / ADMIN，本就来自 me.role；
        // 业务角色 code 过去只是附带进来在个人中心当标签展示。
        setToken({
          accessToken: current.accessToken,
          refreshToken: current.refreshToken,
          expires: current.expires,
          refreshExpiresAt: current.refreshExpiresAt,
          avatar: me.avatarKey ?? "",
          username: me.username,
          recentAccountId:
            meRes.code === 0 && permRes.code === 0 ? me.userId : undefined,
          nickname: me.nickname ?? me.username,
          roles: [me.role],
          permissions: perm.permissions
        });
        return res;
      } catch (error: any) {
        // 登录后续任一步（/me、/permissions）失败都要清理已经落盘的半截 token，
        // 否则会残留"cookie 里 token 有效、但 username/roles/permissions 为空"的幽灵登录态。
        const current = getToken();
        if (
          recentSessionEpoch.value === sessionEpoch &&
          (!attempt.refreshToken ||
            !current?.accessToken ||
            current.refreshToken === attempt.refreshToken)
        ) {
          this.username = "";
          this.nickname = "";
          this.avatar = "";
          this.roles = [];
          this.permissions = [];
          removeToken();
        }
        // gotcha A：业务体在 err.response.data.{code,message}
        return Promise.reject(
          error?.response?.data?.message ?? error?.message ?? error
        );
      } finally {
        if (pendingLogin === attempt) pendingLogin = undefined;
      }
    },
    /**
     * 登出：先尽力撤销后端 `refreshToken`（`POST /api/auth/v1/logout`，
     * 幂等且 best-effort——失败/超时也不阻塞前端清理，否则网络问题会让用户卡在退不出去），
     * 不 await：本地退出与后端撤销独立。
     */
    logOut() {
      if (!isCurrentSessionEpoch(recentSessionEpoch.value)) return;
      const refreshToken = getToken()?.refreshToken;
      this.clearLocalSession();
      if (refreshToken) logoutApi({ refreshToken }).catch(() => {});
    },
    /** Used by automatic expiration without revoking the server-side family. */
    clearLocalSession() {
      this.username = "";
      this.roles = [];
      this.permissions = [];
      removeToken();
      useMultiTagsStoreHook().handleTags("equal", [...routerArrays]);
      resetRouter();
      router.push("/login");
    },
    /** 刷新`token`（rotation：换发新 access + 新 refresh，并重算 expires） */
    async handRefreshToken(
      data: { refreshToken: string },
      sessionGeneration: string
    ): Promise<LoginResult> {
      const epoch = recentSessionEpoch.value;
      const { refreshToken } = data;
      if (!refreshToken || getToken()?.refreshToken !== refreshToken) {
        throw new Error("登录会话已变更");
      }
      const res = await refreshTokenApi(data);
      if (!isCurrentSessionEpoch(epoch)) {
        throw new Error("登录会话已变更");
      }
      if (res?.code !== 0) {
        throw new Error(res?.message ?? "刷新失败");
      }
      const t = res.data;
      const committed = setToken(
        {
          accessToken: t.accessToken,
          refreshToken: t.refreshToken,
          sessionGeneration,
          expires: Date.now() + parseDurationMs(t.expiresIn),
          refreshExpiresAt: t.refreshExpiresAt
        },
        refreshToken
      );
      if (!committed) throw new Error("登录会话已变更");
      // Keep the bootstrap bound to this attempt, not to another tab's cookie.
      if (
        pendingLogin?.epoch === epoch &&
        pendingLogin.refreshToken === refreshToken
      ) {
        pendingLogin.refreshToken = t.refreshToken;
      }
      return res;
    }
  }
});

export function useUserStoreHook() {
  return useUserStore(store);
}
