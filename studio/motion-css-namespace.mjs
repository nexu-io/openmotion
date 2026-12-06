import { ident, string, tokenize, tokenTypes } from "css-tree";
import postcss from "postcss";

const animation = /^(?:-webkit-)?animation(?:-name)?$/i;
const keyframes = /^(?:-webkit-)?keyframes$/i;
const keyword =
  /^(?:none|initial|inherit|unset|revert(?:-layer)?|auto|normal|reverse|alternate(?:-reverse)?|forwards|backwards|both|running|paused|infinite|linear|ease(?:-in|-out|-in-out)?|step-start|step-end|start|end|jump-(?:start|end|none|both))$/i;
const literalParams = /^(?:import|layer|charset|namespace|font-face|font-feature-values)$/i;

function rewrite(value, visit) {
  let output = "";
  let offset = 0;
  tokenize(value, (type, start, end) => {
    if (type !== tokenTypes.Ident && type !== tokenTypes.String) return;
    const syntax = type === tokenTypes.String ? string : ident;
    const name = syntax.decode(value.slice(start, end));
    const next = visit(name, syntax === string);
    if (next === undefined || next === name) return;
    output += value.slice(offset, start) + syntax.encode(next);
    offset = end;
  });
  return output + value.slice(offset);
}

function names(value, quoted = false) {
  const found = [];
  rewrite(value, (name, isString) => {
    if (isString === quoted) found.push(name);
  });
  return found;
}

const frameName = (name) =>
  keyword.test(name) || name.startsWith("motion-") ? name : `motion-${name}`;
const inheritsFalse = (rule) =>
  rule.nodes?.some(
    (node) => node.type === "decl" && node.prop === "inherits" && node.value === "false",
  );

