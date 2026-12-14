# OpenMotion for DeepSeek Harness

OpenMotion adds a local video workspace to DSH: browse projects, templates, Brand Kits and assets, and edit in Studio beside the agent conversation.

## What it adds

- A workspace panel with your OpenMotion projects, templates and assets.
- **Manage projects** to search, multi-select, move to Trash, restore, permanently delete, rename and duplicate local projects.
- Studio in the right pane, with the agent conversation kept beside it.
- OpenMotion's tools, exposed to the agent as `mcp__openmotion__*`.
- Template recommendation cards when the host provides action cards.

## Setup

1. Use a built OpenMotion checkout: run `npm ci`, `npm ci --prefix integrations/dsh` and `npm run build:studio` at its root.
2. From that checkout, install this bundle into the profile:

   ```sh
   node integrations/dsh/install.ts --profile <profile> --data-dir /absolute/workspace/data
   ```

   The installer installs this package as the profile's `openmotion-dsh` bundle, selects it, and writes the checkout and workspace as an id-targeted override of the `openmotion-workspace` row.
3. Reload DSH once if the browser does not pick up the new plugin.

## Where settings live

`root`, `dataDirectory` and the optional `node` and `templateSource` values live on the `openmotion-workspace` override in the profile's `cordis.patch.yml`. The checkout and workspace are machine-specific and are not shipped with the package.

## Troubleshooting

- `GET /openmotion-dsh/status` reports the workspace origin, checkout, data directory and registered tools.
- If activation fails, check the DSH log for the checkout path and the Node executable, and run `npm ci --prefix integrations/dsh` when the host adapter cannot be found.
