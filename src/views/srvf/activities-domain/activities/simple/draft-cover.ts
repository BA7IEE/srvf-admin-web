// 只在当前表单内保留文件和已确认的附件。封面失败不重发创建命令。
export function draftCover() {
  let confirmed: { id: string; owner: string; file: File } | undefined;
  return {
    clear() {
      confirmed = undefined;
    },
    async save(
      owner: string,
      file: File,
      upload: (id: string, file: File) => Promise<{ id: string }>,
      bind: (id: string, attachmentId: string) => Promise<{ code: number }>,
      current: () => boolean
    ) {
      if (!owner || !current()) throw Error();
      if (!confirmed || confirmed.owner !== owner || confirmed.file !== file) {
        const { id } = await upload(owner, file);
        if (!id || !current()) throw Error();
        confirmed = { id, owner, file };
      }
      const result = await bind(owner, confirmed.id);
      if (!current() || result.code !== 0) throw Error();
    }
  };
}

export function canSetCover(codes: string[]) {
  return (
    codes.includes("activity.update.record") &&
    codes.includes("attachment.upload.activity")
  );
}
