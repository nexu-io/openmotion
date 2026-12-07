# Studio Routing and Lazy-Loading Architecture

This guide defines how OpenMotion Studio organizes workspace pages, semantic path URLs, React Router integration, code splitting, SPA fallback prefixes, and shell dependency boundaries. Follow these rules whenever adding, moving, or modifying a Studio page.

## Directory ownership

All workspace route registration, Data Router wiring, and lazy surface management live under `studio/src/motion/router/` and `shared/spa-routes.ts`:

- `shared/spa-routes.ts` — Shared allowlist of Studio SPA route prefixes (`SPA_ROUTE_PREFIXES`, `STANDALONE_SPA_PREFIXES`) and reserved backend/cloud prefixes (`RESERVED_BACKEND_PREFIXES`). Consumed by `editor-server.ts`, `server.ts`, `studio/vite.dev.config.ts`, `phase1.ts`, `scripts/check-routing.ts`, and Studio routing helpers so local HTTP fallback and client routes never drift.
- `studio/src/motion/router/createAppRouter.tsx` — Shared React Router data route definitions and browser and memory router factories. The standalone SPA mounts Motion and Settings at `/`. An external host mounts Motion routes under its supplied basename. Both connect workspace history to router-managed location state and history indices.
- `studio/src/motion/router/LegacyQueryRedirect.tsx` — Mounted on the root `/` index route to transparently `replace` legacy `/?page=...`, bare `/`, and `/?project=...#project/...` bookmarks onto their canonical semantic paths while preserving orthogonal query parameters (`embed`, `hostChrome`, `templates`, `template`, `project`, `session`, `tracking_context`) and `#project/...` hashes without adding an extra history entry.
- `studio/src/motion/router/lazyPages.ts` — Registers lazy-loaded workspace pages and overlays, defines `LAZY_PAGE_MODULE_PATHS`, and provides intent-based prefetch. The standalone entry supplies its lazy Settings center and 404 through slots using the same registry.
- `studio/src/motion/router/routeRegistry.ts` — Declarative route table (`workspaceRouteRegistry`) defining route IDs, match precedence, `keepAlive` policy, standalone flags, tracking page names, and arrival tracking helpers.
- `studio/src/motion/router/KeepAliveOutlet.tsx` — `useKeepAliveVisited` and `KeepAliveSlot` driven directly by `workspaceRouteRegistry.keepAlive`. KeepAlive routes stay mounted once visited (`hidden` + `aria-hidden` + `inert`); all other routes unmount immediately when inactive.
- `studio/src/motion/router/useWorkspaceBlocker.ts` — React Router `useBlocker`-powered navigation guard for browser history traversal (`POP`) across projects or leaving a busy template library. Preserves Forward/Back history cleanly via `blocker.proceed()` / `blocker.reset()`.
- `studio/src/motion/router/RouteViewport.tsx` — Renders the active workspace surface and KeepAlive slots inside a single always-mounted `<Suspense>` boundary (with per-route `SettingsSurfaceBoundary` error isolation). Keeping `<Suspense>` always mounted allows `WorkspaceFrame`'s `useTransition` to hold the currently visible page painted while the next lazy chunk resolves, eliminating blank screens and skeleton flashes during in-app navigation.
- `studio/src/motion/router/OverlayLayer.tsx` — Renders cross-cutting overlays (template library dialog and standalone card preview) inside an always-mounted `<Suspense fallback={null}>` without coupling them into `WorkspaceFrame.tsx`.

`studio/src/motion/navigation/WorkspaceFrame.tsx` composes Motion's workspace frame, navigation, toasts, and keyboard shortcuts. The standalone SPA's Settings and 404 pages live under `studio/src/legacy-shell/`. The bridge in `studio/src/legacy-host/` supplies them as lazy slots. Never import feature pages statically into `WorkspaceFrame.tsx` or `studio/src/main.tsx`.

## Motion product mount

The [Motion product manifest](../packages/motion/open-design.json) declares the `./App` export of `@opendesignai/motion`. Run `npm run build:motion` to build the ESM entry for host composition. The [package entry](../packages/motion/src/App.ts) exposes `mount(el, ctx)` and uses the [Studio mount implementation](../studio/src/motion/App.tsx), which owns its React root and browser data router. The host supplies the basename, normally `/motion`. On mount, the router resolves legacy bookmarks at that base once. A direct project hash opens the editor. A bookmark with `?page=motion` opens Motion Studio and preserves its hash through template previews and history traversal. It covers the standalone MCP setup page and treats unmatched paths and incorrectly cased static paths as 404s.

