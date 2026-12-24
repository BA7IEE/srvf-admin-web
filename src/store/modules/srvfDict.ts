import { defineStore } from "pinia";
import { store } from "../utils";
import { getDictOptions } from "@/api/srvf-dict";
import { getMyGlobalPermissions } from "@/api/srvf-authz";
import {
  getToken,
  hasPerms,
  isCurrentSessionEpoch,
  recentSessionEpoch
} from "@/utils/auth";

let globalRead: {
  epoch: number;
  request: ReturnType<typeof getMyGlobalPermissions>;
} | null = null;

/** 工作台探测的是字典管理接口，组织内的同名权限不算全局授权。 */
export async function canReadDictionaryTypes() {
  const epoch = recentSessionEpoch.value;
  const canRead = () =>
    isCurrentSessionEpoch(epoch) && hasPerms("dict.read.type");
  if (!canRead()) return false;
  if (globalRead?.epoch !== epoch)
    globalRead = { epoch, request: getMyGlobalPermissions() };
  const active = globalRead;
  try {
    const { code, data } = await active.request;
    if (code !== 0 || !Array.isArray(data?.permissions))
      throw new Error("暂时无法核对字典权限");
    return canRead() && data.permissions.includes("dict.read.type");
  } finally {
    if (globalRead === active) globalRead = null;
  }
}

type OptionState = "ready" | "empty" | "forbidden" | "failed";
type SelectOption = { label: string; value: string };

function optionFailure(code?: number, status?: number): OptionState {
  if (code === 12001) return "empty";
  if (status === 403 || code === 30100) return "forbidden";
  return "failed";
}

const pendingOptions = new Map<string, Promise<OptionState>>();

type SrvfDictState = {
  epoch: number;
  byType: Record<string, Record<string, string>>;
  activeOptionsByType: Record<string, SelectOption[]>;
};

/** 业务选项按登录会话和类型缓存。停用条目仍可回显，但不供新选择。 */
export const useSrvfDictStore = defineStore("srvf-dict", {
  state: (): SrvfDictState => ({
    epoch: -1,
    byType: Object.create(null),
    activeOptionsByType: Object.create(null)
  }),
  getters: {
    label(state): (typeCode: string, code?: string | null) => string {
      return (typeCode, code) => {
        if (!code) return "—";
        if (!isCurrentSessionEpoch(state.epoch)) return code;
        const label = state.byType[typeCode]?.[code];
        return typeof label === "string" ? label : code;
      };
    },
    options(state): (typeCode: string) => SelectOption[] {
      return typeCode =>
        isCurrentSessionEpoch(state.epoch)
          ? (state.activeOptionsByType[typeCode] ?? [])
          : [];
    }
  },
  actions: {
    ensureType(typeCode: string): Promise<OptionState> {
      const epoch = recentSessionEpoch.value;
      if (this.epoch !== epoch) {
        this.epoch = epoch;
        this.byType = Object.create(null);
        this.activeOptionsByType = Object.create(null);
        pendingOptions.clear();
      }
      // 访问凭证到期时仍由现有 HTTP 层统一续签，避免首次加载误报无权。
      const token = getToken();
      if (
        !isCurrentSessionEpoch(epoch) ||
        (!token?.accessToken && !token?.refreshToken)
      )
        return Promise.resolve("forbidden");
      const cached = this.activeOptionsByType[typeCode];
      if (cached) return Promise.resolve(cached.length ? "ready" : "empty");
      const pending = pendingOptions.get(typeCode);
      if (pending) return pending;
      const task = getDictOptions(typeCode)
        .then(({ code, data }): OptionState => {
          if (!isCurrentSessionEpoch(epoch)) return "forbidden";
          if (code !== 0 || !Array.isArray(data)) return optionFailure(code);
          const options = data
            .filter(item => item.status === "ACTIVE")
            .map(item => ({ label: item.label, value: item.code }));
          this.byType[typeCode] = Object.fromEntries(
            data.map(item => [item.code, item.label])
          );
          this.activeOptionsByType[typeCode] = options;
          return options.length ? "ready" : "empty";
        })
        .catch((error: unknown) => {
          // 加载失败时保留原值，下次可重试。
          const response = (
            error as {
              response?: { status?: number; data?: { code?: number } };
            }
          )?.response;
          return optionFailure(response?.data?.code, response?.status);
        })
        .finally(() => {
          if (pendingOptions.get(typeCode) === task)
            pendingOptions.delete(typeCode);
        });
      pendingOptions.set(typeCode, task);
      return task;
    },
    async ensureTypes(typeCodes: string[]): Promise<void> {
      await Promise.all(typeCodes.map(code => this.ensureType(code)));
    }
  }
});

export function useSrvfDictStoreHook() {
  return useSrvfDictStore(store);
}
