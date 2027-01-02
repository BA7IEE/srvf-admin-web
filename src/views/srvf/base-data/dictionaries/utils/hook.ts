import { computed, onScopeDispose, ref, watch } from "vue";
import {
  hasPerms,
  recentSessionEpoch,
  isCurrentSessionEpoch
} from "@/utils/auth";
import { fetchAllPages } from "@/srvf-kit";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  getDictTypes,
  createDictType,
  updateDictType,
  deleteDictType,
  updateDictTypeStatus,
  getDictItemTree,
  createDictItem,
  updateDictItem,
  deleteDictItem,
  updateDictItemStatus,
  type DictTypeItem,
  type DictItem,
  type DictItemTreeNode
} from "@/api/srvf-dict";

type Action = "新建" | "编辑" | "启用" | "停用" | "删除";
type Operation = {
  action: Action;
  item: boolean;
  owner: DictTypeItem | null;
  row?: DictTypeItem | DictItem;
  model: {
    isEdit: boolean;
    typeLabel: string;
    code: string;
    label: string;
    sortOrder: number;
    parentId: string | null;
  };
};

function flatten(tree: DictItemTreeNode[]): DictItemTreeNode[] {
  return tree.flatMap(node => [node, ...flatten(node.children)]);
}

function same(a: DictTypeItem | undefined, b: DictTypeItem) {
  return (
    a?.id === b.id &&
    a.code === b.code &&
    a.label === b.label &&
    a.status === b.status &&
    a.sortOrder === b.sortOrder &&
    a.updatedAt === b.updatedAt
  );
}

