# Product Launch Video — offline proof-to-MP4

**Kind / status:** standalone Agent Skill; executable example, review-ready draft Library contribution. Start from a brief or approved screenshots/footage and use the included standalone Python/FFmpeg renderer. The example requires no video API key after local setup.

**Purpose:** produce an editable brief, storyboard, beat sheet, timing cues and local MP4 for one clearly communicated product change. The output is a rendered video and its source planning files, not a native OpenMotion HTML composition.

**Entry and inputs:** [SKILL.md](SKILL.md). Supply a product, a supported brief, approved claims and optionally licensed screenshots/footage/music. Choose aspect ratio, shot order, palette, timings and approved claims; label simulated UI. [Setup](references/setup.md) includes a one-time, explicit, hash-checked download of a large separately licensed font. A matching offline machine can supply the exact file instead. The original renderer does not require network access after setup.

## Reproduce the fictional Quietdesk example

The fixture is [examples/assistant.json](examples/assistant.json), a fictional calendar/tool interface with no external media references. It shows one simulated action: find and hold 14:00–15:00. It does not claim a real integration, API request or booking. With the locked Python 3.12 dependencies, FFmpeg and fonts installed, run from this folder:

```sh
python3 -B checks/test_offline.py -v
OUT_PARENT="$(mktemp -d)"
python3 -B scripts/launch.py --brief examples/assistant.json --out "$OUT_PARENT/proof" --proof --width 960
python3 -B scripts/launch.py --brief examples/assistant.json --out "$OUT_PARENT/edit" --width 1920
```

The `edit/` directory contains `final.mp4`, `storyboard.png`, `beats.csv`, `cues.csv`, the master mix and `qa/report.json`. The default demo includes original procedural interface effects, not a bundled song. The proof command is the review gate. Keep human creative review separate from technical QA. No compiled native glass effect is used for this fixture.

## License and distribution boundaries

The original source software and docs retain the [MIT License](LICENSE). The included typefaces and separately downloaded Noto Sans SC font retain their own [Manrope](assets/Manrope-LICENSE.txt), [IBM Plex Mono](assets/IBMPlexMono-LICENSE.txt), and [Noto Sans SC](assets/NotoSansSC-LICENSE.txt) SIL OFL 1.1 terms. See [upstream NOTICE](https://github.com/BNB-LG/product-launch-video/blob/v1.0.2/NOTICE.md) for exclusions and credits. No upstream demonstration films, promotional frames, third-party music, brand artworks or tracks are copied. The sample render is created locally; generated output files are not checked in.

An optional read-only LeapLark price estimate is documented by the original Skill. New paid submissions are disabled in this release; no native provider adapter, Studio registration, MCP tool, installer integration or default distribution change is proposed. This is a Library contribution only.

## Verification

The relocated Library candidate was tested on Linux x86-64, CPython 3.12, with the hash-pinned wheels. Four installed-skill tests passed, including fail-closed new paid job checks. The fictional example produced 20.000 seconds at 1920×1080, 30 fps, 600 decoded frames, H.264/AAC; the renderer reported technical pass. Sampled frames were inspected. The QA report flags the intended end-card hold and gaps between effects: creative/audio listening review remains required. No video API calls or charges were made. macOS has not been verified here.

## Acknowledgements

Original author: **BNB-LG (AI Neet)**. Source: [Product Launch Video v1.0.2](https://github.com/BNB-LG/product-launch-video/tree/v1.0.2), pinned commit `cbd261dc7355ed3a49a2aabb0afc0a11b0cbcd80`. This is a standalone brief-to-MP4 workflow rather than the native composition recipe documented by [Website Launch Film](../openmotion-website-launch/SKILL.md).