Motion's own routes use the active router, including history replacement and traversal. Requests to the host use `chrome@1` for navigation, settings, and sign-in. Gateway destinations under `/auth`, `/mcp` and `/motion-api` use origin-relative paths. Motion publishes its open project through `projects@1`. When the host asks to leave, Motion drains its existing save queue and confirms the request token. The host asks the user after ten seconds if saves still block departure.

External mounts disable campaigns. The standalone SPA calls the shared mount implementation at `/` with its Settings routes, legacy redirects and campaign behavior. Its local host serves `i18n@1`, `tracking@1` and `chrome@1 setTitle` from the existing Studio locale preference, document metadata and tracking transport, and also connects shell settings and sign-in to the standalone UI, maintains the active project, and supplies the runtime environment in the mount context. Motion reports `page_view` and `studio_load_result` from its router through the SDK tracker; the standalone template guide connects the same tracker to the local tracking segment. Unmounting disposes the router, and the standalone host also disposes its bridge.

Motion renders creative navigation, workspace search, project navigation, and a lightweight 404 fallback. The standalone entry supplies header branding and actions, connection and desktop update notices, login recovery, Google One Tap, the entitlement host, the launch promotion, and the lazy Settings and 404 surfaces. Hosted settings and navigation across products go through `chrome@1`.

## Canonical URL contract

Every workspace destination has a canonical semantic pathname. Do not add new `/?page=...` query destinations.

| Surface | Canonical URL | Notes |
| --- | --- | --- |
| Explore | `/explore` (filters in `?community=...&medium=...`) | Bare `/` redirects here via `LegacyQueryRedirect`; `/explore/:community` is also accepted on direct load. |
| Motion Studio | `/motion` | Motion Studio landing & template catalog. |
| Focused media generator | `/create/:scene` (optional `?model=...&skill=...&cinemaTemplate=...`) | Unified image/video landing generator (`text-to-image`, `image-edit`, `text-to-video`, `image-to-video`, etc.). |
| Cinema Studio | `/cinema` · `/cinema/:scene` | Cinema Studio landing and scene generator. |
| Design Studio | `/design/:scene` · `/design/projects/:id` | HTML Design Studio scenes (`prototype`, `deck`, `document`, `web-clone`, `projects`) and project editor. Legacy Design image links rewrite to `/create/:scene`. Retired `/create/character` and `/design/character` links open `/create/image-edit`. |
| Sound Studio & Audio tab | `/sound` · `/sound/:tab` · `/audio/:tab` | `/sound` opens Sound Studio home; `/sound/:tab` opens Sound Studio workbench; `/audio/:tab` opens the top-level Audio tab. |
| Specialty studios | `/studios/:studioId` · `/studios/:studioId/:scene` | Covers `shorts`, `marketing`, `explainer`, and `3d` (with optional `?skill=...`). |
| Workflows / Scenarios | `/scenarios` · `/scenarios/:id` | Scenario hub (`?category=...`) and workspace (`?run=...&step=...&mode=agent`). |
| Skills library | `/skills` · `/skills/:id` | Optional `?category=...`. |
| Models & Model Hubs | `/models/:id` · `/model-hub/:id` | Provider-qualified model IDs are URL-encoded in `:id`. |
| Workspace assets | `/assets` · `/assets/:id` | Optional `?version=...` on `/assets/:id`. |
| Brand Kit | `/brand-kit` · `/brand-kit/:id` | Official collection, `mine`, `new`, or a saved kit ID. |
| Settings center | `/settings/:section` (including `/settings/mcp`) | Optional `?provider=...` on `/settings/providers` and `?entry_from=...` while inside Settings. |
| Standalone MCP setup | `/mcp-setup` · `/mcp-setup/:client` | Optional `?host=...&setup=manual&example=...`. Uses `/mcp-setup` because `/mcp` is reserved for the cloud Streamable HTTP MCP protocol endpoint. |
| Motion Editor | `/editor/:projectId?session=...#project/:projectId?...` · `/editor` | Preserves `#project/<id>?v=&t=&tab=...` synchronized with the upstream timeline player. |

### Orthogonal query parameters and legacy compatibility

