# Desktop pilot operations

Pilot is an unlisted, **publicly readable** feed. Operations distributes direct links to roughly 100 recipients across Windows x64, Apple Silicon and Intel Mac according to measured platform shares. Keep every platform represented. The random directory is a persistent routing identifier stored in desktop/pilot-path.txt and visible in the repository. Never rotate it for an existing cohort or add a public listing, website entry or directory index. Updates need no login. Only pilot builds poll it. Anyone with a URL can fetch an installer. If the cohort requires an access list, stop before publication and arrange authenticated distribution. GitHub Actions artifacts on this public repository also have repository-wide read visibility. Never include accounts, secrets or real projects in evidence.

Pilot uses the stable shell identity, policies and signed configuration. Only its compiled update path and manifest names differ. Do not install it alongside another version of this shell, including test. Legacy Open Design 0.27.4 is a separate application. Install the legacy client first in its own default directory. Its installer cannot protect the new client if someone later selects an overlapping path. Keep both clients' defaults.

## Verification

Run the existing [Desktop Release workflow](../.github/workflows/desktop-release.yml) manually. The coinstall choice invokes a [read-only reusable workflow](../.github/workflows/desktop-coinstall.yml) without inherited secrets. Release jobs are skipped. Each artifact contains SHA256SUMS.txt. Windows has no Authenticode signature and macOS uses a local ad hoc signature without Developer ID or notarization. Never distribute verification builds to customers.

```bash
gh workflow run desktop-release.yml --repo nexu-io/openmotion --ref main -f channel=coinstall -f publish=false -f sign=false -f notarize=false
gh run list --repo nexu-io/openmotion -w desktop-release.yml --event workflow_dispatch --limit 5
gh run download "$RUN_ID" --repo nexu-io/openmotion -D "$TMPDIR/desktop-$RUN_ID"
```

The [hosted exercise](../desktop/scripts/coinstall.py) pins official 0.27.4 assets, writes a synthetic project file, checks process identity and protocol launches, and checks the file hash at each checkpoint. It uses the pinned updater against loopback, verifies the downloaded payload and applies it externally. The unsigned harness cannot prove the native signed replacement path. On clean devices verify real project reopening, account isolation, security prompts, keychain and login items, OS restart, Portable behavior, reverse installation, both uninstall orders and signed in-app upgrade through restart. Check the legacy project after each step. Keep credentials out of recordings.

## Publication after separate approval

Require an approved current main SHA, reviewed version, unused object names, matching runtime origin, accepted signed-device results and a recovery build. Never push desktop-test to rehearse. Do not change signed configuration or minimum shell version as part of these commands.

| Purpose | Required configuration |
| --- | --- |
| Common | SENTRY_DESKTOP_DSN. Set OPENMOTION_DESKTOP_ROOT_PUBLIC_KEY_SPKI, OPENMOTION_MURMUR_APPLE_TEAM_ID and OPENMOTION_MURMUR_WIN_THUMBPRINTS to the approved build trust anchors when enabled. |
| Apple | APPLE_SIGNING_CERTIFICATE_BASE64 and APPLE_SIGNING_CERTIFICATE_PASSWORD, plus APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID or APPLE_API_KEY, APPLE_API_KEY_ID and APPLE_API_ISSUER |
| Windows | Choose unsigned explicitly if approved. Auto uses PFX when available and warns otherwise. PFX requires WIN_CSC_LINK and WIN_CSC_KEY_PASSWORD. Azure Artifact Signing requires AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET and variables AZURE_SIGN_ENDPOINT, AZURE_SIGN_ACCOUNT, AZURE_SIGN_PROFILE, WIN_PUBLISHER_NAME. SSL.com eSigner requires ESIGNER_STOREPASS (username and password joined by a vertical bar), ESIGNER_TOTP (base64), ESIGNER_CREDENTIAL_ID and variable WIN_PUBLISHER_NAME. Explicit signing failures block upload. |
| Storage | CLOUDFLARE_R2_RELEASES_BUCKET, CLOUDFLARE_R2_RELEASES_URL, CLOUDFLARE_R2_RELEASES_AK, CLOUDFLARE_R2_RELEASES_SK. Use the default https://releases.open-design.ai origin. |
| Stable only | Workflow GitHub token with contents write, SENTRY_AUTH_TOKEN for source maps, optional FEISHU_DESKTOP_NOTIFY_WEBHOOK and FEISHU_DESKTOP_NOTIFY_SECRET when notifications are enabled |

