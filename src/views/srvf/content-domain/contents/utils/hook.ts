import { isAxiosError } from "axios";
import { bizErrorMessage } from "@/api/srvf-error";
import { h, ref } from "vue";
import dayjs from "dayjs";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { hasPerms } from "@/utils/auth";
import { addDialog } from "@/components/ReDialog";
import { addDrawer } from "@/components/ReDrawer";
import { useSrvfList } from "@/srvf-kit";
import { getDictTypes, getDictItems } from "@/api/srvf-dict";
import { getOrganizations } from "@/api/srvf-organization";
import ContentForm, { type ContentFormModel } from "../form.vue";
import ContentMedia from "../content-media.vue";
import {
  getContents,
  getContent,
  createContent,
  updateContent,
  deleteContent,
  publishContent,
  unpublishContent,
  archiveContent,
  CONTENT_STATUS_LABEL,
  CONTENT_STATUS_TAG,
  VISIBILITY_LABEL,
  type ContentDetail,
  type ContentListItem,
  type ContentListQuery
} from "@/api/srvf-content";
import { useSrvfDictStoreHook } from "@/store/modules/srvfDict";

type Option = { label: string; value: string };

function previewUrls(detail: ContentDetail): Record<string, string> {
  const images = detail.attachments.filter(
    attachment => attachment.kind === "image" && attachment.url !== null
  );
  return Object.fromEntries(
    images.map(attachment => [attachment.id, attachment.url!])
  );
}

function readEditorBody(detail: ContentDetail, images: Record<string, string>) {
  if (typeof detail.rawBody === "string") return detail.rawBody;
  // 兼容旧接口，只还原当前内容附件列表里确知的图片 URL。
  let body = detail.body;
  for (const [id, url] of Object.entries(images))
    body = body.split(url).join(`attachment:${id}`);
  return body;
}

