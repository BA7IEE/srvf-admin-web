<script setup lang="ts">
import { onMounted, onActivated, onDeactivated, onBeforeUnmount } from "vue";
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
      <template #operation="{ row }">
        <el-link
          v-if="row.accessUrl"
          :href="row.accessUrl"
          target="_blank"
          type="primary"
          size="small"
          class="mr-2"
        >
          预览
        </el-link>
        <!--
        accessUrl 为空 = 签名短链已过期或存储不可用，不是「没有这个文件」。
        给出明确文案而不是让这一格空着——空着会被当成加载失败。
      -->
        <el-tooltip
          v-else
          content="预览链接已过期，刷新列表可重新获取；仍为空说明存储服务不可用"
        >
          <span class="mr-2 expired-hint">链接已过期</span>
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
              :label="`${tc.displayName}（${tc.code}）`"
              :value="tc.code"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="归属对象 id" required>
          <el-input v-model="uploadForm.ownerId" placeholder="归属对象 cuid" />
        </el-form-item>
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
      title="编辑附件元数据"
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
.expired-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.upload-text {
  padding: 18px;
  color: var(--el-text-color-secondary);
}
</style>