export function useDictTypes() {
  const session = recentSessionEpoch.value;
  const canRead = computed(
    () => isCurrentSessionEpoch(session) && hasPerms("dict.read.type")
  );
  const canReadItem = computed(
    () => canRead.value && hasPerms("dict.read.item")
  );
  const canCreateType = computed(() => hasPerms("dict.create.type"));
  const canUpdateType = computed(() => hasPerms("dict.update.type"));
  const canDeleteType = computed(() => hasPerms("dict.delete.type"));
  const canCreateItem = computed(() => hasPerms("dict.create.item"));
  const canUpdateItem = computed(() => hasPerms("dict.update.item"));
  const canDeleteItem = computed(() => hasPerms("dict.delete.item"));
  const typeList = ref<DictTypeItem[]>([]);
  const typeLoading = ref(false);
  const typeKeyword = ref("");
  const typeError = ref("");
  const selectedType = ref<DictTypeItem | null>(null);
  const itemTree = ref<DictItemTreeNode[]>([]);
  const itemLoading = ref(false);
  const itemError = ref("");
  const dialog = ref<Operation | null>(null);
  const saving = ref(false);
  const receipt = ref<{ ok: boolean; text: string } | null>(null);
  let typeVersion = 0;
  let itemVersion = 0;
  let active = true;
  let lastId: string | undefined;
  let context = 0;

  const filteredTypeList = computed(() => {
    const kw = typeKeyword.value.trim().toLowerCase();
    return typeList.value.filter(t =>
      [t.label, t.code].some(value => value.toLowerCase().includes(kw))
    );
  });

  function clearItems() {
    itemVersion++;
    itemLoading.value = false;
    itemError.value = "";
    itemTree.value = [];
    dialog.value = null;
    receipt.value = null;
  }

  function reset() {
    typeVersion++;
    typeLoading.value = false;
    typeError.value = "";
    typeList.value = [];
    selectedType.value = null;
    clearItems();
  }

  watch(
    [
      canRead,
      canReadItem,
      canCreateType,
      canUpdateType,
      canDeleteType,
      canCreateItem,
      canUpdateItem,
      canDeleteItem
    ],
    () => {
      context++;
      dialog.value = null;
      receipt.value = null;
      if (!canRead.value) {
        typeKeyword.value = "";
        lastId = undefined;
        reset();
      } else if (!canReadItem.value) clearItems();
    },
    { flush: "sync" }
  );
  onScopeDispose(() => {
    active = false;
    reset();
  });

  async function readTypes(version: number) {
    const { items, total } = await fetchAllPages<DictTypeItem>(
      async (page, pageSize) => {
        if (!canRead.value || version !== typeVersion) throw Error();
        const result = await getDictTypes({ page, pageSize });
        if (result.code !== 0) throw Error();
        return result;
      },
      { pageSize: 100, maxPages: 50 }
    );
    if (
      items.some(t => !t.id) ||
      items.length !== total ||
      new Set(items.map(t => t.id)).size !== total
    )
      throw Error();
    return items;
  }

  async function readItems(typeId: string) {
    const { code, data } = await getDictItemTree({ typeId });
    if (code !== 0 || !Array.isArray(data)) throw Error();
    const rows = flatten(data);
    if (
      rows.some(row => row.typeId !== typeId || !row.id) ||
      new Set(rows.map(row => row.id)).size !== rows.length
    )
      throw Error();
    return data;
  }

  async function fetchItems(internal = false) {
    const owner = selectedType.value;
    if (!active || saving.value || typeLoading.value) return;
    if (!internal) context++;
    clearItems();
    if (!owner || !canReadItem.value) return;
    const version = itemVersion;
    itemLoading.value = true;
    try {
      const tree = await readItems(owner.id);
      if (version === itemVersion) itemTree.value = tree;
    } catch (error) {
      if (version === itemVersion)
        itemError.value = bizErrorMessage(error, "读取选项失败");
    } finally {
      if (version === itemVersion) itemLoading.value = false;
    }
  }

  async function fetchTypes() {
    if (!active || saving.value || !canRead.value) return;
    context++;
    const id = selectedType.value?.id ?? lastId;
    reset();
    const version = typeVersion;
    typeLoading.value = true;
    try {
      const all = await readTypes(version);
      if (version !== typeVersion) return;
      typeList.value = all;
      selectedType.value = all.find(t => t.id === id) ?? null;
      lastId = selectedType.value?.id;
    } catch (error) {
      if (version === typeVersion)
        typeError.value = bizErrorMessage(error, "读取分类失败");
    } finally {
      if (version === typeVersion) typeLoading.value = false;
    }
    if (version === typeVersion && selectedType.value) await fetchItems(true);
  }

  function selectType(row: DictTypeItem) {
    if (!canRead.value || !typeList.value.includes(row) || saving.value) return;
    if (selectedType.value === row && !itemError.value) return;
    lastId = row.id;
    selectedType.value = row;
    return fetchItems();
  }

  function allowed(item: boolean, action: Action) {
    const verb =
      action === "新建" ? "create" : action === "删除" ? "delete" : "update";
    return (
      active &&
      canRead.value &&
      (!item || canReadItem.value || action === "新建") &&
      hasPerms(`dict.${verb}.${item ? "item" : "type"}`)
    );
  }

  function open(item: boolean, action: Action, row?: DictTypeItem | DictItem) {
    const owner = selectedType.value;
    if (
      !allowed(item, action) ||
      saving.value ||
      typeLoading.value ||
      dialog.value ||
      (action === "新建") !== !row ||
      (item && (!owner || itemLoading.value || itemError.value)) ||
      (row &&
        (item
          ? !(
              "typeId" in row &&
              row.typeId === owner?.id &&
              flatten(itemTree.value).some(node => node === row)
            )
          : !typeList.value.includes(row)))
    )
      return;
    context++;
    receipt.value = null;
    dialog.value = {
      action,
      item,
      owner: item ? owner : null,
      row,
      model: {
        isEdit: !!row,
        typeLabel: owner ? `${owner.label}（${owner.code}）` : "",
        code: row?.code ?? "",
        label: row?.label ?? "",
        sortOrder: row?.sortOrder ?? 0,
        parentId: row && "parentId" in row ? row.parentId : null
      }
    };
  }

  function current(op: Operation) {
    return (
      dialog.value === op &&
      allowed(op.item, op.action) &&
      (!op.item || op.owner === selectedType.value)
    );
  }

  // 先核对弹窗打开时的对象。接口没有版本条件，最终并发裁决仍在服务端。
  async function unchanged(op: Operation, original: Operation) {
    const { row, owner, model } = op;
    const all = await readTypes(typeVersion);
    if (!current(original)) return false;
    if (!owner)
      return (
        !row ||
        same(
          all.find(t => t.id === row.id),
          row
        )
      );
    if (
      !same(
        all.find(t => t.id === owner.id),
        owner
      )
    )
      return false;
    if (!row && !model.parentId) return true;
    if (!canReadItem.value) return false;
    const nodes = flatten(await readItems(owner.id));
    if (!row) {
      const parent = flatten(itemTree.value).find(
        node => node.id === model.parentId
      );
      return (
        !!parent &&
        same(
          nodes.find(node => node.id === model.parentId),
          parent
        )
      );
    }
    const found = nodes.find(node => node.id === row.id);
    return (
      same(found, row) && "parentId" in row && found?.parentId === row.parentId
    );
  }

  function write({ action, owner, row, model }: Operation) {
    const fields = { label: model.label, sortOrder: model.sortOrder };
    if (!row) {
      const body = { ...fields, code: model.code };
      return owner
        ? createDictItem({
            ...body,
            typeId: owner.id,
            parentId: model.parentId ?? undefined
          })
        : createDictType(body);
    }
    if (action === "删除")
      return owner ? deleteDictItem(row.id) : deleteDictType(row.id);
    if (action === "编辑")
      return owner
        ? updateDictItem(row.id, fields)
        : updateDictType(row.id, fields);
    const status = action === "启用" ? "ACTIVE" : "INACTIVE";
    return owner
      ? updateDictItemStatus(row.id, status)
      : updateDictTypeStatus(row.id, status);
  }

  function matches(op: Operation, value: DictTypeItem | DictItem) {
    const { action, model, row, owner } = op;
    if (!value.id || (row && row.id !== value.id) || value.code !== model.code)
      return false;
    if (
      owner &&
      (!("typeId" in value) ||
        value.typeId !== owner.id ||
        value.parentId !== model.parentId)
    )
      return false;
    if (action === "删除") return true;
    if (value.label !== model.label || value.sortOrder !== model.sortOrder)
      return false;
    if (action === "启用") return value.status === "ACTIVE";
    if (action === "停用") return value.status === "INACTIVE";
    return row ? row.status === value.status : value.status === "ACTIVE";
  }

  async function submit(original: Operation) {
    if (!original || saving.value || !current(original)) return;
    saving.value = true;
    const op = {
      ...original,
      model: { ...original.model, parentId: original.model.parentId ?? null }
    };
    const { owner, model, row, action } = op;
    const target =
      (owner ? model.typeLabel + " / " : "分类 ") +
      `${model.label}（${model.code}）`;
    let verifiedRead = false;
    let sent = false;
    let ok = false;
    let hint = "当前内容已变化，请重新核对";
    try {
      const valid = await unchanged(op, original);
      if (!current(original)) return;
      if (valid) {
        sent = true;
        hint = "结果未核实，请先重新读取，勿直接重复提交";
        const { code, data } = await write(op);
        if (!current(original)) return;
        const deleting = action === "删除";
        const accepted =
          code === 0 && (data ? matches(op, data) : deleting && data === null);
        const id = row?.id ?? data?.id;
        if (owner && canReadItem.value) {
          const tree = await readItems(owner.id);
          if (!current(original)) return;
          verifiedRead = true;
          itemTree.value = tree;
          const found = flatten(tree).find(node => node.id === id);
          ok = accepted && (deleting ? !found : !!found && matches(op, found));
        } else if (!owner) {
          const all = await readTypes(typeVersion);
          if (!current(original)) return;
          verifiedRead = true;
          typeList.value = all;
          selectedType.value =
            all.find(t => t.id === selectedType.value?.id) ?? null;
          lastId = selectedType.value?.id;
          if (!selectedType.value) itemTree.value = [];
          const found = all.find(t => t.id === id);
          ok = accepted && (deleting ? !found : !!found && matches(op, found));
          if (ok && !row && found) {
            typeKeyword.value = "";
            selectedType.value = found;
            lastId = found.id;
          }
        } else {
          hint = "没有查看选项权限，无法核对提交结果";
        }
      }
    } catch (error) {
      hint =
        bizErrorMessage(error, sent ? "提交结果未核实" : "核对失败，未提交") +
        "。请先重新读取";
    } finally {
      saving.value = false;
      if (current(original)) {
        dialog.value = null;
        const refresh =
          !sent || (!verifiedRead && !owner)
            ? fetchTypes()
            : !owner || !verifiedRead
              ? fetchItems()
              : undefined;
        const token = context;
        await refresh;
        if (
          active &&
          canRead.value &&
          context === token &&
          (!owner || selectedType.value?.id === owner.id)
        )
          receipt.value = {
            ok,
            text: `${target} · ${ok ? action + "成功，已核对" : hint}`
          };
      }
    }
  }

  function leave() {
    context++;
    reset();
  }

  function dismiss() {
    if (!saving.value) dialog.value = null;
  }

  function toggle(status: string) {
    return status === "ACTIVE" ? "停用" : "启用";
  }

  return {
    canRead,
    canReadItem,
    canCreateType,
    canUpdateType,
    canDeleteType,
    canCreateItem,
    canUpdateItem,
    canDeleteItem,
    typeLoading,
    typeKeyword,
    filteredTypeList,
    selectedType,
    fetchTypes,
    selectType,
    typeError,
    itemTree,
    itemLoading,
    itemError,
    fetchItems: () => fetchItems(),
    dialog,
    saving,
    receipt,
    submit,
    dismiss,
    leave,
    openTypeDialog: (action: "新建" | "编辑", row?: DictTypeItem) =>
      open(false, action, row),
    openItemDialog: (action: "新建" | "编辑", row?: DictItem) =>
      open(true, action, row),
    handleToggleTypeStatus: (row: DictTypeItem) =>
      open(false, toggle(row.status), row),
    handleToggleItemStatus: (row: DictItem) =>
      open(true, toggle(row.status), row),
    handleDeleteType: (row: DictTypeItem) => open(false, "删除", row),
    handleDeleteItem: (row: DictItem) => open(true, "删除", row)
  };
}
