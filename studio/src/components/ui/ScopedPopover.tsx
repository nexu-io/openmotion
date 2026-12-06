import { Popover } from "@base-ui/react/popover";
import { useHostedMotion, useOverlayPortalContainer } from "../../utils/motionDom";

function Root<Payload>({ modal = false, ...props }: Popover.Root.Props<Payload>) {
  const hosted = useHostedMotion();
  return <Popover.Root {...props} modal={hosted && modal === true ? "trap-focus" : modal} />;
}

function Portal({ container, ...props }: Popover.Portal.Props) {
  const target = useOverlayPortalContainer();
  return <Popover.Portal {...props} container={container ?? target} />;
}

export const ScopedPopover = { ...Popover, Root, Portal };