Signed rehearsal and pilot publication are separate authorizations. Replace azure with pfx, sslcom or unsigned only according to the approved signing plan.

```bash
gh workflow run desktop-release.yml --repo nexu-io/openmotion --ref main -f channel=pilot -f publish=false -f sign=true -f notarize=true -f include_mac_x64=true -f windows_signing=azure
gh workflow run desktop-release.yml --repo nexu-io/openmotion --ref main -f channel=pilot -f publish=true -f sign=true -f notarize=true -f include_mac_x64=true -f windows_signing=azure
```

Pilot writes only under https://releases.open-design.ai/open-motion/desktop/pilot-081186451c11c0312b18e8d4dddd59ee/ including both Mac DMGs and ZIPs, Windows Setup and Portable, blockmaps, three staging manifests and pilot.yml and pilot-mac.yml. It skips GitHub Releases, source map upload and notifications. Verify each public manifest against the reviewed version, sizes, SHA-512 and architecture before sharing links. Check platform signatures and Apple notarization independently. Writes across platforms are not transactional.

## Pause, withdraw and recover

These are production operations. Obtain separate approval, record the live manifests, stop concurrent writers and confirm the affected version first. Use an approved operator shell with AWS CLI, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, RELEASE_S3_ENDPOINT and RELEASE_BUCKET already configured. Restrict the operator policy to the exact prefix from desktop/pilot-path.txt, currently open-motion/desktop/pilot-081186451c11c0312b18e8d4dddd59ee/ and allow reads from stable only for promotion. Use the locked desktop dependencies. Cancel only the identified active pilot run. Pause removes both active feeds. Withdrawal also removes the specified version's installers, archives, blockmaps and staging manifests. A missing feed produces an update-check error. Caches and already downloaded copies can survive withdrawal.

```bash
gh run cancel "$RUN_ID" --repo nexu-io/openmotion
node desktop/scripts/pilot-control.mjs pause 0.2.2 --apply
node desktop/scripts/pilot-control.mjs withdraw 0.2.2 --apply
```

Never reissue an existing version or restore an older manifest as a rollback. Put the fix or last known good code in a reviewed higher version such as 0.2.3, update both desktop package files, rerun verification and obtain approval. After merge, verify main resolves to that version before running the following command.

```bash
test "$(node -p 'require("./desktop/package.json").version')" = 0.2.3 &&
gh workflow run desktop-release.yml --repo nexu-io/openmotion --ref main -f channel=pilot -f publish=true -f sign=true -f notarize=true -f include_mac_x64=true -f windows_signing=azure
```

## Graduate without reinstalling

Publish a strictly higher stable version with the same signing identity under separate stable authorization. This writes the public stable prefix, creates the desktop-vVERSION GitHub Release and tag, and can upload source maps and send configured notifications. Verify the stable release first. The promotion tool checks the exact file set and SHA-512, copies stable binaries to pilot, then exposes the stable manifests under pilot names. Clients install a normal higher version and subsequently poll stable. Keep this bridge available for returning clients. Continue mirroring later approved stable versions for stragglers if needed. Blockmaps are optional for this transition and clients may fetch full packages. The example assumes the highest pilot was 0.2.2.

```bash
gh workflow run desktop-release.yml --repo nexu-io/openmotion --ref main -f channel=stable -f publish=true -f sign=true -f notarize=true -f include_mac_x64=true -f windows_signing=azure
# After stable verification and separate approval for the pilot bridge
node desktop/scripts/pilot-control.mjs promote 0.2.3 --apply
```
