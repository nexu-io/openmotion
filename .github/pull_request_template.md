## Why

Describe the use case and problem this PR addresses.

## What changed

Describe the behavior or contribution reviewers should inspect.

## Change scope

Check all applicable scopes and add the requested evidence under Validation.

- [ ] Product frontend (`studio/`, `packages/motion/`, `web/`).
  Link the preview environment and obtain one approval from any reviewer.
- [ ] Product backend (`src/`, `gateway/`, and service entry points in `src/entrypoints/` and `server.ts`).
  Include a passing lane validation record and obtain approval from a backend code owner.
- [ ] Database schema or migrations (`src/db/`, `drizzle.config.ts`).
  Include a passing lane validation record and obtain approval from the designated backend reviewer.
- [ ] Content (templates in `templates/`, `template-library/`, or `library/templates/`,
  skills in `skills/`, translation JSON in `studio/src/i18n/`, or documentation including `docs/`).
  Record the passing content checks and obtain one approval from any reviewer.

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
