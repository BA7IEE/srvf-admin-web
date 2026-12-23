export const fileFormats = new Map([
  ["image/jpeg", "照片（JPEG）"],
  ["image/png", "图片（PNG）"],
  ["image/webp", "网页图片（WebP）"],
  ["image/gif", "动图（GIF）"],
  ["application/pdf", "文档（PDF）"],
  ["application/msword", "文字文档（DOC）"],
  [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "文字文档（DOCX）"
  ],
  ["application/vnd.ms-excel", "表格（XLS）"],
  [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "表格（XLSX）"
  ],
  ["text/plain", "纯文本"],
  ["text/csv", "逗号分隔表格"],
  ["application/zip", "压缩文件"],
  ["video/mp4", "视频（MP4）"]
]);
export const attachmentOwners = new Map([
  ["activity", "活动"],
  ["member", "队员"],
  ["certificate", "证书"],
  ["contents", "图文内容"],
  ["User", "账号头像"],
  ["Member", "队员标准照"],
  ["registration_upload_sessions", "报名附件"]
]);
export const formatName = (format: string) =>
  fileFormats.get(format) ?? "其他文件格式";
export const ownerName = (owner: string) =>
  attachmentOwners.get(owner) ?? "其他归属";
