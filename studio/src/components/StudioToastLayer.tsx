import { useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { mountFeedbackLayer } from '../../../web/feedback-layer';
import { useMotionPortalContainer } from '../utils/motionDom';

type ToastHost = { layer: HTMLElement; stack: HTMLElement; users: number; unmount: () => void };
const hosts = new WeakMap<HTMLElement, ToastHost>();

function acquireHost(container: HTMLElement) {
  let host = hosts.get(container);
  if (!host) {
    const doc = container.ownerDocument;
    const layer = doc.createElement('div');
    layer.className = 'motion-feedback-layer';
    const stack = doc.createElement('div');
    stack.className = 'hf-toast-viewport';
    layer.append(stack);
    container.append(layer);
    host = { layer, stack, users: 0, unmount: mountFeedbackLayer(layer, container) };
    hosts.set(container, host);
  }
  host.users++;
  const owned = host;
  return {
    stack: owned.stack,
    release() {
      if (--owned.users) return;
      owned.unmount();
      owned.layer.remove();
      hosts.delete(container);
    },
  };
}

/** One layout per container, with each portal retaining its owner's context,
 * timers and action identity. No messages are merged across unrelated owners. */
export function StudioToastLayer({ children }: { children: ReactNode }) {
  const target = useMotionPortalContainer();
  const [container, setContainer] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const host = acquireHost(target);
    setContainer(host.stack);
    return host.release;
  }, [target]);
  return container ? createPortal(children, container) : null;
}