export function useContents() {
  const dict = useSrvfDictStoreHook();
  dict.ensureTypes(["content_type"]);

  const canRead = hasPerms("content.read.record");
  const canCreate = hasPerms("content.create.record");
  const canUpdate = hasPerms("content.update.record");
  const canDelete = hasPerms("content.delete.record");
  const canPublish = hasPerms("content.publish.record");

  const statusFilter = ref<string>("");
  const keyword = ref<string>("");
  const formRef = ref();
  const {
    dataList,
    loading,
    pagination,
    onSearch,
    onFilterChange,
    handleSizeChange,
    handleCurrentChange
  } = useSrvfList<ContentListItem, ContentListQuery>({
    fetch: getContents,
    buildParams: () => ({
      ...(statusFilter.value ? { statusCode: statusFilter.value } : {}),
      ...(keyword.value ? { keyword: keyword.value } : {})
    }),
    errorMessage: "加载内容列表失败",
    canRead
  });

  function clearFilters() {
    statusFilter.value = "";
    keyword.value = "";
    onFilterChange();
  }

  function canEdit(row: ContentListItem) {
    return canUpdate && row.statusCode !== "archived";
  }

  const orgOptions = ref<Option[]>([]);
  const orgOptionsDenied = ref(false);
  let orgResolved = false;

  const statusOptions = [
    { value: "", label: "全部状态" },
    ...Object.keys(CONTENT_STATUS_LABEL).map(code => ({
      value: code,
      label: CONTENT_STATUS_LABEL[code]
    }))
  ];

  const columns: TableColumnList = [
    {
      label: "标题",
      prop: "title",
      minWidth: 200,
      align: "left",
      slot: "title"
    },
    {
      label: "类型",
      align: "left",
      prop: "contentTypeCode",
      minWidth: 110,
      formatter: ({ contentTypeCode }) =>
        dict.label("content_type", contentTypeCode)
    },
    { label: "状态", prop: "statusCode", minWidth: 100, slot: "statusCode" },
    {
      label: "可见性",
      align: "left",
      prop: "visibilityCode",
      minWidth: 120,
      formatter: ({ visibilityCode }) =>
        VISIBILITY_LABEL[visibilityCode] ?? visibilityCode
    },
    {
      label: "置顶",
      prop: "pinned",
      minWidth: 80,
      formatter: ({ pinned }) => (pinned ? "是" : "否")
    },
    { label: "浏览", prop: "viewCount", minWidth: 80, align: "right" },
    {
      label: "更新时间",
      prop: "updatedAt",
      minWidth: 165,
      align: "left",
      formatter: ({ updatedAt }) =>
        updatedAt ? dayjs(updatedAt).format("YYYY-MM-DD HH:mm") : "—"
    },
    { label: "操作", fixed: "right" as const, width: 126, slot: "operation" }
  ];

  function statusMeta(code: string) {
    return {
      text: CONTENT_STATUS_LABEL[code] ?? code,
      type: CONTENT_STATUS_TAG[code] ?? ("info" as const)
    };
  }

  async function loadTypeOptions(): Promise<{
    options: Option[];
    complete: boolean;
  }> {
    const unavailable = { options: [], complete: false };
    try {
      const { code, data } = await getDictTypes({
        status: "ACTIVE",
        pageSize: 100
      });
      if (code !== 0) return unavailable;
      const contentType = data.items.find(item => item.code === "content_type");
      if (!contentType) {
        return { options: [], complete: data.items.length >= data.total };
      }
      const res = await getDictItems({
        typeId: contentType.id,
        status: "ACTIVE",
        pageSize: 100
      });
      if (res.code !== 0) return unavailable;
      return {
        options: res.data.items.map(item => ({
          label: item.label,
          value: item.code
        })),
        complete: res.data.items.length >= res.data.total
      };
    } catch {
      return unavailable;
    }
  }

  async function ensureOrgOptions() {
    if (orgResolved) return;
    orgResolved = true;
    try {
      const { code, data } = await getOrganizations({
        status: "ACTIVE",
        pageSize: 100
      });
      if (code === 0) {
        orgOptions.value = data.items.map(o => ({
          label: o.name,
          value: o.id
        }));
      } else if (code === 30100) {
        orgOptionsDenied.value = true;
      }
    } catch (error) {
      const response = isAxiosError<{ code?: number }>(error)
        ? error.response
        : undefined;
      orgOptionsDenied.value =
        response?.status === 403 || response?.data?.code === 30100;
    }
  }

  /** 新建 / 编辑（编辑先取详情拿 body + 可见部门；archived 冻结由后端拒绝 → 弹 message） */
  async function openDialog(title: "新建" | "编辑", row?: ContentListItem) {
    const [typeCatalog] = await Promise.all([
      loadTypeOptions(),
      ensureOrgOptions()
    ]);
    const isEdit = title === "编辑";
    let images: Record<string, string> = {};
    let initial: ContentFormModel = {
      title: "",
      summary: "",
      body: "",
      contentTypeCode: "",
      visibilityCode: "member",
      visibleOrganizationIds: [],
      tags: [],
      pinned: false
    };
    if (isEdit && row) {
      try {
        const { code, data } = await getContent(row.id);
        if (code !== 0) throw new Error("加载内容详情失败");
        images = previewUrls(data);
        initial = {
          title: data.title,
          summary: data.summary ?? "",
          body: readEditorBody(data, images),
          contentTypeCode: data.contentTypeCode,
          visibilityCode:
            data.visibilityCode as ContentFormModel["visibilityCode"],
          visibleOrganizationIds: data.visibleOrganizationIds ?? [],
          tags: data.tags ?? [],
          pinned: data.pinned
        };
      } catch (error: any) {
        message(bizErrorMessage(error, "加载内容详情失败"), {
          type: "error"
        });
        return;
      }
    }
    let persistedId = isEdit && row ? row.id : "";
    let savedType = initial.contentTypeCode;
    let savedBody = initial.body;
    let ensureInFlight: Promise<string> | null = null;

    function buildPayload(curData: ContentFormModel, bodyOverride?: string) {
      const visOrgs =
        curData.visibilityCode === "department"
          ? curData.visibleOrganizationIds
          : [];
      const body =
        bodyOverride !== undefined
          ? bodyOverride
          : curData.body && curData.body.trim()
            ? curData.body
            : " ";
      return {
        title: curData.title,
        summary: curData.summary,
        body,
        contentTypeCode: curData.contentTypeCode,
        visibilityCode: curData.visibilityCode,
        visibleOrganizationIds: visOrgs,
        tags: curData.tags,
        pinned: curData.pinned
      };
    }

    async function ensureDraft(): Promise<string> {
      if (persistedId) return persistedId;
      if (ensureInFlight) return ensureInFlight;
      ensureInFlight = (async () => {
        const curData = dialogOptions.props.formInline as ContentFormModel;
        const title = (curData.title ?? "").trim();
        const contentTypeCode = (curData.contentTypeCode ?? "").trim();
        if (!title || !contentTypeCode) {
          throw new Error(
            "请先填写标题和内容类型，系统会自动保存草稿并插入图片"
          );
        }
        if (
          curData.visibilityCode === "department" &&
          !(curData.visibleOrganizationIds ?? []).length
        ) {
          throw new Error("请先选择可见部门，系统会自动保存草稿并插入图片");
        }
        try {
          const payload = buildPayload(curData);
          const { code, data } = await createContent(payload);
          if (code !== 0 || !data?.id) {
            throw new Error("自动保存草稿失败");
          }
          persistedId = data.id;
          savedType = payload.contentTypeCode;
          savedBody = payload.body;
          dialogOptions.props = {
            ...dialogOptions.props,
            contentId: persistedId
          };
          message("已自动保存草稿，正在插入图片", { type: "success" });
          return persistedId;
        } catch (error: any) {
          if (error instanceof Error && error.message.startsWith("请先")) {
            throw error;
          }
          throw new Error(bizErrorMessage(error, "自动保存草稿失败"));
        }
      })().finally(() => {
        ensureInFlight = null;
      });
      return ensureInFlight;
    }

    const dialogOptions = {
      title: `${title}内容`,
      width: "800px",
      draggable: true,
      fullscreen: deviceDetection(),
      fullscreenIcon: true,
      closeOnClickModal: false,
      confirmButtonText: isEdit ? "保存修改" : "保存草稿",
      sureBtnLoading: true,
      props: {
        formInline: initial,
        typeOptions: typeCatalog.options,
        typeOptionsComplete: typeCatalog.complete,
        originalType: initial.contentTypeCode,
        orgOptions: orgOptions.value,
        orgOptionsDenied: orgOptionsDenied.value,
        contentId: persistedId,
        ensureUploadContentId: ensureDraft,
        resolveImages: async () => images
      },
      contentRenderer: () => h(ContentForm, { ref: formRef }),
      beforeSure: (done, { options, closeLoading }) => {
        const curData = options.props.formInline as ContentFormModel;
        // Paste and toolbar actions can update Vditor before its input callback.
        formRef.value.flushBody();
        formRef.value.getRef().validate(async (valid: boolean) => {
          if (!valid) {
            closeLoading();
            return;
          }
          const payload = buildPayload(curData, curData.body);
          try {
            if (persistedId) {
              const { contentTypeCode, body, ...otherChanges } = payload;
              await updateContent(persistedId, {
                ...otherChanges,
                ...(contentTypeCode !== savedType ? { contentTypeCode } : {}),
                ...(body !== savedBody ? { body } : {})
              });
              message(isEdit ? "修改成功" : "新建草稿成功", {
                type: "success"
              });
            } else {
              await createContent(payload);
              message("新建草稿成功", { type: "success" });
            }
            done();
            onSearch();
          } catch (error: any) {
            message(bizErrorMessage(error, "保存失败"), {
              type: "error"
            });
            closeLoading();
          }
        });
      }
    };
    addDialog(dialogOptions);
  }

  /** 状态机动作(发布/撤回/归档)统一确认 + 调用 + 刷新 */
  function runStateAction(
    row: ContentListItem,
    action: "publish" | "unpublish" | "archive"
  ) {
    const meta = {
      publish: {
        label: "发布",
        fn: publishContent,
        tip: "发布后，内容将对所选受众可见。"
      },
      unpublish: {
        label: "撤回",
        fn: unpublishContent,
        tip: "内容将停止展示，并回到草稿。"
      },
      archive: {
        label: "归档",
        fn: archiveContent,
        tip: "归档后无法重新发布。"
      }
    }[action];
    ElMessageBox.confirm(
      `确定${meta.label}「${row.title}」吗？${meta.tip}`,
      `${meta.label}内容`,
      {
        confirmButtonText: `确定${meta.label}`,
        cancelButtonText: "取消",
        type: "warning"
      }
    )
      .then(async () => {
        try {
          await meta.fn(row.id);
          message(`${meta.label}成功`, { type: "success" });
          onSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, `${meta.label}失败`), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  function handleDelete(row: ContentListItem) {
    ElMessageBox.confirm(`确定删除内容「${row.title}」吗？`, "删除内容", {
      confirmButtonText: "确定删除",
      cancelButtonText: "取消",
      type: "warning"
    })
      .then(async () => {
        try {
          await deleteContent(row.id);
          message("删除成功", { type: "success" });
          onSearch();
        } catch (error: any) {
          message(bizErrorMessage(error, "删除失败"), {
            type: "error"
          });
        }
      })
      .catch(() => {});
  }

  /** 打开某内容的封面/附件管理 drawer */
  function openMedia(row: ContentListItem) {
    addDrawer({
      title: "封面与附件",
      size: "56%",
      hideFooter: true,
      contentRenderer: () => h(ContentMedia, { contentId: row.id })
    });
  }

  return {
    canRead,
    canCreate,
    canUpdate,
    canEdit,
    canDelete,
    canPublish,
    loading,
    statusFilter,
    statusOptions,
    keyword,
    columns,
    dataList,
    pagination,
    statusMeta,
    onSearch,
    onFilterChange,
    clearFilters,
    openDialog,
    runStateAction,
    handleDelete,
    openMedia,
    handleSizeChange,
    handleCurrentChange
  };
}
