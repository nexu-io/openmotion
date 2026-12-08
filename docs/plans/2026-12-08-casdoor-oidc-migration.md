# Self-hosted OIDC migration with Casdoor

Status: implemented; all seventeen acceptance IDs passed on 2026-12-08, including verified recovery of the original edited file. See [execution results](#execution-results-2026-12-08).

Date: 2026-12-08. Source baseline: `origin/main` at `c878c79f`. Working branch: `codex/casdoor-oidc`.

## Goal and confirmed scope

Replace the active development authentication bypass with Casdoor-backed `AUTH_MODE=oidc`, while preserving existing workspace content and the explicitly enabled local Agent workflow. Reuse OpenMotion's existing OIDC, browser-session, RBAC, OAuth 2.1 and PAT implementations.

The confirmed first target is the existing local Studio/API installation. Casdoor remains a separate self-hosted service. Moving OpenMotion to another machine, switching the model gateway, opening public ingress and publishing a release are separate changes. Retain deterministic `AUTH_MODE=dev` fixtures and examples as an explicit development option.

`AUTH_MODE` and `NODE_ENV` control different boundaries. A local workstation may use `AUTH_MODE=oidc` with `NODE_ENV=development`. Keep the existing prohibition on enabling host CLI execution in production.

### Confirmed decisions

The user confirmed both scope recommendations on 2026-12-08:

1. Switch the current local Studio/API first; do not move OpenMotion to the WSL host as part of this change.
2. Create a dedicated Casdoor business account to adopt the existing development workspace and its content. Keep Casdoor's built-in administrator account for identity administration.

The dedicated business identity was verified through real OIDC login and the provider directory, then explicitly adopted the existing development identity. Its stable subject, original inventory, credentials and recovery record remain outside the checkout.

## Verified pre-change baseline and gaps

This table records the baseline used to scope implementation. It is historical context; the completed behavior and verification results are recorded below.

| Boundary | Current behavior | Migration consequence |
| --- | --- | --- |
| [Configuration](../../src/infra/config.ts) | The application schema already defaults to `oidc`; the Compose example and fallback select `dev`. OIDC requires an issuer, client ID and a session secret of at least 32 characters. | Configure the actual running process, rather than changing only the schema default or an unused environment file. |
| [OIDC client](../../src/auth/oidc.ts) | Discovery, Authorization Code + S256 PKCE, nonce/state binding, JWKS verification, callback validation and claim configuration already exist. Confidential clients use `client_secret_post`. `discover()` currently accepts upstream `doc.issuer` without checking it against `OIDC_ISSUER`, and `completeCallback()` collapses `jose` verification failures without redacted diagnostics. | Prefer a configuration-based integration, plus small hardening: validate `doc.issuer` against configured `OIDC_ISSUER` (OIDC Discovery §4.3) and log redacted server-side verification failure codes without raw tokens. |
| [Identity store](../../src/auth/store.ts) | The local identity key is `users.oidc_sub`. A new subject receives a personal workspace. The development principal is `dev:local`. `ensureDevTenant()` uses `ON CONFLICT (id) DO UPDATE`, which overwrites `email` and `displayName` if `AUTH_MODE=dev` ever targets an adopted `DEV_USER_ID`. | A mode change alone does not attach the existing development workspace to the new identity. Guard `ensureDevTenant()` so accidental `AUTH_MODE=dev` startup aborts when `DEV_USER_ID` is already bound to a non-`dev:local` subject. |
| [Optional cloud identity](../../src/auth/amr-identity.ts) | An AMR identity client is created when an OpenDesign internal token is configured, independently of the selected OIDC issuer. | The self-hosted profile must leave AMR identity credentials unset. Do not send Casdoor subjects to the OpenDesign identity service. |
| [Embedded Agent wiring](../../src/entrypoints/api.ts), [runner](../../src/services/local-agent/runner-service.ts) and [PAT service](../../src/auth/pat.ts) | The runner supports an injected `resolveMcpConnection`, but the API does not provide one. Its default connection uses `DEV_PAT` only in dev mode. `createPat()` only accepts day-granularity `expiresInDays` (1–365), and `listPats()` returns all PAT rows (including revoked ones) to `/motion-api/tokens`. | Existing embedded Agent turns would fail after an OIDC-only configuration change. Supply a turn-bounded, user/workspace-scoped credential that strips `workspace:admin` and does not pollute user-facing `/motion-api/tokens` listings. |
| [Local Agent & WorkBuddy routes](../../src/routes/local-agent.ts) | WorkBuddy sign-in requires `auth.authMode === 'dev'`, while `GET /motion-api/local-agent/status` checks only `projects:read` (exposing host CLI paths/versions/WorkBuddy state to any signed-in user and causing Studio's `WorkBuddyConnection` component to poll `/workbuddy/sign-in` into 403 toasts). Other local-agent routes also lack a host-operator check. | Enforce one shared host-operator policy across all `/motion-api/local-agent/*` routes: deny non-operators with 403 on execution, abort, thread reset and WorkBuddy authorization, and return a disabled status payload from `GET /status` for non-operators. |
| [Browser logout](../../src/auth/routes.ts), [Account UI](../../studio/src/motion/AccountSettings.tsx) and [silent sign-in](../../studio/src/motion/odSilentSignIn.ts) | Hosted browser logout revokes the OpenMotion session; upstream logout runs only for specially marked desktop sessions. Studio's `buildLoginUrl()` never passes `prompt=login` or `switch=1`, and `odSilentSignIn.ts` runs a hidden-iframe `prompt=none` attempt on cold signed-out loads (5s timeout). | Do not promise Casdoor-wide logout. Provide an explicit `prompt=login` / account-switch sign-in path in Studio so switching accounts does not silently re-authenticate the active Casdoor SSO session, and verify or disable hidden-iframe `prompt=none` if Casdoor blocks framing or cross-origin cookies. |

The deployed Casdoor discovery advertises S256 PKCE, `client_secret_post`, RS256 and JWKS. Casdoor v4.34.0 source uses the stable user ID as `sub` and supports `JWT-Standard`, whose profile claims use `name` and `picture`. Discovery is compatibility evidence, not proof of a completed authorization-code login.

## Recommended identity and application setup

Create a dedicated business organization, such as `openmotion`, and a confidential application, such as `openmotion-web-local`. Keep the built-in Casdoor administrator organization for identity administration.

- Enable Authorization Code + S256 PKCE and `client_secret_post`.
- Use RS256 with a maintained signing certificate and `JWT-Standard` profile claims. Validate the actual issued ID token before accepting these settings as complete.
- Request `openid profile email`; map `sub`, `email`, `name` and `picture` through the existing client behavior.
- Register the exact Studio callback. For the standard local origin this is `http://127.0.0.1:4173/auth/callback`. Treat `localhost` as a different origin; do not add wildcard redirects.
- Begin with administrator-created business accounts and public registration disabled. Registration, email delivery and organization membership automation can be designed separately.
- Leave `OIDC_CLAIM_WORKSPACE` empty initially. OpenMotion remains authoritative for its workspace memberships and roles; a Casdoor administrator or group does not automatically receive OpenMotion administrator access.

The browser and API must reach the same canonical Casdoor issuer. Do not replace the issuer with `localhost` or `host.docker.internal` for only the server side. If the API later runs in a container, verify discovery, token exchange and JWKS from that container as well as from the browser. The existing media-URL SSRF policies do not need to be weakened for this integration.

## Applied runtime profile

The following profile is applied to the local native API. Real credentials are stored in the external host configuration, outside the checkout. Note that `npm run dev` hardcodes `--env-file=.env.development`, `npm start` loads no env file, and `deploy/docker-compose.yml` defaults `AUTH_MODE` to `dev` without host CLI bridge variables; launch the native host API process with the explicit external OIDC env file (for example `node --env-file=<external-oidc-env> --experimental-strip-types src/entrypoints/api.ts`) so `.env.development` cannot silently override `AUTH_MODE=oidc`.

| Setting | Proposed value or rule |
| --- | --- |
| `AUTH_MODE` | `oidc` |
| `NODE_ENV` | Keep `development` for the existing local workstation workflow. |
| `APP_PUBLIC_ORIGIN` | The chosen canonical Studio origin; initially `http://127.0.0.1:4173`. |
| `OIDC_ISSUER` | The canonical browser-reachable Casdoor origin. |
| `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | Dedicated OpenMotion application credentials; server side only. |
| `OIDC_CALLBACK_URL` | Exact registered `<APP_PUBLIC_ORIGIN>/auth/callback`. |
| `SESSION_SECRET` | Newly generated secret, at least 32 characters; stable across API restarts. |
| `OIDC_SCOPES` | `openid profile email` |
| `OIDC_CLAIM_SUB` / `OIDC_CLAIM_EMAIL` / `OIDC_CLAIM_NAME` | `sub` / `email` / `name` with Casdoor `JWT-Standard`. |
| `OIDC_CLAIM_WORKSPACE` | Unset. |
| `LOCAL_AGENT_OPERATOR_OIDC_SUB` | Exact immutable Casdoor `sub` of the designated local host operator (matched against `auth.authUserId`); unset denies host CLI execution and WorkBuddy authorization in OIDC mode. |
| `MCP_OAUTH_MODE` | Keep `proxy`; external MCP clients continue using OpenMotion OAuth 2.1 or scoped PATs. |
| `MODEL_GATEWAY_MODE` | Preserve the current selection. An authentication change does not select a model gateway. |
| OpenDesign identity / One Tap credentials | Unset for this self-hosted profile. |
| OpenDesign billing sync | Disable for this self-hosted profile. |

Local HTTP is the initial workstation integration boundary. A public or production deployment needs a separately chosen HTTPS issuer, Studio origin, callback registration and preview isolation configuration.

## Existing workspace adoption

Confirmed approach: explicitly bind the existing development user to one designated Casdoor business identity, preserving the internal user UUID, workspace UUID, project IDs, asset IDs and history. Other business accounts retain the existing first-login personal-workspace behavior.

Implement this as a deliberate maintenance operation, not an automatic first-login claim:

1. Identify the target Casdoor organization/account and validate its stable subject through the trusted provider directory and a verified OIDC token during preflight. Never match accounts by display name or email alone.
2. Capture a private inventory and recovery record outside the repository. Provide a dry run showing the precise user/workspace mapping and credential revocations.
3. Require the expected `dev:local` identity and workspace relationship. Abort on a subject already bound to another local user, unexpected memberships or a changed inventory. Do not merge users automatically. Guard `ensureDevTenant()` so an accidental `AUTH_MODE=dev` process targeting the adopted database refuses startup/provisioning instead of overwriting the adopted user's `email`/`displayName` or granting dev bypass.
4. In one database transaction, replace the development subject binding and profile metadata while retaining internal identities. Clear `users.plan_tier` from `'dev'` to `NULL` (with `MODEL_GATEWAY_MODE=newapi`, `/motion-api/account/summary` already derives `plan: 'self-hosted'` from the gateway); do not assign a paid entitlement.
5. Revoke all credentials belonging to the development principal and invalidate corresponding auth caches before accepting traffic:
   - mark `auth_sessions` revoked and delete their `om:auth:session:<tokenHash>` keys (plus `oidc:id_token:*`, `om:amr:*` if present) in Redis (changing `SESSION_SECRET` does not revoke opaque database-backed sessions);
   - mark `personal_access_tokens` revoked;
   - mark `oauth_tokens` revoked and clear `refresh_token_hash = NULL` (matching `revokeOAuthClientForUser`);
   - invalidate unconsumed `oauth_authorization_codes` for the development user and purge transient `om:oauth:consent:*` Redis keys.
6. Require a fresh OIDC login and verify the existing workspace and content. No project-file or CAS-key rewrite is needed.

The designated account must resume the existing workspace on its first successful login after adoption. Creating an empty replacement workspace for that account does not satisfy acceptance.

## Preserve the local Agent workflow

Treat access to host credentials and CLI execution as a separate privilege from owning a workspace. Every new OIDC account can own a personal workspace, so checking only `role=owner` would expose host capabilities to additional users.

- Add one explicit host-operator identity binding (`LOCAL_AGENT_OPERATOR_OIDC_SUB`, matched against the caller's immutable `auth.authUserId` / `users.oidc_sub`, never email or display name) for OIDC local execution; deny by default when it is absent. Apply it consistently across every `/motion-api/local-agent/*` route: execution (`POST /projects/:projectId/turns`), run abort (`POST /runs/:runId/abort`), thread reset (`DELETE /projects/:projectId/thread`), project history (`GET /projects/:projectId/history`) and WorkBuddy authorization (`/workbuddy/sign-in*`) return `403` for non-operators, while `GET /motion-api/local-agent/status` returns a disabled payload (`enabled: false, providers: []`) for non-operators so host CLI paths/versions/WorkBuddy state are not leaked and Studio does not trigger 403 WorkBuddy polling toasts. Retain project/workspace access checks and the production prohibition.
- Inject the runner's existing `resolveMcpConnection` seam from the API. Issue an expiring, current-user/current-workspace MCP credential whose scopes are strictly intersected with the caller's permissions and `DEFAULT_PAT_SCOPES` while stripping `workspace:admin` (matching OAuth 2.1). Do not reuse `DEV_PAT`, pass browser cookies to `/mcp`, or issue an administrator-wide token.
- Match credential lifetime to the bounded Agent turn (`LOCAL_AGENT_TURN_TIMEOUT_MS` plus a short safety buffer such as 60 seconds, using sub-day expiry rather than `createPat()`'s 1–365 day `expiresInDays` limit). Revoke/clean up the credential on success, cancellation, timeout and failure; expiration covers an interrupted API process. Keep ephemeral Agent credentials isolated from user-facing `GET /motion-api/tokens` listings so turns do not accumulate permanent revoked PAT entries in Account Settings, and keep the raw token inside the existing server-to-CLI credential boundary.
- Replace WorkBuddy's dev-mode-only condition with the shared trusted-local-operator policy. Preserve user-bound sign-in state, explicit cancellation and isolated credential storage.
- Keep existing conversation persistence, MCP editing and native Undo/Redo behavior. Do not introduce a second editing path or change the desktop host bridge.

## Implementation packages

| Package | Expected files or boundaries | Completion condition |
| --- | --- | --- |
| Runtime profile, OIDC hardening and Casdoor application | External configuration, `deploy/.env.example`, `deploy/README.md`, `src/auth/oidc.ts`, `studio/src/motion/AccountSettings.tsx`, `studio/src/motion/ApplicationChrome.tsx`, `studio/src/motion/odSilentSignIn.ts`; a narrowly scoped startup change only if required by the actual launch path. | The effective process configuration is OIDC and contains no committed credentials. Discovery validates `doc.issuer` against `OIDC_ISSUER` with redacted verification diagnostics. Studio supports explicit account switching (`prompt=login` / `switch=1`) and handles Casdoor silent sign-in without a 5s cold-load stall. Explicit dev fixtures remain usable. |
| Development identity adoption | A dedicated maintenance script, `src/auth/store.ts` (`ensureDevTenant` adopted-user guard), existing auth schema and affected migration tests. | Dry run, transactional adoption, conflict rejection, full credential/code/cache revocation, `ensureDevTenant` guard and recovery records work without changing content identities. No database schema change is currently expected. |
| Embedded Agent compatibility | `src/entrypoints/api.ts`, `src/services/local-agent/runner-service.ts`, `src/routes/local-agent.ts`, `src/auth/pat.ts`, `src/auth/store.ts`, `src/infra/config.ts`, the minimum shared policy boundary and affected tests. | The bound local operator (`LOCAL_AGENT_OPERATOR_OIDC_SUB`) can use Agents through turn-bounded, non-admin MCP credentials that do not pollute `/motion-api/tokens`; non-operators get disabled status on `GET /status` and 403 on all execution/WorkBuddy routes, and production retains its prohibition. |
| Documentation and onboarding | `docs/product/architecture.md`, `docs/local-agents.md`, `deploy/README.md`, and affected MCP onboarding guidance. | OIDC identity, local operator privilege, cloud-specific features, PAT replacement and logout limits are described consistently. |

The architecture was reviewed as a whole and updated for the implemented OIDC adoption, local operator policy and temporary credential lifecycle. Existing descriptions of the cloud gateway do not imply that Casdoor requires cloud identity or billing.

## Acceptance and validation

### Execution rules and evidence

Every acceptance item below is required. Record `Not run`, `Passed`, `Failed` or `Blocked` for each ID, with the tested source snapshot, runtime profile, execution time, exact command or browser steps, expected result and observed result. The completed per-ID results follow the acceptance definitions.

Keep deterministic tests, live Casdoor/browser acceptance and recovery drills as separate evidence. A mock identity provider, discovery response, successful build or HTTP 200 alone does not pass a live-login item. Keep raw tokens, passwords, client secrets, personal account details, database inventories and recovery records outside the repository; evidence must redact secrets.

Before cutover, freeze an inventory of the current internal user/workspace IDs, original project/asset ID sets, current versions/revisions, history references, CAS keys/digests and relevant record counts. Record which of Claude Code, Codex and WorkBuddy are configured and working. Use disposable fixtures for editing, uploads, token lifecycle and export checks; do not alter original user content to manufacture acceptance evidence.

### Deterministic implementation gates

| ID | Operation or condition | Required result | Evidence |
| --- | --- | --- | --- |
| D01 — Repository checks | Use the CI-pinned Node version; run `npm run check`, `npm run typecheck:studio`, `npm run build:studio`, `git diff --check` and affected tests. | Every required command exits successfully. Explicit dev fixtures remain usable. | Commands, Node version, exit codes and test totals for the tested SHA. |
| D02 — Identity adoption | Run the maintenance operation against database fixtures: dry run, successful adoption, repeated execution, conflicting subject, changed workspace relationship, an injected failure inside the transaction, and an accidental `ensureDevTenant()` call against the adopted database. | Dry run performs zero writes. Successful adoption retains internal identities/content, clears `plan_tier`, revokes sessions/PATs/OAuth tokens (`refresh_token_hash = NULL`) and unconsumed `oauth_authorization_codes`, and evicts Redis auth/consent keys. Repetition makes no additional changes; conflicts reject without merging users; injected failure rolls back all database changes; `ensureDevTenant()` refuses to overwrite or bypass an adopted `DEV_USER_ID`. | Before/after identity, credential and content assertions, transaction rollback assertions, `ensureDevTenant` rejection check and sanitized dry-run output. |
| D03 — Authentication failures | Exercise missing/wrong state cookie, nonce mismatch, discovery `doc.issuer !== OIDC_ISSUER` mismatch, token issuer/audience mismatch, expired or wrongly signed ID token, authorization-code replay, cancelled login, unsafe `returnTo` and cross-origin cookie writes. | No invalid flow creates a session or grants access. Discovery issuer drift is rejected before login/token exchange. Unsafe redirects cannot leave the application; cross-origin mutations receive 403. Valid cancellation returns to a safe page without a new session. | Focused OIDC/session/CSRF tests with positive controls. |
| D04 — Agent credential lifecycle | Exercise success, cancellation, timeout, provider error and API-process interruption using controlled Agent fixtures. | Temporary credentials belong to the caller/workspace, strip `workspace:admin`, do not exceed the caller's scopes, use a turn-bounded sub-day TTL (`LOCAL_AGENT_TURN_TIMEOUT_MS` + buffer), do not appear in or pollute `GET /motion-api/tokens`, and are revoked/cleaned up on every completed terminal path. Interrupted-process credentials expire within their recorded bounded lifetime. A reused revoked/expired credential is rejected. | Credential scope/expiry/listing assertions, lifecycle results and rejection checks without logging raw tokens. |
| D05 — Host operator policy | Test the designated operator (`LOCAL_AGENT_OPERATOR_OIDC_SUB`), an unrelated workspace owner, missing operator binding and production with the local bridge enabled across all `/motion-api/local-agent/*` routes. | Only the designated operator on the explicitly enabled non-production host can execute host Agents, manage threads/runs or initiate WorkBuddy authorization. Unrelated identities and missing binding receive `enabled: false, providers: []` from `GET /status` (no CLI paths or WorkBuddy state leaked) and `403` on execution, abort, history/thread and WorkBuddy routes. Production startup retains its existing rejection. | Shared-policy/router/runner tests covering `GET /status` and mutating/WorkBuddy routes, including a second user who owns a personal workspace. |

Focused suites include `tests/cloud/auth-oidc-dev.test.ts`, `tests/cloud/mcp-http.test.ts`, `tests/cloud/local-agent.test.ts`, `tests/cloud/workbuddy-auth.test.ts`, database-backed adoption tests and affected Account/Auth Recovery tests. Run desktop checks only if implementation changes a desktop boundary. Add tests for new migration and policy behavior where the current suites do not cover it.

### Live local-workstation acceptance

Use the dedicated business account as account A and a separate ordinary business account as account B. The test boundary is the current local Studio/API plus the actual self-hosted Casdoor service.

| ID | Operation or condition | Required result | Evidence |
| --- | --- | --- | --- |
| L01 — Effective configuration | Start the intended local launch path with the external OIDC profile. In a clean browser context, request `/auth/me`; inspect the authentication state after a valid login. | The API is healthy; unauthenticated `/auth/me` returns 401. After login it reports `authMode=oidc` and `authMethod=session_cookie`, with account A and the adopted workspace. No development bypass or AMR identity/billing request occurs in this profile. Guest-readable catalog pages may remain public. | Redacted effective configuration, API responses and outbound-request assertions/observations for the exercised flows. |
| L02 — Real login and profile | Open a protected original-project URL while signed out, complete the actual Casdoor Authorization Code + PKCE flow, and refresh the resulting page. | The callback uses the exact registered origin. The verified ID token has the expected issuer, audience, stable subject, nonce and RS256 signature. Studio returns to the requested project/page and shows the intended account name/profile, without a redirect loop or extra login on refresh. | Browser recording/screenshots, redacted callback-stage results and server-side claim-validation results. Do not retain the raw ID token in public evidence. |
| L03 — Existing content retained | Compare the frozen pre-cutover inventory with the post-adoption database and UI; open existing projects, available version/history views and representative media. | Internal user/workspace IDs and every original project/asset ID are unchanged; original versions/revisions, history references and CAS keys/digests match the inventory. All original projects appear under account A. No empty replacement workspace, missing record or content rewrite is accepted. | Inventory comparison with zero unexplained differences, plus browser checks of existing content. Capture the actual count at cutover rather than hard-coding an earlier snapshot. |
| L04 — Previous credentials rejected | Before reopening traffic, try a captured old dev session, old stored PAT, old OAuth access/refresh token, unconsumed dev OAuth authorization code and synthetic `DEV_PAT` against their protected API/MCP/OAuth boundaries after adoption and cache invalidation. | Every old credential and code is rejected immediately (401/400); none can read, mutate or mint fresh tokens for the adopted workspace through a stale cache entry. Newly issued OIDC/session and scoped credentials still work. | Database revocation evidence and HTTP rejection results, with positive controls and secrets kept private. |
| L05 — Account isolation | Sign in as B; request A's workspace explicitly, open Settings/Editor and attempt to read/edit an original project and inspect/start a host Agent or WorkBuddy authorization. | B receives its own workspace, with no automatic membership in A's. Cross-workspace requests are denied according to the existing route contract, returning 403 or 404 and no private content; there are zero unauthorized writes. `GET /motion-api/local-agent/status` returns disabled with no host CLI metadata and Studio shows no 403 WorkBuddy polling toast; host execution/authorization returns 403 even though B owns a workspace. | Two-account browser/API checks and unchanged target revision/content after denied operations. |
| L06 — Logout and account switching | Sign out of OpenMotion, retry the revoked session, refresh Studio, then switch from A to B and back using Studio's sign-in/switch flow. Also test a cold signed-out load (silent sign-in behavior) and cancel one interactive login. | Logout revokes the local session; protected requests with it return 401. The page remains signed out until a new sign-in action. Switching from A to B triggers Casdoor interactive login (`prompt=login` / `switch=1`) rather than silently re-authenticating A, and reaches B without retaining A's active workspace or local Agent privileges. Cold signed-out loads do not stall for 5s on a blocked `prompt=none` iframe. Cancellation creates no new session and leaves a usable page. Casdoor's separate SSO session may remain signed in. | Browser checks plus revoked-cookie API results, cold-load timing and account/workspace identity comparisons. |
| L07 — External MCP | Complete an actual OpenMotion OAuth 2.1 proxy authorization and a separate scoped-PAT connection; initialize MCP and list/read authorized workspace content. Revoke each connection and retry; attempt a write with a read-only PAT and a cookie-only connection. | OAuth and PAT both reach the authorized workspace. Read-only writes receive 403. Revoked credentials, cookie-only authentication and synthetic `DEV_PAT` receive 401. OAuth metadata continues to identify OpenMotion as the proxy authorization server. | Redacted MCP initialization/tool responses, OAuth/PAT revocation results and negative-scope checks. |
| L08 — Embedded Agent continuity | For each of Claude Code, Codex and WorkBuddy that worked in the pre-cutover inventory, run a real turn in a disposable project: read project context, make one small MCP edit, continue the same conversation, then exercise cancellation. Complete the WorkBuddy sign-in/status flow as the designated operator. | Each required provider returns a real result and edits the intended project through MCP. Conversation continuation works; cancel stops the turn. UI reflects the edit and native Undo/Redo works. WorkBuddy completes only the initiating user's sign-in state. No required provider is silently dropped from acceptance. | Per-provider result matrix, browser evidence, project revision/Undo-Redo results and temporary-credential revocation checks. A missing prerequisite is recorded as Blocked, not Passed. |
| L09 — Authenticated product workflow | In disposable acceptance fixtures, create/open a project, edit/save, undo/redo, reload, upload/read an asset and export a short video through the existing worker path. | Saved edits and asset references survive reload; operations remain in the intended workspace with normal revision checks. Export completes and the resulting file plays. The original inventory remains intact. | Browser/API results, saved revision/reference checks, terminal export-job status and playable-file verification. Environment failures are recorded against the affected item. |

### Restart, outage and recovery acceptance

| ID | Operation or condition | Required result | Evidence |
| --- | --- | --- | --- |
| R01 — API restart | With a valid OIDC browser session and stable external secrets, restart the affected API process and reload the workspace. | The valid session resolves to the same user/workspace; projects remain available. No duplicate identity/workspace is created and authentication remains `oidc`. | Before/after identity/count comparisons, process health and browser reload results. |
| R02 — Casdoor unavailable | In a controlled test, interrupt access to Casdoor and try a fresh login; exercise discovery/token/JWKS failure paths, then restore access and retry. | A failed provider flow cannot mint a session or enable dev bypass. Server calls obey their configured timeouts and the user has a recoverable path. An already valid local session follows its existing TTL/revocation contract. Restoring Casdoor permits a fresh login without identity duplication. | Controlled-failure test results and live recovery evidence; distinguish cached discovery/JWKS behavior from a cold request. |
| R03 — Rollback drill | Use an isolated database fixture or clone containing adopted identity state and a new post-cutover content change. Revert the recorded identity/profile binding and launch profile under the documented preconditions; also test a conflicting recovery record. | A deliberate local rollback restores the expected local identity/workspace while retaining both original and new content. Conflicting preconditions stop recovery without changes. Revoked credentials remain revoked. No whole-content-database restore or automatic dev fallback is used. | Repeatable recovery command/procedure, before/after comparisons and conflict/revocation assertions. Do not perform a destructive rollback drill on the daily workbench. |

### Completion gate

- **Implementation ready:** D01-D05 pass on the final implementation source snapshot, and the migration dry run and private recovery record are reviewable before live adoption.
- **Migration accepted:** L01-L09 and R01-R03 pass on the target local installation, with fixture-based recovery and failure evidence where specified. The designated user can log in, find the original workspace/content and complete the agreed production workflow.
- **Open items:** Any `Failed`, `Blocked` or `Not run` item keeps acceptance incomplete. Report the exact item and prerequisite instead of inferring a pass from another evidence tier. Required provider availability is determined by the recorded pre-cutover inventory.
- **Delivery:** Provide the tested source identity (commit SHA, or base SHA plus a digest of uncommitted source files), effective non-secret configuration, per-ID result matrix, private evidence locations and recovery procedure. Keep implementation completion, live acceptance and subsequent human feedback distinct.

### Execution results (2026-12-08)

All seventeen acceptance IDs passed on the local installation. The final L03 blocker was resolved by extracting the exact original edited HTML from an existing Redis append-only log and restoring its missing immutable object. Database comparisons and physical object reads both passed. Changes remain uncommitted on `codex/casdoor-oidc`; no branch was pushed or merged. The tested source identity is base commit `c878c79f6f973f257d9228fc49b055b6f79535fb` plus source SHA-256 `30d4c7fb77ba317797f13a9a64c3b6c6aecd16807058839a30e42b8e800d491c`. The private `validation-source.json` lists the changed implementation/configuration/test files and each hash; prose and browser artifacts are excluded from this implementation digest.

Private evidence is under `~/.config/openmotion/oidc-migration-20261208/` (`<evidence>` below). `acceptance-results.json` records the source identity, profile, per-ID checks, timestamps, expected/observed outcomes and evidence paths. `validation-logs/` retains command output. Secrets, browser state, personal inventory and the recovery record remain outside Git.

The effective native runtime uses `AUTH_MODE=oidc`, `NODE_ENV=development`, Studio/callback origin `http://127.0.0.1:4173`, `MCP_OAUTH_MODE=proxy`, the existing `MODEL_GATEWAY_MODE=mock`, and the explicitly bound local operator. AMR identity and One Tap credentials are absent; cloud billing synchronization is disabled. The API launch profile is `~/.local/state/openmotion-dev/runtime.env`; `runtime-profile.json` records non-secret settings.

| ID | Result | Observed result and retained evidence |
| --- | --- | --- |
| D01 | Passed | CI-pinned Node v26.11.1; `npm run check`, Studio/backend typechecks, Studio build and `git diff --check` passed. The final backend group passed 186/186 tests with PostgreSQL adoption and Redis cases enabled, the affected Studio group passed 62/62, and MCP onboarding/routes passed 34/34. See `validation-logs/`. |
| D02 | Passed | Real PostgreSQL isolated-schema tests verify zero-write dry run, retained content/identities, revocation/cache eviction, conflicts, idempotence, rollback after an injected failure, and refusal of dev provisioning after adoption. The live private record and applied result are `identity-adoption.json` and `identity-adoption.json.result.json`. |
| D03 | Passed | Callback binding, nonce, issuer/audience, expired/future/wrongly signed token, code/state replay, cancellation, unsafe redirect and CSRF checks passed. Valid two-second clock skew is accepted; thirty-second future/expired tokens remain rejected. Diagnostics expose only allowlisted error codes/claim names. |
| D04 | Passed | Success, abort, timeout and provider-error fixtures revoke scoped temporary credentials. Cache-independent deadline verification covers interruption. Live Agent turns retained caller/workspace scope, no admin scope, at most the configured 30-minute turn plus 60 seconds, no directory rows and no surviving temporary keys. See `oidc-*-credential-evidence.json` and the backend log. |
| D05 | Passed | Operator/non-operator, missing binding, mode mismatch and production safety tests passed; every host route was exercised. Live ordinary account B owns a separate workspace, receives disabled status and cannot execute or authorize host Agents. |
| L01 | Passed | Healthy OIDC process; anonymous `/auth/me` is 401 and real sessions report `oidc` / `session_cookie`. Cloud identity/billing clients are disabled by the effective profile. See `runtime-profile.json` and `live-base-results.json`. |
| L02 | Passed | Real Casdoor PKCE login validates RS256/JWKS, issuer, audience, stable subject and nonce. Signed-out original-project navigation returns to that project and stays authenticated on refresh. See `live-base-results.json`, `browser-relogin-a.js.result.txt` and `protected-project-oidc-return.png`. |
| L03 | Passed | Adoption-time and final database comparisons preserve all 8 original projects, 57 current files, 22 versions, 233 version-file rows, 22 history entries, the work round and original assets/asset versions. All 55 distinct original current/history objects were physically read and matched their original SHA-256. Recovery restored 51 missing project/history objects and the original video without changing IDs, versions, history or references. The sample's restored closing composition opens in Studio and its pinned versions read through MCP. See `final-original-content-results.json`, `original-media-restoration.json`, `verified-cas-restoration.json`, `original-cas-availability.json`, `restored-original-read-proof.json` and `browser-restored-sample.js.result.txt`. |
| L04 | Passed | Old session, PAT, OAuth access token and synthetic dev PAT return 401; old refresh token and unused authorization code return 400. Positive OIDC and new scoped MCP credentials work. See `old-credential-rejection.json` and `live-base-results.json`. |
| L05 | Passed | B's 12 cross-workspace/host requests return 403/404, with unchanged target revision. Browser shows the unavailable-project recovery view without A's content or host state. See `live-isolation-results.json` and `account-b-protected-project.png`. |
| L06 | Passed | Logout immediately rejects the old cookie with 401; a cold signed-out page loads in 211 ms with no silent iframe. Controlled cancellation creates no session. Sixteen successive interactive A/B switches pass after the clock-skew fix. Light/dark 1440px/390px sign-in surfaces were inspected. See `browser-logout.js.result.txt`, `browser-switch-stability.js.result.txt` and `ui-themes.js.result.txt`. |
| L07 | Passed | Actual OAuth proxy DCR/PKCE consent/exchange and separate PAT MCP initialization/read passed. A schema-valid MCP write with a read-only PAT is denied with 403; cookie-only, revoked OAuth/PAT and dev credentials fail. All acceptance PATs were revoked afterward. See `live-base-results.json` and `final-mcp-results.json`. |
| L08 | Passed | Claude Code, Codex and WorkBuddy each performed a real MCP edit, continued their existing thread, and aborted a later turn. Studio's native Undo/Redo buttons verified each edit. WorkBuddy browser authorization completed only its initiating operator state; B remains denied. See `oidc-*-result.json`, provider event files, browser screenshots and `workbuddy-live-results.json`. |
| L09 | Passed | OIDC project creation/open/save, persisted edits, Undo/Redo, image upload/read/project reference and worker export passed. The downloaded 5-second 1920×1080 H.264 file passed ffprobe and actual browser playback. See `post-cutover-created-project.json`, `live-product-results.json`, `browser-video-playback.js.result.txt` and `oidc-acceptance.mp4`. |
| R01 | Passed | API restart retains the valid browser identity/workspace and original project access without duplicate provisioning. See `restart-results.json` and browser reload evidence. |
| R02 | Passed | The actual Casdoor application container was stopped and restored while MySQL stayed running: cold discovery failed, a new callback failed without a session/dev fallback, and an existing local session stayed valid. Recovery permits fresh real login. Isolated discovery/token/JWKS timeout tests enforce 10s/15s/5s bounds. See `live-outage-results.json`, recovery browser evidence and the backend log. |
| R03 | Passed | Real PostgreSQL isolated-schema recovery preserves a new post-cutover project and all previous content, rejects conflicting recovery preconditions, and keeps credentials revoked. The daily workbench was not rolled back. See the database adoption/recovery test in the backend log. |

Live acceptance found and fixed two additional integration issues. Casdoor's `nbf` occasionally crossed the local host's second boundary: OIDC verification now allows a fixed five-second clock tolerance while preserving all other token checks. Aliyun OSS's S3 compatibility endpoint rejected presigned GET response-header overrides: that endpoint now uses stored object metadata; other S3 endpoints retain their overrides. This OSS mode does not support per-request download filename/cache-header overrides. Both fixes have deterministic coverage and live verification.

The last recovered original file is 2,609 bytes with SHA-256 `965470b8acbe0eb198ad566cc041fe43e040f269d8532ff30932d39c4e152fee`. It belongs to the sample project's sixth version, recorded as a manual text edit on 2026-12-04. A read-only scan of the existing Redis AOF found its original `SET` value, even though the live cache key had expired. The exact bytes matched the frozen digest before restoration and after downloading the restored object. Normal authenticated HTTP, pinned historical MCP reads and Studio's closing-composition preview passed afterward. The Redis process/data were not reset or rewound, and the user's text edit was retained. See `redis-aof-recovery.json` and `last-original-html-restoration.json`.

This acceptance covers the local HTTP workstation and technical playback. It does not publish a production HTTPS deployment, change the model gateway, or claim human creative approval of the fixture video.

## Cutover and rollback

After approval, implement and validate before changing the active authentication mode. Prepare external configuration, provider application and recovery inventory first; use an isolated preflight where needed to verify the designated subject. Pause local Agent turns and writes during the short adoption/cutover window, apply the transaction and revocations, then restart only the affected OpenMotion processes.

Keep the previous launch configuration and a private identity-adoption recovery record. A deliberate local rollback restores the prior configuration and reverses only the verified identity/profile binding after stopping conflicting writes. It must preserve projects, assets and new work, abort if the recorded preconditions no longer hold, and must not reactivate revoked credentials. Do not roll back the whole content database as a routine authentication recovery step. Never enable dev bypass as an automatic error fallback or on a publicly exposed deployment.

## Execution boundary

The target local host and explicit workspace adoption are implemented, with all required local acceptance checks passed. Administrator-created accounts, no public registration, the existing model-gateway selection and local Agent access limited to the designated host operator remain the active boundary. Merge, push, package publication, public ingress and production deployment require separate authorization.

## Protocol references

- [Casdoor v4.34.0 release](https://github.com/casdoor/casdoor/releases/tag/v4.34.0)
- [Casdoor JWT and standard profile claims](https://github.com/casdoor/casdoor/blob/v4.34.0/object/token_jwt.go)
- [OpenMotion authentication architecture](../product/architecture.md#4-authentication-authorization--multi-tenancy)
- [Local Agent implementation and limits](../local-agents.md#embedded-project-conversations)
- [Desktop client development guidance](../../.agents/skills/desktop-client-dev/SKILL.md)
