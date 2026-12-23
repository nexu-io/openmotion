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

The [hosted exercise](../desktop/scripts/coinstall.py) pins official 0.27.4 assets, writes a synthetic project file, checks process identity and protocol launches, and checks the file hash at each checkpoint. It uses the pinned updater against loopback, verifies the downloaded payload and applies it externally. The unsigned harness cannot prove the native signed replacement path. On clean devices verify real project reopening, account isolation, security prompts, keychain and login items, OS restart, reverse installation, both uninstall orders and signed in-app upgrade through restart. Check the legacy project after each step. Keep credentials out of recordings.

On Windows, use an empty destination or the registered installation of this app. Error 42 means an overlap with the old app or a nested folder under the registered new app, 43 means the path could not be verified and 44 means unrelated files. In the wizard use Back to choose another location. Check that rejecting a nested destination leaves no new directories. Silent installation alone does not register openmotion. The shell registers its protocol at first launch. After uninstall, check the installation folder, the updater cache under %LOCALAPPDATA% and the protocol command. A command belonging to another install must survive. Do not remove user projects or profile data.

## Publication after separate approval

Require an approved current main SHA, reviewed version, unused object names, matching runtime origin, accepted signed-device results and a recovery build. Never push desktop-test to rehearse. Do not change signed configuration or minimum shell version as part of these commands.

| Purpose | Required configuration |
| --- | --- |
| Common | SENTRY_DESKTOP_DSN. Set OPENMOTION_DESKTOP_ROOT_PUBLIC_KEY_SPKI, OPENMOTION_MURMUR_APPLE_TEAM_ID and OPENMOTION_MURMUR_WIN_THUMBPRINTS to the approved build trust anchors when enabled. |
| Apple | APPLE_SIGNING_CERTIFICATE_BASE64 and APPLE_SIGNING_CERTIFICATE_PASSWORD, plus APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID or APPLE_API_KEY, APPLE_API_KEY_ID and APPLE_API_ISSUER |
| Windows | Choose unsigned explicitly if approved. Auto requires a configured PFX and fails if it is unavailable. Signed rehearsals require a signing provider. PFX requires WIN_CSC_LINK and WIN_CSC_KEY_PASSWORD. Azure Artifact Signing requires AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET and variables AZURE_SIGN_ENDPOINT, AZURE_SIGN_ACCOUNT, AZURE_SIGN_PROFILE, WIN_PUBLISHER_NAME. SSL.com eSigner requires ESIGNER_STOREPASS (username and password joined by a vertical bar), ESIGNER_TOTP (base64), ESIGNER_CREDENTIAL_ID and variable WIN_PUBLISHER_NAME. Explicit signing failures block upload. |
| Storage | CLOUDFLARE_R2_RELEASES_BUCKET, CLOUDFLARE_R2_RELEASES_URL, CLOUDFLARE_R2_RELEASES_AK, CLOUDFLARE_R2_RELEASES_SK. Use the default https://releases.open-design.ai origin. |
| Stable only | Workflow GitHub token with contents write, SENTRY_AUTH_TOKEN for source maps, optional FEISHU_DESKTOP_NOTIFY_WEBHOOK and FEISHU_DESKTOP_NOTIFY_SECRET when notifications are enabled |

Signed rehearsal and pilot publication are separate authorizations. Replace azure with pfx or sslcom according to the approved signing plan. Only an explicitly approved Windows unsigned publication may use windows_signing=unsigned. A signed rehearsal requires Apple signing and notarization plus Windows signing. Missing credentials or invalid signatures stop the build. Download all three public signed-* artifacts within three days and check the commit in each artifact name. Verify the embedded app signatures, Apple ticket and Windows publisher on devices. Publication rebuilds the packages. Record and independently verify the final hashes and signatures again.