export function motionCssNamespace() {
  const created = { properties: new Map(), keyframes: new Set() };
  const existing = { properties: new Set(), keyframes: new Set() };

  function namespace(sheet) {
    const registered = new Set();
    const used = new Set();
    sheet.walkAtRules((rule) => {
      if (rule.name === "property") registered.add(ident.decode(rule.params.trim()));
    });
    sheet.walk((node) => {
      const text = node.type === "decl" ? `${node.prop} ${node.value}` : node.params;
      if (text) for (const name of names(text)) if (name.startsWith("--")) used.add(name);
    });
    const properties = new Map();
    for (const name of used) {
      if (name.startsWith("--motion-")) {
        if (registered.has(name)) existing.properties.add(name);
        continue;
      }
      if (!name.startsWith("--tw-") && !registered.has(name)) continue;
      const target = `--motion-${name.slice(2)}`;
      if (used.has(target)) throw new Error(`CSS namespace collision: ${name} → ${target}`);
      properties.set(name, target);
      created.properties.set(target, name);
    }
    const property = (name, quoted) => (quoted ? undefined : properties.get(name));

    const animationVariables = new Set();
    const declarations = new Map();
    sheet.walkDecls((declaration) => {
      if (declaration.prop.startsWith("--")) {
        declarations.set(declaration.prop, [
          ...(declarations.get(declaration.prop) ?? []),
          declaration,
        ]);
      }
    });
    const pending = [];
    sheet.walkDecls(animation, (declaration) => pending.push(declaration.value));
    while (pending.length) {
      for (const name of names(pending.pop())) {
        if (!name.startsWith("--") || animationVariables.has(name)) continue;
        animationVariables.add(name);
        for (const { value } of declarations.get(name) ?? []) pending.push(value);
      }
    }

    const frames = new Set();
    sheet.walkAtRules(keyframes, (rule) => {
      for (const name of [...names(rule.params), ...names(rule.params, true)]) {
        if (keyword.test(name)) throw rule.error(`Ambiguous animation name: ${name}`);
        frames.add(name);
      }
    });
    for (const name of frames) {
      const target = frameName(name);
      if (target === name) existing.keyframes.add(name);
      else if (frames.has(target)) throw new Error(`CSS namespace collision: ${name} → ${target}`);
      else created.keyframes.add(target);
    }
    sheet.walkAtRules(keyframes, (rule) => {
      rule.params = rewrite(rule.params, frameName);
    });

    sheet.walkAtRules((rule) => {
      if (keyframes.test(rule.name) || literalParams.test(rule.name)) return;
      rule.params = rewrite(rule.params, property);
    });
    sheet.walkDecls((declaration) => {
      const carriesAnimation =
        animation.test(declaration.prop) || animationVariables.has(declaration.prop);
      declaration.prop = properties.get(declaration.prop) ?? declaration.prop;
      declaration.value = rewrite(declaration.value, (name, quoted) => {
        if (!quoted && name.startsWith("--")) return properties.get(name);
        return carriesAnimation ? frameName(name) : undefined;
      });
    });
  }

  function validate(sheets) {
    const defined = new Set();
    const variables = new Map();
    const problems = [];
    const renamed = new Set(created.properties.values());
    for (const name of created.properties.keys()) {
      if (existing.properties.has(name)) problems.push(`CSS namespace collision: ${name}`);
    }
    for (const name of created.keyframes) {
      if (existing.keyframes.has(name)) problems.push(`CSS namespace collision: ${name}`);
    }
    const roots = sheets.map(({ file, css }) => [file, postcss.parse(css, { from: file })]);
    for (const [, root] of roots) {
      root.walkAtRules(keyframes, (rule) => {
        for (const name of [...names(rule.params), ...names(rule.params, true)]) defined.add(name);
      });
      root.walkDecls(/^--/, ({ prop, value }) => {
        const values = variables.get(prop);
        if (values) values.push(value);
        else variables.set(prop, [value]);
      });
    }
    for (const [file, root] of roots) {
      root.walk((node) => {
        if (node.type === "atrule" && node.name === "property") {
          const name = ident.decode(node.params.trim());
          if (!name.startsWith("--motion-") || !inheritsFalse(node)) {
            problems.push(
              `${file}: @property ${name} needs the --motion- prefix and inherits: false`,
            );
          }
        }
        if (node.type === "atrule" && keyframes.test(node.name)) {
          for (const name of [...names(node.params), ...names(node.params, true)]) {
            if (!name.startsWith("motion-")) problems.push(`${file}: @keyframes ${name}`);
          }
        }
        const text = node.type === "decl" ? `${node.prop} ${node.value}` : node.params;
        if (text && names(text).some((name) => name.startsWith("--tw-") || renamed.has(name))) {
          problems.push(`${file}: unprefixed registered property in ${text.slice(0, 80)}`);
        }
        if (node.type === "decl" && animation.test(node.prop)) {
          const expanded = new Set();
          const pending = [node.value];
          while (pending.length) {
            const value = pending.pop();
            const identifiers = names(value);
            for (const name of identifiers) {
              if (!name.startsWith("--") || expanded.has(name)) continue;
              expanded.add(name);
              for (const variable of variables.get(name) ?? []) pending.push(variable);
            }
            for (const name of [...identifiers, ...names(value, true)]) {
              if (!name.startsWith("--") && !keyword.test(name) && !defined.has(name)) {
                problems.push(`${file}: ${node.prop} refers to undefined keyframes ${name}`);
              }
            }
          }
        }
      });
    }
    if (problems.length) throw new Error([...new Set(problems)].join("\n"));
  }

  return {
    postcss: { postcssPlugin: "motion-css-namespace", OnceExit: namespace },
    vite: {
      name: "motion-css-namespace",
      apply: "build",
      buildStart() {
        for (const set of [...Object.values(created), ...Object.values(existing)]) set.clear();
      },
      generateBundle(_, bundle) {
        validate(
          Object.values(bundle)
            .filter((asset) => asset.type === "asset" && asset.fileName.endsWith(".css"))
            .map((asset) => ({ file: asset.fileName, css: Buffer.from(asset.source).toString() })),
        );
      },
    },
  };
}
