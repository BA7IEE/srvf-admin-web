import { defineStore } from "pinia";
import { store } from "../utils";
import { getDictTypes, getDictItems } from "@/api/srvf-dict";
import { getMyGlobalPermissions } from "@/api/srvf-authz";
import {
  hasPerms,
  isCurrentSessionEpoch,
  recentSessionEpoch
} from "@/utils/auth";
import { fetchAllPages } from "@/srvf-kit/composables/fetchAllPages";

/**
 * SRVF 字典标签解析器（共享、load-once 缓存）。
 *
 * 字典条目停用后，既有记录仍需显示名称。下拉仅提供启用条目。
 * 标签文案**只**来自后端字典本身（红线 1~4，不前端臆造）；标签颜色是纯前端展示选择，
 * 由各页自行按 code 给小映射，不进本 store。
 *
 * 复用 `@/api/srvf-dict` 只读端点，沿用队员页 member_grade 懒加载范式。
 * formatter / slot 读响应式 `byType`，异步加载完成后表格自动重渲染；
 * 加载中 / 查不到 / 无 dict 读权限 / 后端不可达 → 静默退化为原 code（不报错）。
 */

const hasDictPermissions = () =>
  hasPerms("dict.read.type") && hasPerms("dict.read.item");
const canUseSession = (epoch: number) =>
  isCurrentSessionEpoch(epoch) && hasDictPermissions();

// 登录返回的权限还包含组织及任职授权，字典接口只接受全局权限。
let indexRequest: Promise<Map<string, string> | null> | null = null;
const itemsPromise = new Map<string, Promise<void>>();

let globalRead: {
  epoch: number;
  request: ReturnType<typeof getMyGlobalPermissions>;
} | null = null;

/** 首页只查类型数量，表单下拉还需要条目权限。网络失败交给原页面的重试逻辑。 */
export async function canReadDictionary(scope: "type" | "options") {
  const epoch = recentSessionEpoch.value;
  const effective = () =>
    scope === "type" ? hasPerms("dict.read.type") : hasDictPermissions();
  if (!effective() || !isCurrentSessionEpoch(epoch)) return false;
  if (globalRead?.epoch !== epoch)
    globalRead = { epoch, request: getMyGlobalPermissions() };
  const active = globalRead;
  try {
    const { code, data } = await active.request;
    if (code !== 0 || !Array.isArray(data?.permissions))
      throw new Error("暂时无法核对字典权限");
    return (
      isCurrentSessionEpoch(epoch) &&
      effective() &&
      data.permissions.includes("dict.read.type") &&
      (scope === "type" || data.permissions.includes("dict.read.item"))
    );
  } finally {
    if (globalRead === active) globalRead = null;
  }
}

async function readTypeIndex(epoch: number) {
  if (!(await canReadDictionary("options")) || !canUseSession(epoch))
    return null;
  const { code, data } = await getDictTypes({
    status: "ACTIVE",
    pageSize: 100
  });
  if (code !== 0 || !canUseSession(epoch)) return null;
  return new Map(data.items.map(t => [t.code, t.id] as const));
}

function loadTypeIndex(epoch: number) {
  if (!indexRequest) {
    const request = readTypeIndex(epoch).catch(() => null);
    indexRequest = request;
    void request.then(index => {
      if (!index && indexRequest === request) indexRequest = null;
    });
  }
  return indexRequest;
}

type DictOption = { label: string; value: string };

type SrvfDictState = {
  epoch: number;
  byType: Record<string, Record<string, string>>;
  activeOptionsByType: Record<string, DictOption[]>;
};

export const useSrvfDictStore = defineStore("srvf-dict", {
  state: (): SrvfDictState => ({
    epoch: -1,
    byType: {},
    activeOptionsByType: {}
  }),
  getters: {
    /**
     * `(typeCode, code) → 中文 label`。读响应式 `byType`，加载完成后随之重渲染。
     * 未加载 / 查不到 → 退化为原 code；空值 → 「—」。
     */
    label(state): (typeCode: string, code?: string | null) => string {
      return (typeCode, code) => {
        if (code === undefined || code === null || code === "") return "—";
        if (!canUseSession(state.epoch)) return code;
        return state.byType[typeCode]?.[code] ?? code;
      };
    },
    /**
     * `(typeCode) → [{ label, value }]` 表单下拉选项，直接复用 `ensureType(s)` 已加载的条目
     * （value=后端 item code，label=中文）；顺序沿用后端返回顺序（sortOrder）。
     * 未加载 / 查不到该类型 → 返回空数组（调用页据此把下拉退化为文本输入，不臆造 code）。
     */
    options(state): (typeCode: string) => DictOption[] {
      return typeCode =>
        canUseSession(state.epoch)
          ? (state.activeOptionsByType[typeCode] ?? [])
          : [];
    }
  },
  actions: {
    /**
     * 懒加载某字典类型的启用与停用条目（load-once + 请求去重）。
     * 读取标签需要类型和条目两项权限。缺权限时不请求、不缓存空结果。
     * 查不到 type 或后端不可达时，formatter 退化为原 code。
     */
    ensureType(typeCode: string): Promise<void> {
      const epoch = recentSessionEpoch.value;
      if (this.epoch !== epoch) {
        this.epoch = epoch;
        this.byType = {};
        this.activeOptionsByType = {};
        indexRequest = null;
        itemsPromise.clear();
      }
      if (!canUseSession(epoch)) return Promise.resolve();
      if (this.byType[typeCode]) return Promise.resolve();
      const pending = itemsPromise.get(typeCode);
      if (pending) return pending;
      const task = loadTypeIndex(epoch)
        .then(async index => {
          if (!index || !canUseSession(epoch)) return;
          const typeId = index.get(typeCode);
          if (!typeId) {
            this.byType[typeCode] = {};
            return;
          }
          const { items } = await fetchAllPages(async (page, pageSize) => {
            if (!canUseSession(epoch)) throw new Error("登录状态已改变");
            const response = await getDictItems({ typeId, page, pageSize });
            if (response.code !== 0) throw new Error("字典条目读取失败");
            return response;
          });
          if (!canUseSession(epoch)) return;
          this.byType[typeCode] = Object.fromEntries(
            items.map(({ code, label }) => [code, label])
          );
          this.activeOptionsByType[typeCode] = items
            .filter(({ status }) => status === "ACTIVE")
            .map(({ code, label }) => ({ label, value: code }));
        })
        .catch(() => {
          // 读取失败时保留原值，允许下次打开页面重试。
        })
        .finally(() => {
          if (itemsPromise.get(typeCode) === task)
            itemsPromise.delete(typeCode);
        });
      itemsPromise.set(typeCode, task);
      return task;
    },
    /** 批量预热多个字典类型（并发；各自 load-once） */
    ensureTypes(typeCodes: string[]): Promise<void> {
      return Promise.all(typeCodes.map(c => this.ensureType(c))).then(
        () => undefined
      );
    }
  }
});

export function useSrvfDictStoreHook() {
  return useSrvfDictStore(store);
}
