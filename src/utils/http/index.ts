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
import type { LoginResult } from "@/api/user";
import { message } from "@/utils/message";
import { getToken, formatToken, recentSessionEpoch } from "@/utils/auth";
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

const authEndpoints = ["/api/auth/v1/login", "/api/auth/v1/refresh"];

interface SessionRequestConfig extends PureHttpRequestConfig {
  authEpoch?: number;
  authRetry?: boolean;
}

class PureHttp {
  constructor() {
    this.httpInterceptorsRequest();
    this.httpInterceptorsResponse();
  }

  private static refreshFlight?: {
    epoch: number;
    refreshToken: string;
    result: Promise<LoginResult>;
  };

  /** 初始化配置对象 */
  private static initConfig: PureHttpRequestConfig = {};

  /** 保存当前`Axios`实例对象 */
  private static axiosInstance: AxiosInstance = Axios.create(defaultConfig);

  private static async refreshForSession(epoch: number, refreshToken: string) {
    let flight = PureHttp.refreshFlight;
    if (flight?.epoch !== epoch || flight.refreshToken !== refreshToken) {
      const result = useUserStoreHook()
        .handRefreshToken({ refreshToken })
        .catch(error => {
          if (
            epoch !== recentSessionEpoch.value ||
            getToken()?.refreshToken !== refreshToken
          ) {
            throw new CanceledError("登录会话已变更");
          }
          useUserStoreHook().logOut();
          message("登录已过期，请重新登录", { type: "warning" });
          throw error;
        })
        .finally(() => {
          if (PureHttp.refreshFlight?.result === result) {
            PureHttp.refreshFlight = undefined;
          }
        });
      flight = PureHttp.refreshFlight = { epoch, refreshToken, result };
    }

    const { data } = await flight.result;
    if (
      epoch !== recentSessionEpoch.value ||
      getToken()?.refreshToken !== data.refreshToken
    ) {
      throw new CanceledError("登录会话已变更");
    }
    return data;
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
        const data = getToken();
        const epoch = recentSessionEpoch.value;
        if (
          config.authRetry &&
          (config.authEpoch !== epoch ||
            config.headers["Authorization"] !== formatToken(data?.accessToken))
        ) {
          throw new CanceledError("登录会话已变更");
        }
        if (!data) return config;

        config.authEpoch = epoch;
        const expired = parseInt(data.expires) <= Date.now();
        const current = expired
          ? await PureHttp.refreshForSession(epoch, data.refreshToken)
          : data;
        if (
          epoch !== recentSessionEpoch.value ||
          current.refreshToken !== getToken()?.refreshToken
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
          if (epoch !== recentSessionEpoch.value) {
            return Promise.reject(new CanceledError("登录会话已变更"));
          }
          const stored = getToken();
          if (!stored?.refreshToken) {
            useUserStoreHook().logOut();
            return Promise.reject($error);
          }
          return PureHttp.refreshForSession(epoch, stored.refreshToken).then(
            rotated =>
              instance.request({
                ...config,
                authRetry: true,
                headers: {
                  ...config.headers,
                  Authorization: formatToken(rotated.accessToken)
                }
              } as SessionRequestConfig)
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
