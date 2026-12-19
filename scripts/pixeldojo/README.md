# PixelDojo import bridge

Set PIXELDOJO_API_KEY in the local environment. With Node 24 run
`node scripts/pixeldojo/import.ts PROJECT_UUID image "Sunrise over a lake"`.
Use `video` for a five-second 720p clip. An optional fourth argument uploads
a local reference for editing or the first frame. Each invocation spends
PixelDojo credits. Treat the result as private because it contains a media URL.

Send the returned tool name and arguments to the connected OpenMotion MCP
server. Reuse the same payload to retry an import. Wait for the import to
finish before placing the asset on the timeline. This bridge does not
change the cloud gateway, account billing, or Studio defaults.
