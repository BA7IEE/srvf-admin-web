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
  refreshTokenApi,
  getLoginContext,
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
    async login(exchange: () => Promise<LoginResult>): Promise<LoginResult> {
      const before = getToken()?.refreshToken;
      suspendRecentSession();
      const sessionEpoch = recentSessionEpoch.value;
      const changed = () =>
        recentSessionEpoch.value !== sessionEpoch ||
        getToken()?.refreshToken !== before;

      const res = await exchange();
      const t = res?.data;
      if (
        res?.code !== 0 ||
        !t?.accessToken ||
        !t?.refreshToken ||
        !t?.refreshExpiresAt ||
        !t?.expiresIn
      )
        throw new Error("登录失败");

      try {
        if (changed()) throw new Error("登录会话已变更");
        const expires = Date.now() + parseDurationMs(t.expiresIn);
        const [meRes, permRes] = await getLoginContext(t.accessToken);
        if (changed()) throw new Error("登录会话已变更");
        const me = meRes.data;
        const perm = permRes.data;
        if (
          meRes.code !== 0 ||
          permRes.code !== 0 ||
          !me?.userId ||
          !me.username ||
          me.status !== "ACTIVE" ||
          !Array.isArray(perm?.permissions) ||
          expires <= Date.now()
        )
          throw new Error("未能确认当前身份和权限");

        // 身份和有效权限均由同一新会话读回后，才发布到共享 Cookie 和本地资料。
        setToken({
          accessToken: t.accessToken,
          refreshToken: t.refreshToken,
          expires,
          refreshExpiresAt: t.refreshExpiresAt,
          avatar: me.avatarKey ?? "",
          username: me.username,
          recentAccountId: me.userId,
          nickname: me.nickname ?? me.username,
          roles: [me.role],
          permissions: perm.permissions
        });
        return res;
      } catch (error) {
        // 只撤销本次未完成的续登。登录失败不能清除其他页签已经建立的会话。
        logoutApi({ refreshToken: t.refreshToken }).catch(() => {});
        if (getToken()?.refreshToken === t.refreshToken) {
          this.username = "";
          this.nickname = "";
          this.avatar = "";
          this.roles = [];
          this.permissions = [];
          removeToken();
        }
        throw error;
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
      return res;
    }
  }
});

export function useUserStoreHook() {
  return useUserStore(store);
}
