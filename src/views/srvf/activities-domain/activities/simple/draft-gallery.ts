export function draftGallery() {
  const uploaded = new WeakMap<File, { owner: string; id: string }>();
  let saving = false;
  return async (
    owner: string,
    files: File[],
    upload: (owner: string, file: File) => Promise<{ id: string }>,
    bind: (owner: string, ids: string[]) => Promise<{ code: number }>,
    current: () => boolean,
    progress: (count: number) => void
  ) => {
    if (!owner || !files.length || files.length > 20 || saving) throw Error();
    saving = true;
    try {
      const ids: string[] = [];
      for (const file of files) {
        if (!current()) throw Error();
        let item = uploaded.get(file);
        if (item?.owner !== owner) {
          const { id } = await upload(owner, file);
          if (!id || !current()) throw Error();
          item = { owner, id };
          uploaded.set(file, item);
        }
        ids.push(item.id);
        progress(ids.length);
      }
      if (!current() || new Set(ids).size !== ids.length) throw Error();
      const result = await bind(owner, ids);
      if (!current() || result.code !== 0) throw Error();
    } finally {
      saving = false;
    }
  };
}
