import { bodyLimit } from 'hono/body-limit';

/**
 * Request limit for the semantic edit routers (`file-mutations/*` and `gsap-*`).
 *
 * These bodies carry DOM patch operations, source-mutation targets and GSAP AST mutations, not
 * document text. The text payload travels through the sibling `text-edits` routes, which already
 * cap their body at the same 32 MiB. The semantic routers had no cap at all, so an authenticated
 * editor could make the shared api process buffer an arbitrarily large body before any field was
 * validated. Using the same number as the text-edit routes keeps one client budget for the editor.
 */
export const SEMANTIC_EDIT_BODY_LIMIT = 32 * 1024 * 1024;

/**
 * Hono's default body-limit error is mapped to a 500 by the Studio error handler, so answer with
 * an explicit 413 the Studio client can recognise.
 */
export const semanticEditBodyLimit = bodyLimit({
  maxSize: SEMANTIC_EDIT_BODY_LIMIT,
  onError: (c) =>
    c.json(
      {
        error: `Semantic edit exceeds ${SEMANTIC_EDIT_BODY_LIMIT} bytes`,
        maxBytes: SEMANTIC_EDIT_BODY_LIMIT,
      },
      413,
    ),
});