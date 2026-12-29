import { h, watch } from "vue";
import { isCurrentSessionEpoch, recentSessionEpoch } from "@/utils/auth";
import { ElMessageBox } from "element-plus";
import { deviceDetection } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { bizErrorMessage } from "@/api/srvf-error";
import { addDialog } from "@/components/ReDialog";
import { publishReceiptMessage } from "./publish-receipt";
import PublishConfirm, {
  type PublishConfirmModel
} from "../publish-confirm.vue";
import {
  publishActivity,
  getActivity,
  type ActivityItem,
  completeActivity,
  cancelActivity,
  activityBizErrorMessage
} from "@/api/srvf-activity";

/**
 * 活动生命周期动作的共享确认流程（P0-S1 / S2）。
 *
 * 活动列表和详情共用发布与完结确认。
 */

/** 发布/完结动作所需的最小活动信息（列表项与详情都满足这个形状） */
export type ActivityLifecycleTarget = {
  id: string;
  title: string;
  visibilityCode: PublishConfirmModel["visibilityCode"];
  requiresInsurance: boolean;
};

/**
 * 打开「发布活动」确认弹窗（P0-S1）。
 *
 * @param onDone 发布成功后的回调（一般是重拉列表 / 重拉详情）
 */
export function openPublishDialog(
  target: ActivityLifecycleTarget,
  onDone: () => void
) {
  addDialog({
    title: "发布活动",
    width: "600px",
    draggable: true,
    fullscreen: deviceDetection(),
    closeOnClickModal: false,
    sureBtnLoading: true,
    props: {
      formInline: {
        title: target.title,
        visibilityCode: target.visibilityCode,
        requiresInsurance: target.requiresInsurance
      } as PublishConfirmModel
    },
    contentRenderer: () => h(PublishConfirm),
    beforeSure: async (done, { closeLoading }) => {
      try {
        const receipt = await publishActivity(target.id);
        const feedback = publishReceiptMessage(target.id, receipt);
        message(feedback.text, { type: feedback.type });
        done();
        onDone();
      } catch (error: unknown) {
        message(activityBizErrorMessage(error, "发布失败"), { type: "error" });
        closeLoading();
      }
    }
  });
}

/**
 * 打开「完结活动」确认框（P0-S2）。
 *
 * 契约：`POST .../complete` **无 body**，published → completed，且是唯一完结通路
 * （考勤提交不再推进活动状态）。危险动作按 UX 十条第 4 条列清单：
 * 说清「将会发生什么」与「什么会保留」，不是一句「确定吗」。
 *
 * @param onDone 完结成功后的回调
 */
export function openCompleteDialog(
  target: Pick<ActivityItem, "id" | "title" | "updatedAt" | "statusCode">,
  onDone: () => void
) {
  const epoch = recentSessionEpoch.value;
  void confirmActivityAction(target, () =>
    ElMessageBox.confirm(
      h("div", { class: "leading-6" }, [
        h("p", `确定要完结活动「${target.title}」吗？`),
        h(
          "p",
          { class: "mt-2 font-medium" },
          "有考勤记录的场次，请先在手机端核对并锁定考勤，提交结算。时长入账后再完结活动。"
        ),
        h(
          "p",
          { class: "mt-2" },
          "完结后不能再补签退、作废打卡或补录到场队员，也不能再报名或通过待审报名。已入账的时长和贡献值不变。"
        )
      ]),
      "完结活动",
      {
        confirmButtonText: "确定完结",
        cancelButtonText: "再想想",
        type: "warning"
      }
    )
  )
    .then(async confirmed => {
      if (!confirmed || !isCurrentSessionEpoch(epoch)) return;
      try {
        await completeActivity(target.id);
        if (!isCurrentSessionEpoch(epoch)) return;
        message("活动已完结", { type: "success" });
        onDone();
      } catch (error: unknown) {
        if (!isCurrentSessionEpoch(epoch)) return;
        // 保留接口给出的具体结算阻止原因，不能笼统提示刷新重试。
        message(bizErrorMessage(error, "完结失败，请先核对考勤和结算状态"), {
          type: "error"
        });
        onDone();
      }
    })
    .catch(() => {});
}

// 弹框挂在业务页外，只有操作中的确认框才监听换号。旧会话的确认不能沿用。
export async function confirmActivityAction<T>(
  target: Pick<ActivityItem, "id" | "updatedAt" | "statusCode">,
  open: () => Promise<T>
) {
  const epoch = recentSessionEpoch.value;
  if (!isCurrentSessionEpoch(epoch)) return;
  const stop = watch(recentSessionEpoch, () => ElMessageBox.close(), {
    once: true,
    flush: "sync"
  });
  const result = await open()
    .catch(() => null)
    .finally(stop);
  if (!result || !isCurrentSessionEpoch(epoch)) return;
  if (["draft", "archived", "cancelled"].includes(target.statusCode)) {
    // 仅点击确认时重读所选记录，不按列表逐行查询。
    const latest = await getActivity(target.id).catch(() => null);
    if (!isCurrentSessionEpoch(epoch)) return;
    if (
      !latest ||
      latest.data.updatedAt !== target.updatedAt ||
      latest.data.statusCode !== target.statusCode
    ) {
      message("活动状态或权限已改变，请刷新列表核对。", { type: "warning" });
      return;
    }
  }
  return result;
}

/** 列表和详情共用；退出弹窗不发送请求。 */
export function openCancelDialog(
  target: Pick<ActivityItem, "id" | "title" | "updatedAt" | "statusCode">,
  onDone: () => void
) {
  const { id, title } = target;
  const epoch = recentSessionEpoch.value;
  void confirmActivityAction(target, () =>
    ElMessageBox.prompt(
      h("div", { class: "leading-6" }, [
        h("p", `即将取消活动「${title}」。`),
        h(
          "p",
          "确认后，活动状态将变为「已取消」，报名将关闭。已有报名可能被取消，报名者可能收到活动取消通知。原因可不填。"
        )
      ]),
      "取消这场活动",
      {
        confirmButtonText: "确认取消活动",
        cancelButtonText: "返回，不取消",
        confirmButtonClass: "el-button--danger",
        autofocus: false,
        closeOnClickModal: false,
        type: "warning",
        inputType: "textarea",
        inputPlaceholder: "取消原因（选填，最多 500 字）",
        inputValidator: (value: string) =>
          !value || value.length <= 500 || "取消原因不能超过 500 字"
      }
    )
  )
    .then(async result => {
      if (!result || !isCurrentSessionEpoch(epoch)) return;
      const { value } = result;
      try {
        await cancelActivity(id, value ? { cancelReason: value } : {});
        if (!isCurrentSessionEpoch(epoch)) return;
        message("活动已取消", { type: "success" });
        onDone();
      } catch (error: unknown) {
        if (!isCurrentSessionEpoch(epoch)) return;
        message(activityBizErrorMessage(error, "取消活动失败"), {
          type: "error"
        });
      }
    })
    .catch(() => {});
}
