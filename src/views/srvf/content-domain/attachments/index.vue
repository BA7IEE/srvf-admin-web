<script setup lang="ts">
import { getActivityOptions } from "@/api/srvf-activity";
import { getMemberOptions } from "@/api/srvf-position-assignment";
import { hasPerms } from "@/utils/auth";
import { useOptions } from "./utils/options";
import {
  computed,
  watch,
  onMounted,
  onActivated,
  onDeactivated,
  onBeforeUnmount
} from "vue";
import { useAttachments } from "./utils/hook";
import { ACCESS_LEVEL_LABEL } from "@/api/srvf-attachment";
import { SrvfListPage } from "@/srvf-kit";
import AttachmentFilters from "./filters.vue";

defineOptions({
  name: "SrvfAttachments"
});

const {
  filters,
  columns,
  dataList,
  loading,
  pagination,
  typeConfigs,
  uploadTypes,
  clearLibrary,
  reloadLibrary,
  canPreview,
  openPreview,
  closePreview,
  previewRow,
  previewUrl,
  previewFailed,
  libraryAccess,
  accessLevelLabel,
  accessLevelTag,
  onFilterChange,
  resetFilters,
  handleSizeChange,
  handleCurrentChange,
  canView: canViewOwner,
  canUpdate,
  canDelete,
  uploadVisible,
  uploading,
  uploadForm,
  openUpload,
  customUpload,
  editVisible,
  editSubmitting,
  editForm,
  openEdit,
  submitEdit,
  handleDelete
} = useAttachments();

const accessLevelOptions = Object.entries(ACCESS_LEVEL_LABEL).map(
  ([value, label]) => ({ value, label })
);

const { allowed: canView, pending, failed } = libraryAccess;
let active = false;
function enter() {
  if (active) return;
  active = true;
  reloadLibrary();
}
function leave() {
  active = false;
  clearLibrary();
}
onMounted(enter);
onActivated(enter);
onDeactivated(leave);
onBeforeUnmount(leave);
const uploadSource = computed(() => {
  if (!canViewOwner(uploadForm.ownerType)) return undefined;
  if (uploadForm.ownerType === "activity") return getActivityOptions;
  if (uploadForm.ownerType === "member" && hasPerms("member.read.record"))
    return getMemberOptions;
  return undefined;
});
const uploadOwner = useOptions(() => uploadSource.value, "没有找到匹配项");
watch(
  () => uploadForm.ownerType,
  () => {
    uploadForm.ownerId = "";
    uploadOwner.reset();
  },
  { flush: "sync" }
);
</script>

