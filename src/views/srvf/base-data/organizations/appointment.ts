import { h, ref } from "vue";
import dayjs from "dayjs";
import { addDialog } from "@/components/ReDialog";
import { message } from "@/utils/message";
import { bizErrorMessage } from "@/api/srvf-error";
import {
  hasPerms,
  recentSessionEpoch,
  isCurrentSessionEpoch
} from "@/utils/auth";
import {
  previewPositionAssignment,
  createPositionAssignment
} from "@/api/srvf-position-assignment";
import AssignPositionForm, {
  type AssignPositionFormModel
} from "./assign-position-form.vue";

export function openAppointment(options: {
  member?: { id: string; label: string };
  organization?: { id: string; label: string };
  onAssigned: () => void;
}) {
  if (!hasPerms("position-assignment.create.record")) return;
  if (!hasPerms("position-assignment.read.record")) {
    message("需要任职读取权限才能预检任命", { type: "warning" });
    return;
  }
  const epoch = recentSessionEpoch.value;
  const formRef = ref<InstanceType<typeof AssignPositionForm>>();
  const initial: AssignPositionFormModel = {
    organizationId: options.organization?.id ?? "",
    positionId: "",
    memberId: options.member?.id ?? "",
    startedAt: dayjs().format("YYYY-MM-DD"),
    endedAt: "",
    isConcurrent: false,
    appointmentSource: "",
    note: ""
  };
  let closed = false;
  let saving = false;
  addDialog({
    title: "任命职务",
    width: "min(800px, 96vw)",
    top: "5vh",
    class: "srvf-form-dialog",
    draggable: true,
    fullscreenIcon: true,
    closeOnClickModal: false,
    sureBtnLoading: true,
    beforeClose: done => {
      if (!saving) done();
    },
    closeCallBack: () => {
      closed = true;
    },
    props: {
      formInline: initial,
      memberLabel: options.member?.label,
      orgLabel: options.organization?.label,
      violations: []
    },
    contentRenderer: () => h(AssignPositionForm, { ref: formRef }),
    beforeSure: async (done, { options: dialog, closeLoading }) => {
      if (saving) return;
      saving = true;
      try {
        const valid = await formRef.value
          ?.getRef()
          ?.validate()
          .catch(() => false);
        if (!valid || closed) return;
        if (!isCurrentSessionEpoch(epoch))
          throw Error("登录已变化，请重新打开任命");
        const form = dialog.props.formInline as AssignPositionFormModel;
        dialog.props.violations = [];
        const beforePreview = JSON.stringify(form);
        const organizationId = options.organization?.id ?? form.organizationId;
        const body = {
          positionId: form.positionId,
          memberId: options.member?.id ?? form.memberId,
          startedAt: form.startedAt,
          ...(form.endedAt ? { endedAt: form.endedAt } : {}),
          isConcurrent: form.isConcurrent,
          ...(form.appointmentSource
            ? { appointmentSource: form.appointmentSource }
            : {}),
          ...(form.note ? { note: form.note } : {})
        };
        const preview = await previewPositionAssignment({
          organizationId,
          ...body
        });
        if (closed || !isCurrentSessionEpoch(epoch)) return;
        if (preview.code !== 0 || !preview.data)
          throw Error("未取得任命预检结果");
        if (
          JSON.stringify(form) !== beforePreview ||
          !hasPerms("position-assignment.create.record")
        ) {
          message("任命内容或权限已变化，请重新确认", { type: "warning" });
          return;
        }
        if (preview.data.valid !== true) {
          dialog.props.violations = preview.data.violations;
          return;
        }
        const result = await createPositionAssignment(organizationId, body);
        if (closed || !isCurrentSessionEpoch(epoch)) return;
        if (result.code !== 0) throw Error("任命失败");
        message("任命成功", { type: "success" });
        done();
        options.onAssigned();
      } catch (error: unknown) {
        if (closed) return;
        const conflict =
          (error as { response?: { status?: number } })?.response?.status ===
          409;
        message(
          bizErrorMessage(
            error,
            conflict
              ? "任职记录已变化，请核对后重试"
              : "任命未完成，请核对后重试"
          ),
          { type: "error" }
        );
        if (conflict && isCurrentSessionEpoch(epoch)) options.onAssigned();
      } finally {
        saving = false;
        if (!closed) closeLoading();
      }
    }
  });
}
