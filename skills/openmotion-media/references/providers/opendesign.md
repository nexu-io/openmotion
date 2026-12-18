# OpenDesign Cloud media

Based on the Cloud media API contract and the live media catalogue; reviewed 2026-12-18. This is a test-stage contract. Sections: discovery, video model choice, request templates, polling, errors, boundaries.

## Setup and discovery

Open the [Cloud dashboard](https://open-design.ai/cloud/dashboard), select the workspace and open API keys. Save its Cloud Key and the gateway origin shown there in editor **Model providers**. Do not substitute the website origin. A trailing `/v1` is normalized away. Environment alternatives are `OPENDESIGN_API_KEY` and `OPENDESIGN_MEDIA_ORIGIN`; the saved configuration takes priority.

The service injects `Authorization: Bearer ...`. Agents discover with `openmotion_media_use` and generate with `openmotion_assets_use`, never with credential files or key arguments. `OPENDESIGN_MEDIA_ORIGIN` is the dashboard's HTTPS origin without `/v1` or a trailing slash.

```json
{"action":"models","provider":"opendesign","refresh":true,"modality":"image","limit":20}
```

Discovery calls the authenticated `GET /api/v1/media/models?include_audio=true` on the dashboard API origin; the API also accepts `include_all=true` and `expand=schema` for full input schemas. The response is `{models:[{model,kind,capabilities}]}`. Change/omit modality to discover video/audio. Account/workspace availability comes from this list, not the example names below. Tool entries are normalized; check the current contract/model capabilities for required options. Cached entries do not establish current entitlement. Billing and credentials belong to the Cloud workspace, not its upstream model vendor; workspace allowance is used first and additional use may consume recharge balance.

The catalogue is bound to the configured key and API origin. Use `action: "models"` with `refresh: true` or Settings → Sync models to refresh it. Explicit `capabilities.edits: false` disables image references; absent or malformed values mean unknown and remain disabled. Refreshing never submits a generation request. Model names and generic image-input metadata do not establish editing access.

The live catalogue (2026-12-18) publishes kinds `image`, `video`, `audio_speech`, `audio_music`, `audio_sound_effects`, `audio_generations`, `3d_generations` and `world_generations`; the public catalogue uses `3d` and `world` for the spatial rows and adds two public-only Lite rows (`nano-banana-3-lite`, `happywan-lite`). OpenMotion's Cloud adapter currently accepts only `image`, `video`, `audio`, `audio_speech` and `audio_music`. `audio_speech` and `audio_music` appear as `modality: "audio"`, with `mode: "text-to-speech"` and `mode: "text-to-audio"` respectively; legacy `audio` entries retain speech behavior. OpenMotion filters out `audio_sound_effects`, `audio_generations`, `3d_generations`/`3d` and `world_generations`/`world` and has no submit, poll, subtitle or content routes for them: if a request needs SFX, Seed Audio generation, 3D or world output, explain that OpenMotion does not support that kind yet and offer a supported kind or another configured provider. Use the discovered model's mode; a vendor name alone does not establish whether it generates speech or music.

## Choosing a video model

When the user has not named a video model and discovery lists both `wan-2.7` and `doubao-seedance-2-5-260628`, use `wan-2.7` for every clip whose duration, resolution and ratio it lists; in OpenMotion trials it finished short clips faster and failed less often. The 2026-12-18 catalogue lists ten entitled video models: `doubao-seedance-2-5-260628`, `doubao-seedance-2-5-flash-261115`, `doubao-seedance-2-6-261215`, `happywan`, `happywan-prime`, `kling-4.5-preview`, `magi-2`, `wan-2.7`, `wan3.0-video` and `wan3.0-video-prime` (`happywan-lite` is public-only). Use another discovered model when the clip needs options `wan-2.7` does not list, such as 4K, 480p, 21:9, longer durations or first-and-last-frame input. Read the current values from the catalogue; the entitled row of the configured key is the validation authority.

| Model | Durations | Resolutions | Image references | Notes |
| --- | --- | --- | --- | --- |
| `doubao-seedance-2-5-260628` | 4–30 s | 480p, 720p, 1080p | 1: `first_frame` or `reference` | `generate_audio`; videos/audios fields exist, limits unpublished |
| `doubao-seedance-2-5-flash-261115` | 4–30 s | 480p, 720p | 1: `first_frame` or `reference` | `generate_audio`; same video/audio fields as Seedance 2.5 |
| `doubao-seedance-2-6-261215` | 4–30 s | 720p, 1080p, 4K | up to 30: `first_frame`, `last_frame` or `reference`; up to 10 videos, up to 10 audios, up to 50 total | `generate_audio`; no `watermark` |
| `happywan` | 2–10 s | 480p, 720p, 1080p | up to 50: `first_frame`, `last_frame` or `reference`; up to 10 videos, up to 10 audios, up to 70 total | `generate_audio`, `watermark`; no standalone `last_frame` |
| `happywan-prime` | 2–45 s plus `-1` | 480p, 720p, 1080p | up to 5: `first_frame`, `last_frame` or `reference`; up to 1 video, up to 1 audio, up to 5 total | `generate_audio`, `watermark`; no standalone `last_frame` |
| `kling-4.5-preview` | 3–45 s | 480p, 1080p | up to 2: `first_frame` or `last_frame` only; role required | `watermark`; no `generate_audio`, videos or audios; standalone `last_frame` allowed |
| `magi-2` | 4–10 s | 1080p | up to 10: `first_frame`, `last_frame` or `reference` | `generate_audio` is `true` only |
| `wan-2.7` | 2–15 s | 720p, 1080p | 1: `first_frame` or `reference` | no `generate_audio` |
| `wan3.0-video` | 2–10 s | 480p, 720p, 1080p | up to 5: `first_frame`, `last_frame` or `reference`; up to 1 video, up to 1 audio, up to 5 total | `generate_audio`, `watermark`; no standalone `last_frame` |
| `wan3.0-video-prime` | 2–30 s plus `-1` | 480p, 720p, 1080p | same as `wan3.0-video` | `generate_audio`, `watermark`; no standalone `last_frame` |

All ten publish ratios `16:9`, `4:3`, `1:1`, `3:4` and `9:16`; all except `magi-2` also publish `adaptive`, and all except `wan-2.7` also publish `21:9`. Durations are the entitled rows read 2026-12-18; the public catalogue currently lists longer duration lists for `happywan` (2–45 s plus `-1`), `magi-2` (4–30 s) and `wan3.0-video` (2–30 s plus `-1`). `happywan-lite` is public-only: 480p, 5 s, one `first_frame`/`reference` image and ratios `16:9`, `9:16` and `1:1`. When a confirmed remote failure leaves a clip to regenerate within the approved retries, switch to the other model only when its current catalogue supports the clip's full duration, resolution and ratio and the user's approval covers that model; otherwise retry on the same model or report the limitation, without changing the requested clip.

## Request templates

These are `openmotion_assets_use` arguments. Select a model actually enabled for this workspace. Each new intended generation needs a unique requestId and may incur charges.

Image:

```json
{"action":"generate","requestId":"cloud-image-01","model":"opendesign:seedream-5.0-flash","modality":"image","mode":"text-to-image","prompt":"A ceramic cup on a wooden table, soft morning light","parameters":{}}
```

Video:

```json
{"action":"generate","requestId":"cloud-video-01","model":"opendesign:doubao-seedance-2-5-260628","modality":"video","mode":"text-to-video","prompt":"Steam rises from a ceramic cup as the camera slowly moves closer","parameters":{"duration":5,"resolution":"720p"}}
```

Speech:

```json
{"action":"generate","requestId":"cloud-speech-01","model":"opendesign:elevenlabs-v3","modality":"audio","mode":"text-to-speech","prompt":"Welcome to a quiet morning.","parameters":{"voice":"JBFqnCBsd6RMkjVDRZzb"}}
```

For Chinese, use model `byteplus-tts-2` with voice `zh_female_vv_uranus_bigtts`. The live schemas publish 7 voice IDs for `elevenlabs-v3` and 10 for `byteplus-tts-2`. For `elevenlabs-v3` and `byteplus-tts-2`, the `models` action lists checked voices and the default voice in `generationOptions`, and another voice ID belonging to that model is passed through unchecked; other speech models require a voice ID belonging to that model. Neither example proves workspace access.

Image edit and image-to-video take workspace library references through `openmotion_assets_use` (`references: [{assetId, versionId}]`), not provider asset IDs; OpenMotion uploads them. Check `supportsImageReference`, `maxInputImages` and `nativeOptions` from discovery first. For example, edit with two references:

```json
{"action":"generate","requestId":"cloud-edit-01","model":"opendesign:gpt-image-2.6-flare","modality":"image","prompt":"Keep the banana from the first image; light it like the second","references":[{"assetId":"A","versionId":"A1"},{"assetId":"B","versionId":"B1"}],"parameters":{"quality":"low"}}
```

Image-to-video with one first frame:

```json
{"action":"generate","requestId":"cloud-i2v-01","model":"opendesign:wan-2.7","modality":"video","prompt":"The camera slowly moves closer","references":[{"assetId":"A","versionId":"A1"}],"parameters":{"duration":5,"resolution":"720p","ratio":"adaptive"}}
```

The live schemas for `wan-2.7`, both Seedance 2.5 rows, `doubao-seedance-2-6-261215` and `kling-4.5-preview` require omitting `parameters.ratio` or setting it to `"adaptive"` when a `first_frame` (or, where allowed, `last_frame`) image is present; a fixed value such as `"16:9"` is incompatible with a frame image. `kling-4.5-preview` also rejects `"adaptive"` when no frame image is present. OpenMotion applies this check automatically only for `wan-2.7`, `doubao-seedance-2-5-260628` and `doubao-seedance-2-5-flash-261115`; for Seedance 2.6 and Kling 4.5 Preview, pass `ratio: "adaptive"` explicitly with a frame image and do not send `"adaptive"` for Kling text-only requests. The catalogue also lists text-to-video ratios, so its general default does not establish a valid image-to-video combination. If the brief requires a fixed frame, prepare and inspect a reference image at that ratio before submission, keeping the original asset. Do not silently replace an explicitly requested ratio or change the reference image to make a request pass validation.

Native speech options pass through `parameters` unchanged, such as ElevenLabs `voice_settings.speed` (Eleven v3 does not apply it) or BytePlus `audio_params.speech_rate`. Image reference counts come from the discovered model: the live catalogue publishes `capabilities.max_input_images` 10 for `seedream-5.5` (whose description still says one reference image) and up to 16 for other image models; OpenMotion's maintained caps can be lower, for example `seedream-5.5` remains capped at one reference image. The live catalogue accepts first-and-last-frame video where `images[].role` publishes `last_frame`: `doubao-seedance-2-6-261215`, `happywan`, `happywan-prime`, `kling-4.5-preview`, `magi-2`, `wan3.0-video` and `wan3.0-video-prime`; `doubao-seedance-2-5-260628`, `doubao-seedance-2-5-flash-261115` and `wan-2.7` accept one `first_frame` or `reference` image only. OpenMotion's media tools take one video reference and send it as `first_frame`; they expose no `last_frame` role, so a first-and-last-frame pair cannot be requested through them.

Music:

```json
{"action":"generate","requestId":"cloud-music-01","model":"opendesign:elevenlabs-music-v2","modality":"audio","mode":"text-to-audio","prompt":"Gentle instrumental piano, warm and calm, no vocals","parameters":{"music_length_ms":10000}}
```

`elevenlabs-music-v2` is a live `audio_music` row in the 2026-12-18 catalogue, so discovery shows it with `source: "live"` when the workspace is entitled. Like the speech examples, it does not prove workspace access. Music does not require a voice. The example requests 10 seconds using the provider-native `music_length_ms` option; the live schema publishes `music_length_ms` 10000–300000, optional `force_instrumental` and `limits.max_prompt_length` 2000. OpenMotion passes music options through without rounding the duration to a preset.

Wire mapping (all paths are relative to the dashboard API origin):

| Type | POST path | JSON body | Poll path |
| --- | --- | --- | --- |
| Image | `/api/v1/media/images/generations` (or `/api/v1/media/images/edits` with references) | `{model,prompt,...parameters}` (top-level `aspect_ratio` + `resolution` packed as `output:{aspect_ratio,resolution}`) | `/api/v1/media/images/tasks/{task_id}` |
| Video | `/api/v1/media/videos/tasks` | `{model,prompt,...parameters}` | `/api/v1/media/videos/tasks/{task_id}` |
| Speech | `/api/v1/media/audio/speech` | `{model,voice,parameters:{text,...options}}` | `/api/v1/media/audio/tasks/{task_id}` |
| Music | `/api/v1/media/audio/music` | `{model,parameters:{prompt,...options}}` | `/api/v1/media/audio/tasks/{task_id}` |

The live catalogue also publishes routes OpenMotion's Cloud adapter does not implement: `POST /api/v1/media/audio/sound-effects` (`audio_sound_effects`, `parameters.text`), `POST /api/v1/media/audio/generations` (`audio_generations`, flat body without a `parameters` wrapper), `GET /api/v1/media/audio/tasks/{taskId}/subtitles/{file}`, `GET /api/v1/media/assets/{assetId}/content`, `POST /api/v1/media/3d/tasks` (`3d_generations`) and `POST /api/v1/media/worlds/tasks` (`world_generations`). Those rows are filtered out of OpenMotion's model list; do not plan them through OpenDesign Cloud.

For Cloud image requests, `aspect_ratio` and `resolution` represent a paired output profile: when the synced catalogue publishes `capabilities.profiles` (using the `edits` envelope when input references or `parameters.images` are present, and `generations` otherwise), OpenMotion validates against the active envelope, completes a missing half using the envelope's default or first matching pair, and packs the pair into `output: { aspect_ratio, resolution }` on the wire. Unpublished ratios, resolutions, or pairs, as well as combining `size` or `output` with `aspect_ratio`/`resolution`, are rejected before submission. An explicit `parameters.output` object passes through unchanged. When a model publishes no `capabilities.profiles`, passing only one of `aspect_ratio` or `resolution` is rejected before submission; supply both together or pass an explicit `output` object.

The speech adapter extracts `parameters.voice` and nests the remaining options, using the tool's prompt as `parameters.text`. Do not send fal-style flat speech fields.

Every provider submission includes `Idempotency-Key`. The service maps a stable tool requestId to its persisted local job and uses that job's UUID as the provider header; the strings need not match. Repeating an identical tool requestId/body returns the original local job and does not restart it. An exact provider-level submission retry must retain its original idempotency header/body. Changed inputs require a new intended task, not reuse of an old token.

## Polling and output retrieval

Submission returns HTTP 202 and `task_id`; this is acceptance, not an output file. The adapter polls the matching path in the wire mapping above. Wait through `queued`, `pending`, `running`, `processing` or `submitted`. `succeeded` retrieves output; `failed` / `cancelled` ends local work. In the Agent workflow, poll the local ID:

```json
{"action":"status","jobId":"LOCAL_JOB_ID_FROM_GENERATE"}
```

- Image/audio: download `assets[].url` without Cloud Authorization. If a signed URL expires, query the same task for renewed links rather than generating again.
- Video: after success, authenticated GET `/api/v1/media/videos/tasks/{task_id}/content`. The adapter handles direct bytes or a redirect, downloading the redirected media without forwarding Cloud credentials.
- Only local `completed` with imported assets establishes project media availability. Generation alone does not insert timeline clips.

## Error interpretation

The supplied contract does **not** define a complete authoritative Cloud HTTP error-code table. The HTTP rows below are diagnostic hypotheses to confirm using an actual response/current Cloud documentation, not an invented guarantee of Cloud-specific meanings.

| Signal | Interpretation / next action |
| --- | --- |
| HTTP 401 | Authentication was not accepted. Check dashboard API origin/path, Bearer header, selected workspace key and saved-vs-environment source. Do not assert expired key, wrong key or insufficient balance without provider evidence. |
| HTTP 403 / 404 | Check workspace/model/task ownership, endpoint path and access. Confirm the actual Cloud code/message; HTTP status alone does not identify the exact permission/resource issue. |
| HTTP 400 / 422 | Check current contract fields: paired image `aspect_ratio`/`resolution` are sent inside `output`, other image/video fields are flat, speech text is nested and voice must match the model. Inspect actual validation detail if available. |
| Quota/balance rejection | Check workspace model allowance and recharge balance. The contract does not assign one guaranteed HTTP status to this case. |
| HTTP 429 / 5xx / network timeout | Possible limits/transient failure or uncertain outcome. Check the original task/history before another paid submit; do not assume a timeout means no task was created. |
| `audio_outcome_unknown` | Explicit unknown audio outcome. The Cloud task has settled: querying it again returns the same result, so it cannot resume. Check workspace usage before considering another generation. Do not treat it as a definite failure or a refund. |
| `status: failed` / `cancelled` | Terminal task state. Preserve task ID and available detail; transport success is not media success. Local cancellation alone does not prove the provider stopped. |
| Asset download failure after success | Check the original task/output link and expiry first. Regeneration can double-charge and does not fix a stale link. |

Current OpenMotion non-2xx handling does not expose raw Cloud error bodies/headers, and generic failed-task text may omit application codes such as `audio_outcome_unknown`. The suffix `credentials or permissions rejected` is synthesized locally. Report only observed status/detail; when absent, state that the exact cause is unknown and consult the workspace's task/usage view. Never expose keys or authenticated headers.

## Integration boundaries

The contract supplied for this integration and the live media catalogue are the sources for the paths and examples above; the public catalogue at `https://amr-api.open-design.ai/api/v1/public/media/catalog` (no credentials) links its OpenAPI schema, but OpenMotion implements only the subset documented here. Use the [Cloud dashboard](https://open-design.ai/cloud/dashboard) for current API origin, workspace models and access instructions. Verify changed test-stage behavior against the current contract before adapting requests.

Cloud speech and music use distinct submit endpoints and share audio task polling and asset retrieval; the live catalogue's `audio_sound_effects` and `audio_generations` endpoints are not implemented by OpenMotion. Reference images are snapshotted when queued, then uploaded with the three-step upload (create, credential-free PUT, commit). Image models whose catalogue publishes `capabilities.edits: true` submit the returned asset IDs as `images` to `/api/v1/media/images/edits`, up to OpenMotion's effective reference limit (the lower of the discovered `max_input_images` and any maintained per-model cap); video models that publish `max_input_images` receive one as `images:[{asset_id, role:"first_frame"}]` on `/api/v1/media/videos/tasks`. Speech result metadata (ElevenLabs character `alignment`, BytePlus `sentences` with word timings) is kept as `job.result` and returned by `status`. Cancellation stops local work without promising a remote cancellation or refund; polling errors/timeouts never trigger automatic paid resubmission.

## Original Cloud task recovery

`resume`, `retry_save` and regeneration follow the [job procedure](../jobs.md). Cloud tasks keep bounded read retries (five attempts) and local timeouts (30 minutes for video, 15 for other media). Interrupted tasks remain failed until explicitly resumed; reconnection never retries upload or generation POSTs. Status and generated asset versions preserve bounded, redacted structured result metadata. Confirmed remote failures retain short error codes and retryable flags and cannot resume, even if the provider labels them retryable. Every returned output is saved with existing media validation. Non-empty parameters.images selects image edits; combining it with pinned local references is rejected before submission.
