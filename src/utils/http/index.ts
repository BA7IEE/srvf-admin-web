import Axios, {
  CanceledError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type CustomParamsSerializer
} from "axios";
import type {
  PureHttpError,
  RequestMethods,
  PureHttpResponse,
  PureHttpRequestConfig
} from "./types.d";
import { stringify } from "qs";
import { message } from "@/utils/message";
import {
  type DataInfo,
  getToken,
  formatToken,
  recentSessionEpoch,
  getSessionGeneration,
  isCurrentSessionEpoch
} from "@/utils/auth";
import { useUserStoreHook } from "@/store/modules/user";

// 相关配置请参考：www.axios-js.com/zh-cn/docs/#axios-request-config-1
const defaultConfig: AxiosRequestConfig = {
  // 请求超时时间
  timeout: 10000,
  headers: {
    Accept: "application/json, text/plain, */*",
    "Content-Type": "application/json",
    "X-Requested-With": "XMLHttpRequest"
  },
  // 数组格式参数序列化（https://github.com/axios/axios/issues/5142）
  paramsSerializer: {
    serialize: stringify as unknown as CustomParamsSerializer
  }
};

const authEndpoints = [
  "/api/auth/v1/login",
  "/api/auth/v1/login-sms/send-code",
  "/api/auth/v1/login-sms",
  "/api/auth/v1/login-wecom/authorize",
  "/api/auth/v1/login-wecom",
  "/api/auth/v1/refresh",
  "/api/auth/v1/logout"
];

interface SessionRequestConfig extends PureHttpRequestConfig {
  authEpoch?: number;
  authGeneration?: string;
  authRetry?: boolean;
}

class PureHttp {
  constructor() {
    this.httpInterceptorsRequest();
    this.httpInterceptorsResponse();
  }

  private static refreshFlight?: {
    epoch: number;
    generation: string;
    result: Promise<DataInfo<number>>;
  };

  /** 初始化配置对象 */
  private static initConfig: PureHttpRequestConfig = {};

  /** 保存当前`Axios`实例对象 */
  private static axiosInstance: AxiosInstance = Axios.create(defaultConfig);

  private static async readSession(epoch: number, generation?: string) {
    const before = getToken();
    if (!before || !isCurrentSessionEpoch(epoch)) {
      throw new CanceledError("登录会话已变更");
    }
    const observedGeneration = await getSessionGeneration(before);
    const current = getToken();
    if (
      !current ||
      !isCurrentSessionEpoch(epoch) ||
      (generation && generation !== observedGeneration) ||
      (current.refreshToken !== before.refreshToken &&
        (!observedGeneration ||
          current.sessionGeneration !== observedGeneration))
    ) {
      throw new CanceledError("登录会话已变更");
    }
    return { token: current, generation: observedGeneration };
  }

  private static async refreshForSession(
    epoch: number,
    generation: string | undefined,
    previousRefreshToken: string,
    rejectedAccess?: string
  ) {
    const locks = globalThis.navigator?.locks;
    if (!generation || !locks) {
      const warning = "此浏览器无法安全续签，请重新登录后继续";
      message(warning, { type: "warning", grouping: true });
      throw new Error(warning);
    }
    let flight = PureHttp.refreshFlight;
    if (flight?.epoch !== epoch || flight.generation !== generation) {
      const result = locks
        .request("srvf-admin-refresh", { mode: "exclusive" }, async () => {
          const { token } = await PureHttp.readSession(epoch, generation);
          if (
            token.accessToken &&
            token.expires > Date.now() &&
            (token.refreshToken !== previousRefreshToken ||
              (rejectedAccess &&
                formatToken(token.accessToken) !== rejectedAccess))
          )
            return token;
          try {
            await useUserStoreHook().handRefreshToken(
              { refreshToken: token.refreshToken },
              generation
            );
            return (await PureHttp.readSession(epoch, generation)).token;
          } catch (error) {
            const latest = (await PureHttp.readSession(epoch, generation))
              .token;
            if (latest.refreshToken !== token.refreshToken) {
              if (latest.accessToken && latest.expires > Date.now())
                return latest;
              throw new CanceledError("登录会话已变更");
            }
            if (
              !isCurrentSessionEpoch(epoch) ||
              getToken()?.refreshToken !== latest.refreshToken
            ) {
              throw new CanceledError("登录会话已变更");
            }
            // An uncertain rotation must not replay the old credential or revoke another tab's family.
            useUserStoreHook().clearLocalSession();
            message("登录暂时无法续签，请重新登录", { type: "warning" });
            throw error;
          }
        })
        .finally(() => {
          if (PureHttp.refreshFlight?.result === result)
            PureHttp.refreshFlight = undefined;
        });
      flight = PureHttp.refreshFlight = { epoch, generation, result };
    }
    await flight.result;
    const { token } = await PureHttp.readSession(epoch, generation);
    if (!token.accessToken) throw new CanceledError("登录会话已变更");
    return token;
  }

