import { readFileSync } from "node:fs";
import { findGlobalSelectors } from "@opendesignai/contracts/testing";
import postcss from "postcss";
import { describe, expect, test } from "vitest";
import { motionCssNamespace } from "../../motion-css-namespace.mjs";
import { scopeMotionCss } from "../../motion-css-scope.mjs";

const process = (namespace: ReturnType<typeof motionCssNamespace>, css: string) =>
  postcss([namespace.postcss]).process(css, { from: undefined }).css;

function bundle(namespace: ReturnType<typeof motionCssNamespace>, sheets: Record<string, string>) {
  const output = Object.fromEntries(
    Object.entries(sheets).map(([fileName, css]) => [
      fileName,
      { type: "asset", fileName, source: process(namespace, css) },
    ]),
  );
  const build = namespace.vite as unknown as {
    buildStart(): void;
    generateBundle(options: unknown, bundle: Record<string, unknown>): void;
  };
  return { output, validate: () => build.generateBundle({}, output) };
}

describe("motion CSS scope", () => {
  test("scopes selectors to the product root without changing specificity", async () => {
    const input = `
      @layer properties;
      @layer properties { * { --tw-line: 0 } }
      :root, :host { --utility: 1px }
      :is(:root, .om-root)[data-theme="dark"] .panel { color: red }
      button, .menu > :is(a, [role="menuitem"])::before { padding: 0 }
      .scroller::-webkit-scrollbar-thumb:hover { opacity: 1 }
      @media (width < 800px) { dialog::backdrop { opacity: 0.5 } }
      @keyframes motion-spin { to { rotate: 1turn } }
    `;
    const { css } = await postcss([scopeMotionCss]).process(input, { from: undefined });
    expect(
      findGlobalSelectors(css.replace("@keyframes motion-spin { to { rotate: 1turn } }", "")),
    ).toEqual([]);
    expect(css).toContain(
      ':is([data-od-product="motion"], .om-root)[data-theme="dark"] .panel:where([data-od-product="motion"],[data-od-product="motion"] *)',
    );
    expect(css).toContain('button:where([data-od-product="motion"],[data-od-product="motion"] *)');
    expect(css).toContain('[data-od-product="motion"] *)::before');
    expect(css).toContain(
      '.scroller:where([data-od-product="motion"],[data-od-product="motion"] *)::-webkit-scrollbar-thumb:hover',
    );
    expect(css).toContain("@keyframes motion-spin { to { rotate: 1turn } }");
    expect(css).not.toContain("@layer properties");
    expect(css).not.toContain(":root");
  });

  test("preserves selector-list whitespace around scoped subjects and pseudo-elements", () => {
    const anchor = ':where([data-od-product="motion"],[data-od-product="motion"] *)';
    const input = '.a , .b { color: red } *, ::before, ::after { content: "" }';
    const { css } = postcss([scopeMotionCss]).process(input, { from: undefined });

    expect(css).toBe(
      `.a${anchor} , .b${anchor} { color: red } *${anchor}, ${anchor}::before, ${anchor}::after { content: "" }`,
    );
  });

  test("lets typography utilities override the product root child defaults", () => {
    const source = readFileSync(new URL("../motion/styles/theme.css", import.meta.url), "utf8");
    const theme = postcss.parse(source);
    const defaults = theme.nodes.find(
      (node) => node.type === "atrule" && node.name === "layer" && node.params === "base",
    );

    expect(defaults).toMatchObject({
      nodes: expect.arrayContaining([
        expect.objectContaining({ selector: ':where([data-od-product="motion"]) > *' }),
      ]),
    });
  });
});

