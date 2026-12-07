import assert from "node:assert/strict";
import { assertContract, checkProduct } from "@opendesignai/contracts/testing";
import { Window } from "happy-dom";
import manifest from "@opendesignai/motion/open-design.json" with { type: "json" };

export async function assertBuiltCssScope(cssFiles, readOutput) {
  assert.ok(cssFiles.length > 0, "no built styles to check");
  const window = new Window({ url: "http://localhost/motion" });
  try {
    const styles = cssFiles.map((file) => {
      const css = readOutput(file);
      assert.doesNotMatch(css, /--lightningcss-(?:light|dark)\b/, file);
      const style = window.document.createElement("style");
      style.textContent = css;
      // Scan the emitted text without a round trip through the DOM emulator's CSS serializer.
      Object.defineProperty(style, "sheet", { value: null });
      return style;
    });
    const report = await checkProduct({
      manifest,
      document: window.document,
      mount(element) {
        window.document.head.append(...styles);
        const content = element.appendChild(window.document.createElement("div"));
        return {
          unmount() {
            for (const style of styles) style.remove();
            content.remove();
          },
        };
      },
    });
    assertContract(report);
    const cssChecks = report.checks.filter(({ id }) => id === "globals.styles");
    assert.ok(cssChecks.length > 0, "the contract did not check the built styles");
    for (const check of cssChecks) assert.equal(check.status, "pass", check.details.join("\n"));
  } finally {
    await window.close();
  }
}