  /** 请求拦截 */
  private httpInterceptorsRequest(): void {
    PureHttp.axiosInstance.interceptors.request.use(
      async (config: SessionRequestConfig): Promise<any> => {
        // 优先判断post/get等方法是否传入回调，否则执行初始化设置等回调
        if (typeof config.beforeRequestCallback === "function") {
          config.beforeRequestCallback(config);
          return config;
        }
        if (PureHttp.initConfig.beforeRequestCallback) {
          PureHttp.initConfig.beforeRequestCallback(config);
          return config;
        }
        if (authEndpoints.some(url => config.url.endsWith(url))) return config;
        const epoch = recentSessionEpoch.value;
        if (!isCurrentSessionEpoch(epoch))
          throw new CanceledError("登录会话已变更");
        const initial = getToken();
        if (config.authRetry && (!initial || config.authEpoch !== epoch)) {
          throw new CanceledError("登录会话已变更");
        }
        if (!initial) return config;
        const { token: data, generation } = await PureHttp.readSession(
          epoch,
          config.authGeneration
        );
        config.authEpoch = epoch;
        config.authGeneration = generation;
        const expired = Number(data.expires) <= Date.now();
        if (config.authRetry && (expired || !data.accessToken)) {
          throw new CanceledError("登录会话已变更");
        }
        const current = expired
          ? await PureHttp.refreshForSession(
              epoch,
              generation,
              data.refreshToken
            )
          : data;
        const stored = getToken();
        if (
          !isCurrentSessionEpoch(epoch) ||
          current.refreshToken !== stored?.refreshToken
        ) {
          throw new CanceledError("登录会话已变更");
        }
        config.headers["Authorization"] = formatToken(current.accessToken);
        return config;
      },
      error => {
        return Promise.reject(error);
      }
    );
  }

  /** 响应拦截 */
  private httpInterceptorsResponse(): void {
    const instance = PureHttp.axiosInstance;
    instance.interceptors.response.use(
      (response: PureHttpResponse) => {
        const $config = response.config;
        // 优先判断post/get等方法是否传入回调，否则执行初始化设置等回调
        if (typeof $config.beforeResponseCallback === "function") {
          $config.beforeResponseCallback(response);
          return response.data;
        }
        if (PureHttp.initConfig.beforeResponseCallback) {
          PureHttp.initConfig.beforeResponseCallback(response);
          return response.data;
        }
        return response.data;
      },
      (error: PureHttpError) => {
        const $error = error;
        $error.isCancelRequest = Axios.isCancel($error);
        // 所有的响应异常 区分来源为取消请求/非取消请求
        if ($error.isCancelRequest) {
          return Promise.reject($error);
        }

        // 预检与 40100 共用当前会话的 rotation；登录/刷新本身不参与重试。
        const config = $error.config as SessionRequestConfig | undefined;
        const bizCode = ($error.response?.data as { code?: number } | undefined)
          ?.code;
        if (
          $error.response?.status === 401 &&
          bizCode === 40100 &&
          config &&
          !config.authRetry &&
          !authEndpoints.some(url => config.url?.endsWith(url))
        ) {
          const epoch = config.authEpoch;
          const generation = config.authGeneration;
          if (!isCurrentSessionEpoch(epoch) || !generation) {
            return Promise.reject(new CanceledError("登录会话已变更"));
          }
          const authorization = config.headers?.["Authorization"];
          const rejectedAccess =
            typeof authorization === "string" ? authorization : undefined;
          return PureHttp.readSession(epoch, generation).then(
            async ({ token }) => {
              if (!token.refreshToken) throw $error;
              await PureHttp.refreshForSession(
                epoch,
                generation,
                token.refreshToken,
                rejectedAccess
              );
              return instance.request({
                ...config,
                authRetry: true
              } as SessionRequestConfig);
            }
          );
        }

        return Promise.reject($error);
      }
    );
  }

  /** 通用请求工具函数 */
  public request<T>(
    method: RequestMethods,
    url: string,
    param?: AxiosRequestConfig,
    axiosConfig?: PureHttpRequestConfig
  ): Promise<T> {
    const config = {
      method,
      url,
      ...param,
      ...axiosConfig
    } as PureHttpRequestConfig;

    // 单独处理自定义请求/响应回调
    return new Promise((resolve, reject) => {
      PureHttp.axiosInstance
        .request(config)
        .then((response: undefined) => {
          resolve(response);
        })
        .catch(error => {
          reject(error);
        });
    });
  }

  /** 单独抽离的`post`工具函数 */
  public post<T, P>(
    url: string,
    params?: AxiosRequestConfig<P>,
    config?: PureHttpRequestConfig
  ): Promise<T> {
    return this.request<T>("post", url, params, config);
  }

  /** 单独抽离的`get`工具函数 */
  public get<T, P>(
    url: string,
    params?: AxiosRequestConfig<P>,
    config?: PureHttpRequestConfig
  ): Promise<T> {
    return this.request<T>("get", url, params, config);
  }
}

export const http = new PureHttp();