describe("motion CSS namespace", () => {
  test("prefixes registrations, keyframes and the values that refer to them", () => {
    const namespace = motionCssNamespace();
    const css = process(
      namespace,
      `
        @property --tw-edge { syntax: "<percentage>"; inherits: false; initial-value: 0% }
        @property --om-edge { syntax: "<percentage>"; inherits: false; initial-value: 0% }
        @keyframes spin { to { --tw-edge: 100% } }
        @-webkit-keyframes "fade-in" { to { opacity: 1 } }
        @supports (--tw-edge: 0%) { .x { transition-property: --tw-edge, --om-edge } }
        .loader {
          --spinner: var(--animate-spin, spin 1s steps(4, end) infinite);
          --spinner-name: "fade-in";
          animation: var(--spinner), motion-pulse 2s;
          animation-name: var(--spinner-name), spin;
          clip-path: inset(0 calc(100% - var(--om-edge)) 0 0);
          content: "spin";
        }
      `,
    );
    expect(css).toContain("@property --motion-tw-edge");
    expect(css).toContain("@property --motion-om-edge");
    expect(css).toContain("@keyframes motion-spin { to { --motion-tw-edge: 100% } }");
    expect(css).toContain('@-webkit-keyframes "motion-fade-in"');
    expect(css).toContain("@supports (--motion-tw-edge: 0%)");
    expect(css).toContain("transition-property: --motion-tw-edge, --motion-om-edge");
    expect(css).toContain("--spinner: var(--animate-spin, motion-spin 1s steps(4, end) infinite)");
    expect(css).toContain('--spinner-name: "motion-fade-in"');
    expect(css).toContain("animation: var(--spinner), motion-pulse 2s");
    expect(css).toContain("animation-name: var(--spinner-name), motion-spin");
    expect(css).toContain("var(--motion-om-edge)");
    expect(css).toContain('content: "spin"');
  });

  test("checks the namespaced bundle", () => {
    const valid = bundle(motionCssNamespace(), {
      "entry.css": "@keyframes pulse { to { opacity: 0 } }",
      "lazy.css": ".dot { animation: pulse 1s infinite }",
    });
    expect(() => valid.validate()).not.toThrow();
    expect(valid.output["lazy.css"].source).toContain("animation: motion-pulse 1s infinite");

    expect(() =>
      bundle(motionCssNamespace(), { "lazy.css": ".dot { animation: injected 1s }" }).validate(),
    ).toThrow("refers to undefined keyframes motion-injected");
    expect(() =>
      bundle(motionCssNamespace(), {
        "entry.css": '@property --edge { syntax: "*"; inherits: false } .a { --edge: 1 }',
        "lazy.css": ".b { width: var(--edge) }",
      }).validate(),
    ).toThrow("lazy.css: unprefixed registered property");
    expect(() =>
      bundle(motionCssNamespace(), {
        "entry.css": '@property --tw-edge { syntax: "*"; inherits: true }',
      }).validate(),
    ).toThrow("@property --motion-tw-edge needs the --motion- prefix and inherits: false");
    expect(() =>
      bundle(motionCssNamespace(), {
        "a.css": "@keyframes slide { to { opacity: 0 } }",
        "b.css": "@keyframes motion-slide { to { opacity: 1 } }",
      }).validate(),
    ).toThrow("CSS namespace collision: motion-slide");
  });

  test("checks animation variables through chains of declarations in other stylesheets", () => {
    const sheets = {
      "entry.css": "@keyframes spin {} :root { --my-anim: motion-spin 1s linear infinite }",
      "theme.css": ":root { --spinner: var(--my-anim) }",
      "lazy.css": ".spinner { animation: var(--spinner) }",
    };
    expect(() => bundle(motionCssNamespace(), sheets).validate()).not.toThrow();
    expect(() =>
      bundle(motionCssNamespace(), {
        ...sheets,
        "override.css": ".fast { --my-anim: spin 200ms linear infinite }",
      }).validate(),
    ).toThrow("lazy.css: animation refers to undefined keyframes spin");
  });

  test.each([
    ["@keyframes slide {} @keyframes motion-slide {}", "slide → motion-slide"],
    [".a { --tw-edge: 1; --motion-tw-edge: 2 }", "--tw-edge → --motion-tw-edge"],
    ["@keyframes none {}", "Ambiguous animation name: none"],
  ])("rejects %s", (css, message) => {
    expect(() => process(motionCssNamespace(), css)).toThrow(message);
  });
});
