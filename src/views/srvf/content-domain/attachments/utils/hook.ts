import { bizErrorMessage } from "@/api/srvf-error";
import { contentBizErrorMessage } from "@/api/srvf-content";
import { computed, reactive, ref } from "vue";
import dayjs from "dayjs";
import { ElMessageBox } from "element-plus";
import type { PaginationProps } from "@pureadmin/table";
import { message } from "@/utils/message";
import { useLibraryAccess } from "./access";
import {
  getAttachmentById,
  getAttachments,
  getAttachmentsByOwner,
  updateAttachment,
  deleteAttachment,
  attachmentBizErrorMessage,
  uploadAttachment,
  ACCESS_LEVEL_LABEL,
  ACCESS_LEVEL_TAG,
  type Attachment,
  type AttachmentAccessLevel,
  type UpdateAttachmentBody
} from "@/api/srvf-attachment";
import {
  getTypeConfigs,
  type AttachmentTypeConfig
} from "@/api/srvf-attachment-config";

/** 字节数 → 人类可读（本页专用，未见既有共享工具）。 */
export function formatBytes(bytes: number) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function emptyFilters() {
  return {
    ownerType: "",
    ownerId: "",
    uploadedBy: "",
    mime: "",
    accessLevel: "" as AttachmentAccessLevel | ""
  };
}

export type AttachmentFilters = ReturnType<typeof emptyFilters>;
export const COMMON_OWNER_TYPES: ReadonlyArray<[string, string]> = [
  ["activity", "活动"],
  ["member", "队员"],
  ["certificate", "证书"]
];

