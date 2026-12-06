const lifetimes = new WeakMap<HTMLElement, AbortController>();

export function bindMotionPortalContainer(container: HTMLElement): () => void {
  const lifetime = new AbortController();
  lifetimes.set(container, lifetime);
  return () => {
    lifetime.abort();
    lifetimes.delete(container);
  };
}

export function motionPortalSignal(container: HTMLElement): AbortSignal | undefined {
  return lifetimes.get(container)?.signal;
}

export function motionPortalContainer(doc = document): HTMLElement {
  return doc.querySelector<HTMLElement>("[data-motion-portals]") ?? doc.body;
}

export function motionFullscreenContainer(container: HTMLElement): HTMLElement | undefined {
  const fullscreen = container.ownerDocument.fullscreenElement;
  const root = container.hasAttribute("data-motion-portals") ? container.parentElement : container;
  return fullscreen instanceof HTMLElement && root?.contains(fullscreen) ? fullscreen : undefined;
}

export function clickMotionDownload(
  link: HTMLAnchorElement,
  container = motionPortalContainer(link.ownerDocument),
): void {
  if (!container.isConnected) return;
  container.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
}
