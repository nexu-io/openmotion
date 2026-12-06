import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { useRef } from "react";
import { OverlayPortalContext, useHostedMotion, useOverlayPortalContainer } from "../../utils/motionDom";

function Root<Payload>({ modal = true, ...props }: BaseDialog.Root.Props<Payload>) {
  const hosted = useHostedMotion();
  return <BaseDialog.Root {...props} modal={hosted && modal === true ? "trap-focus" : modal} />;
}

function Portal({ children, container, ...props }: BaseDialog.Portal.Props) {
  const target = useOverlayPortalContainer();
  const ref = useRef<HTMLDivElement>(null);
  return (
    <BaseDialog.Portal {...props} ref={ref} container={container ?? target}>
      <OverlayPortalContext.Provider value={ref}>{children}</OverlayPortalContext.Provider>
    </BaseDialog.Portal>
  );
}

export const Dialog = { ...BaseDialog, Root, Portal };