<template>
  <div>
    <p v-if="pending" role="status">正在核对附件权限…</p>
    <el-empty v-else-if="failed" description="附件权限读取失败，请重试">
      <el-button @click="reloadLibrary">重试</el-button>
    </el-empty>
    <SrvfListPage
      v-else
      :can-read="canView"
      title="附件库"
      :columns="columns"
      :loading="loading"
      :data-list="dataList"
      :pagination="pagination"
      flow-on-narrow
      compact-empty
      content-align="left"
      empty-action="查看附件库"
      @refresh="reloadLibrary"
      @page-size-change="handleSizeChange"
      @page-current-change="handleCurrentChange"
    >
      <template #filters>
        <AttachmentFilters
          :model-value="filters"
          :type-configs="typeConfigs"
          :can-view-owner="canViewOwner"
          @search="onFilterChange"
          @reset="resetFilters"
        />
      </template>
      <template #buttons>
        <el-button v-if="uploadTypes.length" type="success" @click="openUpload"
          >上传附件</el-button
        >
      </template>
      <template #accessLevel="{ row }">
        <el-tag :type="accessLevelTag(row.accessLevel)" size="small">
          {{ accessLevelLabel(row.accessLevel) }}
        </el-tag>
      </template>
      <template #technical="{ row }">
        <details>
          <summary class="cursor-pointer">技术详情（仅排查用）</summary>
          <p>归属类型：{{ row.ownerType }}</p>
          <p>归属编号：{{ row.ownerId }}</p>
          <p>上传账号编号：{{ row.uploadedBy }}</p>
          <p>文件格式：{{ row.mime }}</p>
        </details>
      </template>
      <template #operation="{ row }">
        <el-button
          v-if="canPreview(row)"
          type="primary"
          link
          size="small"
          @click="openPreview(row)"
          >预览</el-button
        >
        <el-link
          v-if="row.accessUrl"
          :href="row.accessUrl"
          target="_blank"
          rel="noopener noreferrer"
          type="primary"
          size="small"
          class="mx-2"
        >
          下载
        </el-link>
        <el-tooltip
          v-else
          content="请刷新列表重新获取链接，若仍不可用请联系管理员"
        >
          <span class="mx-2 expired-hint">下载暂不可用</span>
        </el-tooltip>
        <el-button
          v-if="canUpdate(row.ownerType)"
          link
          size="small"
          @click="openEdit(row)"
        >
          编辑
        </el-button>
        <el-button
          v-if="canDelete(row.ownerType)"
          link
          type="danger"
          size="small"
          @click="handleDelete(row)"
        >
          删除
        </el-button>
      </template>
    </SrvfListPage>

    <el-dialog
      :model-value="!!previewRow"
      title="图片预览"
      width="min(720px, 94vw)"
      destroy-on-close
      @close="closePreview"
    >
      <template v-if="previewRow">
        <p class="preview-name">{{ previewRow.originalName }}</p>
        <div v-if="previewFailed" role="alert">
          图片暂时无法预览，请重新获取链接或核对查看权限。
          <el-button link type="primary" @click="openPreview(previewRow)"
            >重新获取</el-button
          >
        </div>
        <img
          v-else-if="previewUrl"
          :key="previewUrl"
          class="preview-image"
          :src="previewUrl"
          :alt="previewRow.originalName"
          referrerpolicy="no-referrer"
          @error="previewFailed = true"
        />
        <p v-else role="status">正在读取图片…</p>
      </template>
      <template #footer>
        <el-button @click="closePreview">关闭</el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="uploadVisible"
      title="上传附件"
      width="600px"
      destroy-on-close
    >
      <el-form label-width="96px">
        <el-form-item label="归属类型" required>
          <el-select
            v-model="uploadForm.ownerType"
            placeholder="选择归属类型"
            class="w-full"
          >
            <el-option
              v-for="tc in uploadTypes"
              :key="tc.code"
              :label="tc.displayName"
              :value="tc.code"
            />
          </el-select>
        </el-form-item>
        <el-form-item
          v-if="uploadSource"
          required
          :label="uploadForm.ownerType === 'activity' ? '活动' : '队员'"
        >
          <el-select
            v-model="uploadForm.ownerId"
            remote
            filterable
            clearable
            value-on-clear=""
            :placeholder="
              uploadForm.ownerType === 'activity'
                ? '输入活动名称'
                : '输入队员姓名或编号'
            "
            :remote-method="uploadOwner.search"
            :loading="uploadOwner.loading.value"
            :no-data-text="uploadOwner.emptyText.value"
            :no-match-text="uploadOwner.emptyText.value"
          >
            <el-option
              v-if="
                uploadForm.ownerId &&
                !uploadOwner.options.value.some(
                  o => o.id === uploadForm.ownerId
                )
              "
              :value="uploadForm.ownerId"
              label="已选记录"
            />
            <el-option
              v-for="option in uploadOwner.options.value"
              :key="option.id"
              :value="option.id"
              :label="option.label"
            />
          </el-select>
        </el-form-item>
        <p v-else-if="uploadForm.ownerType">
          此类附件需要填写所属记录的编号，请在下方展开填写。
        </p>
        <details v-if="uploadForm.ownerType" class="mb-3">
          <summary class="cursor-pointer">技术详情（仅排查用）</summary>
          <el-form-item label="所属记录编号" required>
            <el-input
              v-model="uploadForm.ownerId"
              placeholder="请粘贴所属记录的编号"
            />
          </el-form-item>
        </details>
        <el-form-item label="文件">
          <el-upload
            class="w-full"
            drag
            :show-file-list="false"
            :disabled="uploading"
            :http-request="customUpload"
          >
            <div class="upload-text">
              {{ uploading ? "上传中…" : "拖拽或点击选择文件" }}
            </div>
          </el-upload>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="uploadVisible = false">关闭</el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-model="editVisible"
      title="编辑附件信息"
      width="600px"
      destroy-on-close
    >
      <el-form label-width="96px">
        <el-form-item label="备注">
          <el-input
            v-model="editForm.description"
            type="textarea"
            :rows="3"
            placeholder="用户备注"
          />
        </el-form-item>
        <el-form-item label="访问级别">
          <el-select
            v-model="editForm.accessLevel"
            placeholder="不改则留空"
            clearable
            class="w-full"
          >
            <el-option
              v-for="opt in accessLevelOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="标签">
          <el-input
            v-model="editForm.tagsText"
            placeholder="逗号分隔，如：身份证,正面"
          />
        </el-form-item>
        <el-form-item label="有效期">
          <el-date-picker
            v-model="editForm.expireAt"
            type="datetime"
            placeholder="不设可留空"
            class="w-full"
            value-format="YYYY-MM-DDTHH:mm:ss.SSS[Z]"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button type="primary" :loading="editSubmitting" @click="submitEdit">
          确定
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped lang="scss">
.preview-name {
  margin-bottom: 12px;
  overflow-wrap: anywhere;
}

.preview-image {
  display: block;
  max-width: 100%;
  max-height: 60vh;
  margin: auto;
  object-fit: contain;
}

.expired-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.upload-text {
  padding: 18px;
  color: var(--el-text-color-secondary);
}
</style>
