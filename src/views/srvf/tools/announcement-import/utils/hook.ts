import { bizErrorMessage } from "@/api/srvf-error";
import { ref, computed, watch } from "vue";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import {
  previewAnnouncementImport,
  executeAnnouncementImport,
  type AnnouncementImportRequest,
  type AnnouncementImportResult
} from "@/api/srvf-announcement-import";
import { normalizeAnnouncementImportNames } from "./payload";

export const ANNOUNCEMENT_IMPORT_PLACEHOLDER = `{
  "organizations": [
    { "code": "org-xx-brigade", "parentCode": "org-hq", "name": "XX大队" }
  ],
  "positions": [
    {
      "memberNo": "T0001",
      "realName": "张三",
      "orgCode": "org-xx-brigade",
      "positionCode": "captain",
      "startedAt": "2026-01-01T00:00:00.000Z"
    }
  ],
  "supervisions": [
    {
      "supervisorMemberNo": "T0001",
      "realName": "张三",
      "orgCode": "org-xx-brigade",
      "scopeMode": "TREE",
      "startedAt": "2026-01-01T00:00:00.000Z"
    }
  ]
}`;

/**
 * 公告导入一次性工具页 hook。preview 与 execute 必须作用于同一份 payload——
 * 文本框内容一旦在预览之后被修改，`canExecute` 立即失效，逼用户对当前内容重新预览。
 */
export function useAnnouncementImport() {
  const canPreview = hasPerms("announcement-import.preview.record");
  const canExecute = hasPerms("announcement-import.execute.record");

  const rawText = ref("");
  const parseError = ref("");
  const previewed = ref<{
    text: string;
    payload: AnnouncementImportRequest;
  } | null>(null);
  let previewRequest = 0;
  const previewing = ref(false);
  const executing = ref(false);
  const result = ref<
    (AnnouncementImportResult & { phase: "preview" | "executed" }) | null
  >(null);

  const readyToExecute = computed(
    () =>
      canExecute &&
      !previewing.value &&
      !executing.value &&
      previewed.value?.text === rawText.value.trim()
  );

  watch(
    () => rawText.value.trim(),
    () => {
      previewRequest++;
      previewed.value = null;
      previewing.value = false;
      result.value = null;
      parseError.value = "";
    },
    { flush: "sync" }
  );

  function parsePayload(text: string): AnnouncementImportRequest | null {
    parseError.value = "";
    if (!text) {
      parseError.value =
        "请粘贴结构化 JSON（organizations / positions / supervisions）";
      return null;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error: any) {
      parseError.value = `JSON 解析失败：${error?.message ?? "格式错误"}`;
      return null;
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      parseError.value =
        "JSON 顶层必须是对象（{ organizations, positions, supervisions }）";
      return null;
    }
    try {
      return normalizeAnnouncementImportNames(
        parsed as AnnouncementImportRequest
      );
    } catch (error: unknown) {
      parseError.value =
        error instanceof Error ? error.message : "无法核对姓名字段";
      return null;
    }
  }

  async function runPreview() {
    if (!canPreview || executing.value) return;
    const request = ++previewRequest;
    const text = rawText.value.trim();
    previewed.value = null;
    result.value = null;
    const payload = parsePayload(text);
    if (!payload) return;
    previewing.value = true;
    try {
      const { code, data } = await previewAnnouncementImport(payload);
      if (request !== previewRequest) return;
      if (code === 0) {
        result.value = { ...data, phase: "preview" };
        previewed.value = { text, payload };
      }
    } catch (error: any) {
      if (request === previewRequest) {
        message(bizErrorMessage(error, "预览失败"), { type: "error" });
      }
    } finally {
      if (request === previewRequest) previewing.value = false;
    }
  }

  async function runExecute() {
    const confirmed = previewed.value;
    if (!readyToExecute.value || !confirmed) return;
    executing.value = true;
    try {
      const { code, data } = await executeAnnouncementImport(confirmed.payload);
      if (code === 0) {
        // 编辑后即使又改回原文，也不能把上一次的回执算作当前预览。
        const samePreview = previewed.value === confirmed;
        previewed.value = null;
        if (samePreview) result.value = { ...data, phase: "executed" };
        const { ok, alreadyExists, blocked, needsManual } = data.summary;
        message(
          `${samePreview ? "执行完成" : "上一份内容已执行"}：成功 ${ok} · 已存在（跳过） ${alreadyExists} · 受阻 ${blocked} · 待人工 ${needsManual}`,
          { type: blocked || needsManual ? "warning" : "success" }
        );
      }
    } catch (error: any) {
      message(bizErrorMessage(error, "执行失败"), { type: "error" });
    } finally {
      executing.value = false;
    }
  }

  return {
    canPreview,
    canExecute,
    rawText,
    parseError,
    previewing,
    executing,
    result,
    readyToExecute,
    runPreview,
    runExecute
  };
}