export function useAttachments() {
  const dataList = ref<Attachment[]>([]);
  const loading = ref(false);
  const pagination = reactive<PaginationProps>({
    total: 0,
    pageSize: 20,
    currentPage: 1,
    background: true
  });

  const filters = reactive(emptyFilters());
  let appliedFilters = emptyFilters();
  let searchVersion = 0;

  const columns: TableColumnList = [
    { label: "文件名", prop: "originalName", minWidth: 180, align: "left" },
    {
      label: "归属类型",
      prop: "ownerType",
      minWidth: 100,
      align: "left",
      formatter: (row: Attachment) =>
        typeConfigs.value.find(type => type.code === row.ownerType)
          ?.displayName ||
        COMMON_OWNER_TYPES.find(([code]) => code === row.ownerType)?.[1] ||
        "其他归属"
    },
    {
      label: "归属编号",
      align: "left",
      minWidth: 180,
      hide: true,
      formatter: (row: Attachment) => `${row.ownerType} / ${row.ownerId}`
    },
    {
      label: "文件格式",
      align: "left",
      prop: "mime",
      minWidth: 140,
      hide: true
    },
    {
      label: "大小",
      align: "right",
      minWidth: 90,
      formatter: (row: Attachment) => formatBytes(row.size)
    },
    {
      label: "访问级别",
      prop: "accessLevel",
      minWidth: 90,
      slot: "accessLevel"
    },
    {
      label: "标签",
      align: "left",
      minWidth: 120,
      formatter: (row: Attachment) =>
        row.tags.length ? row.tags.join("、") : "—"
    },
    {
      label: "上传人",
      align: "left",
      minWidth: 100,
      formatter: (row: Attachment) => row.originalUploaderName || "未记录"
    },
    {
      label: "上传账号编号",
      align: "left",
      prop: "uploadedBy",
      minWidth: 160,
      hide: true
    },
    {
      label: "上传时间",
      align: "left",
      minWidth: 160,
      formatter: (row: Attachment) =>
        row.uploadedAt
          ? dayjs(row.uploadedAt).format("YYYY-MM-DD HH:mm:ss")
          : "—"
    },
    { label: "操作", fixed: "right", width: 236, slot: "operation" }
  ];

  function accessLevelLabel(level: AttachmentAccessLevel | null) {
    return level ? ACCESS_LEVEL_LABEL[level] : "—";
  }
  function accessLevelTag(level: AttachmentAccessLevel | null) {
    return level ? ACCESS_LEVEL_TAG[level] : "info";
  }

  const libraryAccess = useLibraryAccess();
  const typeConfigs = ref<AttachmentTypeConfig[]>([]);
  const uploadTypes = computed(() =>
    typeConfigs.value.filter(type => canUpload(type.code))
  );

  const previewRow = ref<Attachment | null>(null);
  const previewUrl = ref("");
  const previewFailed = ref(false);
  let previewVersion = 0;
  function canPreview(row: Attachment) {
    return /^image\/(png|jpeg|gif|webp)$/i.test(row.mime);
  }
  function closePreview() {
    ++previewVersion;
    previewRow.value = null;
    previewUrl.value = "";
    previewFailed.value = false;
  }
  async function openPreview(row: Attachment) {
    if (!libraryAccess.allowed.value || !canPreview(row)) return;
    const current = dataList.value.find(item => item.id === row.id);
    if (!current || !canPreview(current)) return;
    closePreview();
    const version = previewVersion;
    previewRow.value = current;
    try {
      // 列表可能已经打开很久。按当前身份重新取临时链接，直接在图片元素内展示。
      const { code, data } = await getAttachmentById(current.id);
      if (version !== previewVersion) return;
      if (
        code === 0 &&
        data?.id === current.id &&
        data.ownerType === current.ownerType &&
        data.ownerId === current.ownerId &&
        canPreview(data) &&
        data.accessUrl
      ) {
        previewUrl.value = data.accessUrl;
        current.accessUrl = data.accessUrl;
      } else {
        previewFailed.value = true;
      }
    } catch {
      if (version === previewVersion) previewFailed.value = true;
    }
  }
  let configVersion = 0;
  function clearLibrary() {
    ++configVersion;
    closePreview();
    ++searchVersion;
    libraryAccess.clear();
    dataList.value = [];
    typeConfigs.value = [];
    pagination.total = 0;
    uploadVisible.value = false;
    editVisible.value = false;
    editTarget.value = null;
    loading.value = false;
  }
  async function reloadLibrary() {
    clearLibrary();
    if (!(await libraryAccess.refresh())) return;
    if (appliedFilters.ownerType && !canView(appliedFilters.ownerType)) {
      Object.assign(filters, emptyFilters());
      appliedFilters = emptyFilters();
      pagination.currentPage = 1;
    }
    await Promise.all([loadTypeConfigs(), onSearch()]);
  }
  async function loadTypeConfigs() {
    if (
      !libraryAccess.allowed.value ||
      !libraryAccess.has("attachment-config.read.type")
    )
      return;
    const seq = ++configVersion;
    try {
      const { code, data } = await getTypeConfigs({
        pageSize: 50,
        status: "ACTIVE"
      });
      if (seq === configVersion && code === 0) typeConfigs.value = data.items;
    } catch {
      // 类型配置仅用于填充上传对话框的下拉，取不到不影响列表主功能
    }
  }

  async function onSearch() {
    if (!libraryAccess.allowed.value) return;
    closePreview();
    const search = ++searchVersion;
    const { ownerType, ownerId, uploadedBy, mime, accessLevel } =
      appliedFilters;
    const page = pagination.currentPage;
    const pageSize = pagination.pageSize;
    loading.value = true;
    try {
      const ownerOnly =
        ownerType && ownerId && !uploadedBy && !mime && !accessLevel;
      const { code, data } = ownerOnly
        ? await getAttachmentsByOwner({
            ownerType,
            ownerId,
            page,
            pageSize
          })
        : await getAttachments({
            ownerType: ownerType || undefined,
            ownerId: ownerId || undefined,
            uploadedBy: uploadedBy || undefined,
            mime: mime || undefined,
            accessLevel: accessLevel || undefined,
            page,
            pageSize
          });
      if (search !== searchVersion) return;
      if (code === 0) {
        dataList.value = data.items;
        pagination.total = data.total;
        pagination.pageSize = data.pageSize;
        pagination.currentPage = data.page;
      }
    } catch (error: any) {
      if (search === searchVersion) {
        message(bizErrorMessage(error, "加载附件列表失败"), { type: "error" });
      }
    } finally {
      if (search === searchVersion) loading.value = false;
    }
  }

  function onFilterChange() {
    appliedFilters = {
      ownerType: filters.ownerType.trim(),
      ownerId: filters.ownerId.trim(),
      uploadedBy: filters.uploadedBy.trim(),
      mime: filters.mime.trim(),
      accessLevel: filters.accessLevel
    };
    pagination.currentPage = 1;
    onSearch();
  }
  function resetFilters() {
    Object.assign(filters, emptyFilters());
    onFilterChange();
  }
  function handleSizeChange(val: number) {
    pagination.pageSize = val;
    onSearch();
  }
  function handleCurrentChange(val: number) {
    pagination.currentPage = val;
    onSearch();
  }

  function canView(ownerType: string) {
    return libraryAccess.check(ownerType, "view");
  }
  function canUpload(ownerType: string) {
    return libraryAccess.check(ownerType, "upload");
  }
  function canUpdate(ownerType: string) {
    return libraryAccess.check(ownerType, "update");
  }
  function canDelete(ownerType: string) {
    return libraryAccess.check(ownerType, "delete");
  }

  /* -------------------- 上传：先填归属，再拖拽/选文件即传（镜像 content-media.vue 的 http-request 直传） -------------------- */
  const uploadVisible = ref(false);
  const uploading = ref(false);
  const uploadForm = reactive({ ownerType: "", ownerId: "" });

  function openUpload() {
    if (!uploadTypes.value.length) return;
    uploadForm.ownerType = "";
    uploadForm.ownerId = "";
    uploadVisible.value = true;
  }

  async function customUpload(opt: { file: File }) {
    if (!uploadForm.ownerType || !uploadForm.ownerId) {
      message("请先选择归属类型并填写归属对象 id", { type: "warning" });
      return;
    }
    if (!uploadTypes.value.some(type => type.code === uploadForm.ownerType)) {
      message("当前无法上传这类附件，请刷新后重试", { type: "warning" });
      return;
    }
    uploading.value = true;
    try {
      await uploadAttachment(
        uploadForm.ownerType,
        uploadForm.ownerId,
        opt.file
      );
      message("上传成功", { type: "success" });
      pagination.currentPage = 1;
      await onSearch();
    } catch (error: any) {
      // 13016（内容与声明格式不符）等附件域码要说清成因,不能裸抛后端 message
      message(attachmentBizErrorMessage(error, "上传失败"), {
        type: "error",
        duration: 8000
      });
    } finally {
      uploading.value = false;
    }
  }

  /* -------------------- 编辑元数据 -------------------- */
  const editVisible = ref(false);
  const editSubmitting = ref(false);
  const editTarget = ref<Attachment | null>(null);
  const editForm = reactive<UpdateAttachmentBody & { tagsText: string }>({
    description: "",
    accessLevel: undefined,
    tagsText: "",
    expireAt: null
  });

  function openEdit(row: Attachment) {
    editTarget.value = row;
    editForm.description = row.description ?? "";
    editForm.accessLevel = row.accessLevel ?? undefined;
    editForm.tagsText = row.tags.join(",");
    editForm.expireAt = row.expireAt;
    editVisible.value = true;
  }

  async function submitEdit() {
    if (!editTarget.value) return;
    editSubmitting.value = true;
    try {
      const body: UpdateAttachmentBody = {
        description: editForm.description || null,
        tags: editForm.tagsText
          .split(",")
          .map(t => t.trim())
          .filter(Boolean),
        expireAt: editForm.expireAt || null
      };
      if (editForm.accessLevel) body.accessLevel = editForm.accessLevel;
      const { code } = await updateAttachment(editTarget.value.id, body);
      if (code === 0) {
        message("更新成功", { type: "success" });
        editVisible.value = false;
        await onSearch();
      }
    } catch (error: any) {
      message(bizErrorMessage(error, "更新失败"), { type: "error" });
    } finally {
      editSubmitting.value = false;
    }
  }

  async function handleDelete(row: Attachment) {
    try {
      await ElMessageBox.confirm(
        `确定删除「${row.originalName}」吗？删除后无法恢复。若封面或正文仍在使用此文件，请先移除引用。`,
        "删除确认",
        {
          type: "warning",
          confirmButtonText: "确定删除",
          confirmButtonClass: "el-button--danger"
        }
      );
    } catch {
      return;
    }
    try {
      const { code } = await deleteAttachment(row.id);
      if (code === 0) {
        message("删除成功", { type: "success" });
        await onSearch();
      }
    } catch (error: any) {
      // 29031：附件正被封面/正文引用——后端不自动清引用,必须说清「先移除引用」
      const stateLocked =
        (row.ownerType === "content-image" ||
          row.ownerType === "content-file") &&
        Number(error?.response?.data?.code) === 29030;
      message(
        stateLocked
          ? "当前内容状态不允许删除附件。已发布的内容请先撤回并移除引用，已归档的内容不能删除附件。"
          : contentBizErrorMessage(error, "删除失败"),
        {
          type: "error",
          duration: 8000
        }
      );
    }
  }

  return {
    filters,
    columns,
    dataList,
    loading,
    pagination,
    typeConfigs,
    uploadTypes,
    canPreview,
    openPreview,
    closePreview,
    previewRow,
    previewUrl,
    previewFailed,
    libraryAccess,
    clearLibrary,
    reloadLibrary,
    loadTypeConfigs,
    accessLevelLabel,
    accessLevelTag,
    onSearch,
    onFilterChange,
    resetFilters,
    handleSizeChange,
    handleCurrentChange,
    canView,
    canUpload,
    canUpdate,
    canDelete,
    uploadVisible,
    uploading,
    uploadForm,
    openUpload,
    customUpload,
    editVisible,
    editSubmitting,
    editTarget,
    editForm,
    openEdit,
    submitEdit,
    handleDelete
  };
}
