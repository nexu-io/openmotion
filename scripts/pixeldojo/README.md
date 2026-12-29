# Generate media with PixelDojo for OpenMotion

Use this optional source-checkout helper to prepare a still or short video
for an existing OpenMotion Cloud project. It generates one asset and
prints a JSON tool call for a connected OpenMotion agent. The helper
does not sign in to OpenMotion, place assets on the timeline or change
the workspace's default models.

## Generate

Use Node 24.2+ or the Node version from CI. Get a [PixelDojo key](https://pixeldojo.ai/api-platform)
and set `PIXELDOJO_API_KEY` in the local process environment. Keep the
key out of the project, prompts and tool arguments. Confirm the target
project UUID and credit budget before running. Each generation costs
credits. A reference file is uploaded to PixelDojo.

From the repository root, choose one command. Replace `$PROJECT_ID` with
the existing project's UUID or export it first.

```sh
node scripts/pixeldojo/import.ts "$PROJECT_ID" image "Blue teapot by a sunny window" --name "Kitchen still"
node scripts/pixeldojo/import.ts "$PROJECT_ID" image "Turn the teapot orange" ./teapot.jpg
node scripts/pixeldojo/import.ts "$PROJECT_ID" video "Steam rises from a green teapot"
node scripts/pixeldojo/import.ts "$PROJECT_ID" video "Slow camera push in" ./teapot.jpg
```

Images use P-Image or P-Image Edit. Video uses P-Video for five seconds
at 720p. Both request 16:9 and accept one optional local JPEG, PNG or WebP
reference up to 50 MB. For video the image supplies the starting frame.

Append `--name "Kitchen still"` after any reference file to set the asset
title. Use up to 196 characters without a path or file extension. The helper
adds the extension and defaults to `PixelDojo image` or `PixelDojo video`
when no title is provided.

## Import and recover

1. Use the returned `name` and `arguments` with the connected
   `openmotion_import_assets` tool. The JSON on stdout contains a temporary
   media URL. Keep it private and import promptly.
2. Wait for the ingest job to finish and check the imported path in the
   project before using the asset. Retry the identical payload after an
   interrupted import to reuse its request and item IDs.
3. The helper writes the accepted PixelDojo job ID to stderr. Recover
   the payload without generating again while the job remains available.

```sh
node scripts/pixeldojo/import.ts "$PROJECT_ID" --resume "$JOB_ID" --name "Kitchen still"
```

Repeat the original `--name` value on resume, or omit it if you used the
default. Changing the name on a retry changes the import payload. You can
resume the same job into another project by changing the project UUID.
Each project and job pair has its own stable request ID.

For imports started with the earlier job-only request ID, replay the original
JSON to avoid importing a duplicate. Errors go to stderr. If the connection
dropped before an ID appeared, check PixelDojo activity
before submitting another paid job.
