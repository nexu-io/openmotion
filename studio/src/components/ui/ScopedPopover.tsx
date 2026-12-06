import { Popover } from "@base-ui/react/popover";
import { useOverlayPortalContainer } from "../../utils/motionDom";

function Portal({ container, ...props }: Popover.Portal.Props) {
  const target = useOverlayPortalContainer();
  return <Popover.Portal {...props} container={container ?? target} />;
}

export const ScopedPopover = { ...Popover, Portal };