```bash
gh workflow run desktop-release.yml --repo nexu-io/openmotion --ref main -f channel=pilot -f publish=false -f sign=true -f notarize=true -f include_mac_x64=true -f windows_signing=azure
gh run download "$RUN_ID" --repo nexu-io/openmotion -p 'signed-*' -D "$TMPDIR/signed-$RUN_ID"
for dir in "$TMPDIR/signed-$RUN_ID"/signed-*; do (cd "$dir" && shasum -a 256 -c SHA256SUMS.txt) || exit 1; done
# Only after device acceptance and publication approval
gh workflow run desktop-release.yml --repo nexu-io/openmotion --ref main -f channel=pilot -f publish=true -f sign=true -f notarize=true -f include_mac_x64=true -f windows_signing=azure
```

Pilot writes only under https://releases.open-design.ai/open-motion/desktop/pilot-081186451c11c0312b18e8d4dddd59ee/ including both Mac DMGs and ZIPs, Windows Setup, version reservations under versions/, blockmaps, three staging manifests and pilot.yml and pilot-mac.yml. It skips GitHub Releases, source map upload and notifications. Verify each public manifest against the reviewed version, sizes, SHA-512 and architecture before sharing links. Check platform signatures and Apple notarization independently. Writes across platforms are not transactional. The workflow requires a current AWS CLI with conditional PutObject, list access restricted to the pilot prefix and support for If-None-Match on the existing storage endpoint. Desktop verification precedes uploads. Each new pilot version must exceed the highest reservation under versions/. A retry may reuse the latest reservation only while the version is neither paused nor withdrawn. Stable and pilot both check each binary and blockmap with HeadObject. Existing objects are downloaded and compared by SHA-256. Matching bytes are skipped, mismatches fail and missing objects use conditional creation. A denied read also fails. Require read access and permission to distinguish missing keys from denied keys. New signatures or build numbers may change bytes even for identical source. If bytes differ, keep the existing artifact and use a higher version for recovery. Never reissue a withdrawn version. Keep versions/VERSION and withdrawn/VERSION permanently. Exclude both prefixes from expiry rules and deny deletion of these records to operators and release jobs. If the endpoint or permissions reject the operation, stop and report it.

Before publishing either active pilot feed, the workflow and promotion tool download every referenced object from the pilot prefix and verify its size and SHA-512 against the manifest. The required set is Windows Setup and the DMG and ZIP for each Mac architecture. A missing or corrupted object blocks both feeds. An independently rerun final job performs these checks again. Feed writes remain separate operations. Keep one writer and stop on any partial switch.

For an approved retry, keep the reviewed main commit fixed, confirm that the failed run belongs to this workflow and channel, and stop other writers. Re-run the failed jobs of that exact run. If an archived manifest already exists or a version has been superseded, release a higher version instead.

```bash
gh run view "$RUN_ID" --repo nexu-io/openmotion --json workflowName,headSha,displayTitle,conclusion
gh run rerun "$RUN_ID" --repo nexu-io/openmotion --failed
```

Both auto and explicit PFX require a Windows certificate and password on every channel. Automatic desktop-test pushes select auto and fail without them. A signed test rehearsal also requires notarization. The notarization opt-out applies only to the test publication path.

## Pause, withdraw and recover

