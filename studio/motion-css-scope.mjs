import selectors from "postcss-selector-parser";

const productRoot = '[data-od-product="motion"]';
const parse = (selector) => selectors().astSync(selector).first.first;
const rootAttribute = parse(productRoot);
const subject = parse(`:where(${productRoot},${productRoot} *)`);
const legacyPseudoElements = new Set([":before", ":after", ":first-line", ":first-letter"]);
const keyframes = /^(?:-webkit-)?keyframes$/i;

const scopeSelector = selectors((list) => {
  list.walkPseudos((pseudo) => {
    if (pseudo.value === ":root" || pseudo.value === ":host") {
      pseudo.replaceWith(rootAttribute.clone());
    }
  });
  list.each((selector) => {
    const lastCombinator = selector.nodes.findLastIndex((node) => node.type === "combinator");
    const pseudoElement = selector.nodes
      .slice(lastCombinator + 1)
      .find(
        (node) =>
          node.type === "pseudo" &&
          (node.value.startsWith("::") || legacyPseudoElements.has(node.value)),
      );
    const anchor = subject.clone();
    if (pseudoElement) {
      anchor.spaces.before = pseudoElement.spaces.before;
      pseudoElement.spaces.before = "";
      selector.insertBefore(pseudoElement, anchor);
    } else {
      const last = selector.last;
      if (last) {
        anchor.spaces.after = last.spaces.after;
        last.spaces.after = "";
      }
      selector.append(anchor);
    }
  });
});

export const scopeMotionCss = {
  postcssPlugin: "motion-css-scope",
  OnceExit(sheet) {
    sheet.walkAtRules("layer", (rule) => {
      if (rule.params === "properties") rule.remove();
    });
    sheet.walkRules((rule) => {
      for (let parent = rule.parent; parent; parent = parent.parent) {
        if (parent.type === "atrule" && keyframes.test(parent.name)) return;
      }
      rule.selector = scopeSelector.processSync(rule.selector, { lossless: true });
    });
  },
};
