import assert from "node:assert/strict";

export function assertNoBundledReact(file, code) {
  assert.doesNotMatch(
    code,
    /react\.transitional\.element|Minified React error #/,
    `${file}: bundled React`,
  );
  assert.doesNotMatch(
    code,
    /useNavigate\(\) may be used only in the context of a <Router>/,
    `${file}: bundled React Router`,
  );
}
