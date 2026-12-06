# Desktop contributor guidelines

Follow the [desktop client development Skill](../.agents/skills/desktop-client-dev/SKILL.md) for the OpenMotion / OpenDesign Next Electron thin shell, universal host bridge, local atomic capabilities, Web Connect Script, two-tier signed config, environment switching, auto-update and desktop release workflows.

## Desktop and viewport layout contract

Follow [Desktop & Responsive Layout Contract](../docs/layout-contract.md) whenever modifying Studio shells, overlays, dialogs, drawers, or desktop window chrome.

1. **Consume shared desktop safe-area variables.** Default variables live in `packages/design-system/base.css` (`--om-desktop-safe-top`, `--om-desktop-inset-left`, `--om-desktop-inset-right`, `--om-desktop-titlebar-height`) and `--om-workspace-top` is maintained by `WorkspaceFrame.tsx`. Never add `position: fixed` full-viewport overlays (`inset: 0`, `top: 0`) or centered modals (`top: 50%`) without `--om-desktop-safe-top` / `--om-workspace-top` clearance and `dvh` bounds.
2. **Keep `.om-application` a flex column.** Never replace it with hardcoded `grid-template-rows` counts; optional banners (promo, auth recovery, status) must stack cleanly below `.om-app-header` in desktop windowed mode.
3. **Preserve platform & zoom invariants.** In-flow Linux custom window controls keep `insetRight: 0`; OS-overlaid insets (macOS traffic lights, Windows `titleBarOverlay`) scale inversely with `zoomFactor`; never target a size container directly inside its own `@container` rule.
4. **Verify layout regressions.** Run the root [`check` script](../package.json) (`scripts/check-layout.ts`) after any layout, modal, drawer, or desktop chrome edit; do not bypass or weaken the guard.

Apply it to all Studio and desktop layout work.