- **Cross-page overlays and host embeds** remain orthogonal query parameters that compose cleanly on top of any canonical path: `?templates=1`, `?collection=...`, `?view=creators`, `?creator=...`, `?template=...`, `?embed=1`, `?hostChrome=1`, `?tracking_context=...`. Root template/embed links (`/?templates=1&embed=1`, `/?hostChrome=1`) intentionally stay at `/` without redirecting.
- **Legacy bookmarks** (`/?page=...`, bare `/`, `/?project=...#project/...`, `/#project/...`, `/?session=...`) are transparently redirected in place via `LegacyQueryRedirect.tsx` (`replace`), preserving all orthogonal query parameters and `#project/...` hashes.

## Rules for adding or modifying a page

1. **Register lazily via `lazyWithChunkReload`.** Add every new workspace page to `studio/src/motion/router/lazyPages.ts` (including `LAZY_PAGE_MODULE_PATHS`) and mount it through `RouteViewport.tsx` (or `OverlayLayer.tsx` for cross-page overlays). Do not statically import page modules from `WorkspaceFrame.tsx`, `ApplicationChrome.tsx`, or `WorkspaceBreadcrumb.tsx`.
2. **Keep route metadata, SPA prefixes, and Data Router leaves in sync.** When adding a top-level route, update `studio/src/motion/router/routeRegistry.ts`, `studio/src/motion/router/createAppRouter.tsx`, and `shared/spa-routes.ts` together, and emit semantic paths from `workspacePageRouting.ts` instead of introducing new `?page=` parameters.
3. **Extract lightweight metadata before sharing across shell and pages.** If the shell (breadcrumbs, header menus, search) needs labels or constants from a lazy page, place those pure constants in a tiny metadata module (for example `studio/src/motion/runtime/settingsMeta.ts`) instead of importing the page component file.
4. **Keep the shell free of heavy editor parsers and raw locale JSON.** Never import `@hyperframes/parsers` (barrel entry), `studio/src/utils/sourcePatcher.ts`, `studio/src/utils/studioHelpers.ts`, `studio/src/i18n/*.json`, `studio/src/motion/i18n/*.json`, or `studio/src/i18n/sourceCatalog.ts` from shell-reachable modules. Both `scripts/check-routing.ts` (run by `npm run check`) and `studio/src/shellBoundary.test.ts` enforce this boundary in CI and report the exact offending import chain.
5. **KeepAlive allowlist.** Only `editor`, `explore`, and `assets` stay mounted once visited (`hidden` + `aria-hidden` + `inert`) via `KeepAliveSlot`. All other studios unmount when navigated away; preserve user drafts in lightweight in-memory maps (such as `studioDrafts`) rather than expanding KeepAlive without a clear UX requirement.
6. **Reserved backend and cloud prefixes.** Never claim backend or cloud protocol prefixes in `SPA_ROUTE_PREFIXES` or client routes (`scripts/check-routing.ts` and `tests/spa-routes.test.ts` fail CI on any exact, parent, or child prefix collision):
   - `/api`, `/auth`, `/motion-api`, `/design-api`
   - `/mcp` (reserved for cloud Streamable HTTP MCP endpoint; use `/mcp-setup` for frontend MCP pages)
   - `/mcp-ui`, `/connect`, `/sessions`
   - `/editor-assets`, `/guide-assets`, `/design-system`, `/web`
   - `/.well-known`, `/__hyperframes_config`
7. **Root-relative asset paths.** `studio/vite.config.ts` pins `base: '/'`. Keep all HTML, CSS, font, and fetch URLs root-relative (`/...`) rather than relative (`./...`) so nested path routes resolve assets identically.
8. **Shared vs. route-scoped stylesheets.** `studio/src/motion/runtime/MotionAppShell.tsx` loads shared workspace styles eagerly, including `styles/theme.css`, `styles/workspace.css`, and `styles/application.css` in cascade order. The standalone entry also loads `studio/src/styles/legacyShell.css` for its account, settings, and header controls. Keep page-specific CSS strictly prefixed to that page and import it in the page module itself.

## Verification checklist

When touching Studio routes, SPA fallback prefixes, or shell imports:

- Run `npm run check` (executes `scripts/check-routing.ts` and `scripts/check-i18n.ts`), `npm run typecheck:studio`, `npm run typecheck:backend`, `npm run test:studio`, and `npm run build:studio`.
- Run backend SPA fallback & handoff tests: `node --experimental-strip-types --test tests/spa-routes.test.ts tests/server.test.ts tests/preview-handoff.test.ts`.
- Confirm `studio/src/shellBoundary.test.ts` and `studio/src/router/appRouter.test.tsx` pass without weakening any boundary assertions.
- Inspect `studio/build/editor-assets/` to verify new pages emit their own async chunks rather than expanding `index-*.js`.
