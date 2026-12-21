import { h, ref } from "vue";
import { addDialog, closeDialog } from "@/components/ReDialog";
import Manager from "./manager.vue";

export function openTemplateManager(userId: string, refresh?: () => void) {
  const manager = ref<InstanceType<typeof Manager>>();
  let changed = false;
  addDialog({
    title: "管理常用模板",
    width: "min(900px, calc(100vw - 32px))",
    top: "5vh",
    class: "srvf-form-dialog",
    fullscreenIcon: true,
    hideFooter: true,
    closeOnClickModal: false,
    closeOnPressEscape: false,
    beforeClose: async done => {
      if (await manager.value?.canClose()) done();
    },
    closeCallBack: () => {
      if (changed) refresh?.();
    },
    contentRenderer: ({ options, index }) =>
      h(Manager, {
        ref: manager,
        userId,
        onChanged: () => {
          changed = true;
        },
        onCancel: async () => {
          if (await manager.value?.canClose()) closeDialog(options, index);
        }
      })
  });
}
