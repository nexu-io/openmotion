import { useEffect, type RefObject } from "react";
import { useHostedMotion, useMotionPortalContainer } from "../utils/motionDom";

export function useWorkspaceTop(
  applicationRef: RefObject<HTMLDivElement | null>,
  bannerVisible: boolean,
  hostChrome: boolean,
) {
  const hosted = useHostedMotion();
  const portal = useMotionPortalContainer();
  useEffect(() => {
    const application = applicationRef.current;
    const target = hosted ? portal.parentElement : document.documentElement;
    const workspace = application?.querySelector<HTMLElement>(":scope > .motion-workspace");
    if (!application || !target || !workspace) return;
    const property = "--om-workspace-top";
    const previous = target.style.getPropertyValue(property);
    const priority = target.style.getPropertyPriority(property);
    const hadStyle = target.hasAttribute("style");
    const sync = () => {
      const top = Math.max(0, Math.round(workspace.getBoundingClientRect().top));
      target.style.setProperty(property, `${top}px`);
    };
    sync();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync);
    observer?.observe(application);
    for (const child of application.children) observer?.observe(child);
    return () => {
      observer?.disconnect();
      if (!hosted) return;
      target.style.setProperty(property, previous, priority);
      if (!hadStyle && !target.style.length) target.removeAttribute("style");
    };
  }, [applicationRef, bannerVisible, hostChrome, hosted, portal]);
}