These are production operations. Obtain separate approval, record the live manifests, stop concurrent writers and confirm the affected version first. Use an approved operator shell with AWS CLI, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, RELEASE_S3_ENDPOINT and RELEASE_BUCKET already configured. Restrict the operator policy to the exact prefix from desktop/pilot-path.txt, currently open-motion/desktop/pilot-081186451c11c0312b18e8d4dddd59ee/ and allow reads from stable only for promotion. Use the locked desktop dependencies. Cancel only the identified active pilot run. Run the tool from a clean writable operator directory outside the checkout, with REPO set to the reviewed repository root. It reads both feeds and checks their expected version before any remote change. Keep the local pilot-snapshot-* directory until recovery is complete. Pause archives both feeds under paused/VERSION/ and removes only the two active feeds. An absent feed produces an update-check error, while installed apps remain usable. Withdrawal first persists an immutable withdrawn/VERSION record under the public pilot prefix. Only after that succeeds does it remove the selected version's binaries and blockmaps. If deletion stops midway, keep writers stopped, confirm the expected state is still correct and rerun the same withdrawal command. The tool checks the existing record and continues deletion. Do not rerun publishing jobs for that version. Reservation, direct payload and staging uploads, promotion and final activation reject withdrawn versions. Permission failures and network errors reading the record stop the operation. Only an explicit missing-object response permits publication. It accepts any inactive version, including a newer partial upload. For a failed first release, none requires a reservation, no active feeds and no pause archive. It saves that absence and the version history to a local snapshot. It leaves all feeds, staging files, archived manifests and version reservations intact. Caches and previously downloaded copies may survive. Coordinate a single writer throughout. If a partial write leaves inconsistent feeds, stop for manual reconciliation.

```bash
# Cancel an in-flight pilot run only if one is active
gh run cancel "$RUN_ID" --repo nexu-io/openmotion
# Example A, remove an older release while 0.2.3 stays active
node "$REPO/desktop/scripts/pilot-control.mjs" withdraw 0.2.3 0.2.2 --apply
# Example B, withdraw an incomplete 0.2.3 upload while 0.2.2 stays active
node "$REPO/desktop/scripts/pilot-control.mjs" withdraw 0.2.2 0.2.3 --apply
# Example C, withdraw a failed first upload before any feed existed
node "$REPO/desktop/scripts/pilot-control.mjs" withdraw none 0.2.2 --apply
# Example D, stop an active 0.2.2 feed, then optionally remove its packages
node "$REPO/desktop/scripts/pilot-control.mjs" pause 0.2.2 --apply
node "$REPO/desktop/scripts/pilot-control.mjs" withdraw paused:0.2.2 0.2.2 --apply
```

Never reissue an existing version or restore an older manifest as a rollback. If 0.2.3 was withdrawn, use 0.2.4 or higher in the recovery and promotion examples below. Put the fix or last known good code in a reviewed higher version such as 0.2.3, update both desktop package files, rerun verification and obtain approval. After merge, verify main resolves to that version before running the following command.

```bash
cd "$REPO"
test "$(node -p 'require("./desktop/package.json").version')" = 0.2.3 &&
gh workflow run desktop-release.yml --repo nexu-io/openmotion --ref main -f channel=pilot -f publish=true -f sign=true -f notarize=true -f include_mac_x64=true -f windows_signing=azure
```

## Graduate without reinstalling

**Before the first stable publication, decide how to handle Windows Portable.** Stable still builds and publishes it. The current implementation can register a temporary executable path and take Setup updates. Block stable publication until either that target is removed from stable or its protocol and update behavior has been corrected and verified on Windows. Pilot has only Setup.

Publish a strictly higher stable version with the same signing identity under separate stable authorization. This writes the public stable prefix, creates the desktop-vVERSION GitHub Release and tag, and can upload source maps and send configured notifications. Verify the stable release first. The promotion tool checks the exact file set and SHA-512, copies stable binaries to pilot, then exposes the manifests under pilot names. It rewrites the Windows feed to carry only Setup and its matching top-level path and SHA-512, even when stable offers additional Windows formats. Clients install a normal higher version and subsequently poll stable. Keep this bridge available for returning clients. Continue mirroring later approved stable versions for stragglers if needed. Blockmaps are optional for this transition and clients may fetch full packages. The example assumes the highest pilot was 0.2.2.

```bash
gh workflow run desktop-release.yml --repo nexu-io/openmotion --ref main -f channel=stable -f publish=true -f sign=true -f notarize=true -f include_mac_x64=true -f windows_signing=azure
# After stable verification and separate approval for the pilot bridge
# From the clean operator directory. Use paused:0.2.2 if paused.
node "$REPO/desktop/scripts/pilot-control.mjs" promote 0.2.2 0.2.3 --apply
```
