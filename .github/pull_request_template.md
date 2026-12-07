## Why

Describe the use case and problem this PR addresses.

## What changed

Describe the behavior or contribution reviewers should inspect.

## Change scope

Check every scope this PR touches and add its evidence under Validation. Approvals follow [`.github/CODEOWNERS`](https://github.com/nexu-io/openmotion/blob/main/.github/CODEOWNERS): any path listed there needs its code owner.

- [ ] Frontend or product UI (`studio/`, `web/`, `packages/motion/`, `packages/design-system/`, `packages/edit-core/`, `mcp-ui/`, `desktop/`).
  Describe the local Studio steps you followed and attach screenshots or a recording for visible changes.
- [ ] Backend or shared code (`src/`, `gateway/`, `shared/`, `tracking/`, `server.ts`).
  Name the tests you added or ran. The required `standalone` check must pass.
- [ ] Database schema or migrations (`src/db/`, `drizzle.config.ts`).
  Describe the migration and how to roll it back. The required `standalone` check must pass.
- [ ] Content (templates in `templates/`, `template-library/` or `library/templates/`, `skills/`, translation JSON, or `docs/`).
  Report the results of `npm run templates:check` and `npm run storage:check`.

## Validation

List checks actually run and their results. Mark unrun checks explicitly; include relevant preview or reproduction evidence.

## Install package impact

For distribution changes, report the compressed npm package size before and after, the largest new assets or dependencies, and why users need them bundled. Review generated Studio assets as well as source. Use "None" for changes that do not affect the install package.

## Review follow-up

The author owns follow-up after opening this PR. Follow the [review checklist](https://github.com/nexu-io/openmotion/blob/main/CONTRIBUTING.md#follow-through-on-review): verify feedback, push validated fixes, reply with evidence, resolve addressed threads and re-request prior reviewers after changes. If blocked or waiting, report what remains. Complete these as review progresses:

Using an Agent? Ask it to [keep following CI and review changes](https://github.com/nexu-io/openmotion/blob/main/CONTRIBUTING.md#automatic-follow-up-with-an-agent) and report which monitor/wait mechanism is active.

- [ ] Every review thread has an addressed outcome or a clearly reported blocker.
- [ ] Required checks and merge conflicts have been checked on the latest commit; pending items are reported.

Merge and publication follow the repository's existing authorization rules.
