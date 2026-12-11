import type { AnnouncementImportRequest } from "@/api/srvf-announcement-import";

function normalizeRows<Row extends { realName?: string }>(
  rows: Row[] | undefined,
  group: string
): Row[] | undefined {
  if (!Array.isArray(rows)) return rows;

  return rows.map((row, index) => {
    if (!row || typeof row !== "object" || !Object.hasOwn(row, "displayName"))
      return row;

    const { displayName, ...fields } = row as Row & { displayName?: string };
    if (Object.hasOwn(fields, "realName") && fields.realName !== displayName)
      throw new Error(
        `${group}第 ${index + 1} 行的 realName 与 displayName 不一致，请核对姓名。`
      );
    return { ...fields, realName: displayName } as Row;
  });
}

/** 兼容旧公告 JSON。进入预览和执行接口的姓名字段统一为 realName。 */
export function normalizeAnnouncementImportNames(
  input: AnnouncementImportRequest
): AnnouncementImportRequest {
  const payload = { ...input };
  if (payload.positions)
    payload.positions = normalizeRows(payload.positions, "任职");
  if (payload.supervisions)
    payload.supervisions = normalizeRows(payload.supervisions, "分管");
  return payload;
}
