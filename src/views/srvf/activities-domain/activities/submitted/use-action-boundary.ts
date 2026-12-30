import { useEventListener } from "@vueuse/core";

// 同一点第二下可能已经是另一行、确认按钮或遮罩。触摸有吸附范围，
// 只在本页和本弹窗拦下连续的原位操作，不延迟首次点击或明确的键盘选择。
export function useActionBoundary(
  area: () => HTMLElement | null | undefined,
  dialog: () => HTMLElement | null | undefined,
  safeFocus: () => void
) {
  let last: { x: number; y: number; at: number; touch: boolean } | undefined;
  let repeated = false;
  function guard(event: MouseEvent) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const { clientX: x, clientY: y, timeStamp: at } = event;
    const touch = "pointerType" in event && event.pointerType === "touch";
    if (event.type === "pointerdown") {
      repeated =
        !!last &&
        at - last.at < 450 &&
        Math.hypot(x - last.x, y - last.y) <= (touch || last.touch ? 28 : 12);
    }
    if (event.type === "click" && !event.detail) {
      last = undefined;
      repeated = false;
      return;
    }
    // 浏览器可能把键盘返回后的首次触摸仍记成第三击。以本次实际落点为准。
    if (event.type === "click" && (repeated || target.closest("button")))
      last = { x, y, at, touch };
    if (repeated) {
      event.preventDefault();
      event.stopPropagation();
      safeFocus();
    } else if (event.type === "mousedown" && target === dialog()) {
      event.preventDefault();
      safeFocus();
    }
  }
  for (const root of [area, dialog]) {
    useEventListener(root, ["pointerdown", "mousedown", "click"], guard, {
      capture: true
    });
  }
}
