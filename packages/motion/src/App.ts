import type { MountContext, MountHandle } from "@opendesignai/contracts";
import { mount as mountMotion } from "../../../studio/src/motion/App";

export async function mount(el: HTMLElement, ctx: MountContext): Promise<MountHandle> {
  const { ready, unmount } = mountMotion(el, ctx);
  await ready;
  return { unmount };
}
