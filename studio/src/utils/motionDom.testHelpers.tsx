import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { MotionDomScope } from "./motionDom";

export function hostDocumentState() {
  const { documentElement: html, body } = document;
  return {
    html: html.getAttribute("style"),
    body: body.getAttribute("style"),
    locked: html.hasAttribute("data-base-ui-scroll-locked"),
    bodyChildren: body.childElementCount,
  };
}

export async function settleOverlays(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** A scrollable host page with Motion mounted into `el`; `unmount` reports what was left behind. */
export function mountHostedMotion(element: ReactElement) {
  const page = document.body.appendChild(document.createElement("main"));
  page.style.height = "4000px";
  const el = document.body.appendChild(document.createElement("section"));
  const before = hostDocumentState();
  const root = createRoot(el);
  act(() => root.render(<MotionDomScope hosted>{element}</MotionDomScope>));
  return {
    el,
    before,
    async unmount() {
      act(() => root.unmount());
      await settleOverlays();
      const after = { ...hostDocumentState(), leftovers: el.childElementCount };
      el.remove();
      page.remove();
      return after;
    },
  };
}
