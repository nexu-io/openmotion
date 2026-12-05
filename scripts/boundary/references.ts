import { globSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";
import ts, { type Node as SyntaxNode } from "typescript-5";
import { BuildEnvironment, createIdResolver, type ResolvedConfig } from "vite";
import { publicI18nId } from "../../studio/vite-i18n-plugin.ts";
function parseSource(sourceText: string, fileName: string): ts.SourceFile {
  const scriptKind =
    fileName.endsWith(".tsx") || fileName.endsWith(".jsx") ? ts.ScriptKind.TSX : undefined;
  return ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, false, scriptKind);
}

function staticModuleSpecifier(node: SyntaxNode): ts.Expression | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
}

function isTypeOnlyImport(clause: ts.ImportClause | undefined): boolean {
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name) return false;
  const bindings = clause.namedBindings;
  if (!bindings) return false;
  if (ts.isNamespaceImport(bindings)) return false;
  return bindings.elements.length > 0 && bindings.elements.every((el) => el.isTypeOnly);
}

function isTypeOnlyExport(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  if (!clause || ts.isNamespaceExport(clause)) return false;
  return clause.elements.length > 0 && clause.elements.every((el) => el.isTypeOnly);
}

export function collectRuntimeSpecifiers(sourceText: string, fileName: string): string[] {
  const sourceFile = parseSource(sourceText, fileName);
  const specifiers: string[] = [];

  for (const statement of sourceFile.statements) {
    const specifier = staticModuleSpecifier(statement);
    if (!specifier || !ts.isStringLiteral(specifier)) continue;
    if (ts.isImportDeclaration(statement) && isTypeOnlyImport(statement.importClause)) continue;
    if (ts.isExportDeclaration(statement) && isTypeOnlyExport(statement)) continue;
    specifiers.push(specifier.text);
  }

  return specifiers;
}

type ModuleTarget =
  | { kind: "module" | "css" | "asset"; specifier: string }
  | { kind: "glob"; patterns: string[]; base?: string };
type ModuleSite = {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  usage: "static" | "type" | "dynamic" | "asset";
  references: ModuleTarget[];
  incomplete?: boolean;
  syntax?: string;
  call?: { start: number; argumentStart: number; argumentEnd: number; end: number };
};

export function studioModuleResolver(config: ResolvedConfig) {
  const client = new BuildEnvironment("client", config);
  const modules = createIdResolver(config, { isProduction: true });
  const assets = createIdResolver(config, {
    extensions: [],
    tryIndex: false,
    preferRelative: true,
  });
  const styles = createIdResolver(config, {
    extensions: [".css"],
    mainFields: ["style"],
    conditions: ["style", "production"],
    tryIndex: false,
    preferRelative: true,
  });
  const resolvers = { module: modules, asset: assets, css: styles };
  const resolvedReferences = new Map<string, string[]>();
  const realFiles = new Map<string, string | undefined>();

  function realFile(id: string | undefined) {
    const file = id?.split(/[?#]/, 1)[0];
    if (!file || !path.isAbsolute(file)) return;
    if (!realFiles.has(file)) {
      const actual = statSync(file, { throwIfNoEntry: false })?.isFile()
        ? realpathSync.native(file)
        : undefined;
      realFiles.set(file, actual);
    }
    return realFiles.get(file);
  }

  function rootedPattern(pattern: string, directory: string) {
    return pattern.startsWith("/")
      ? path.join(config.root, pattern)
      : path.resolve(directory, pattern);
  }

  return async (from: string, reference: ModuleTarget): Promise<string[]> => {
    if (reference.kind === "glob") {
      const directory = path.dirname(from);
      const base = reference.base ? rootedPattern(reference.base, directory) : directory;
      const include: string[] = [];
      const exclude = ["**/node_modules/**"];
      for (const pattern of reference.patterns) {
        const negated = pattern.startsWith("!");
        const specifier = negated ? pattern.slice(1) : pattern;
        const absolute = specifier.startsWith("**")
          ? path.resolve(config.root, specifier)
          : specifier.startsWith(".") || specifier.startsWith("/")
            ? rootedPattern(specifier, base)
            : await modules(client, specifier, from, true);
        if (absolute) (negated ? exclude : include).push(absolute);
      }
      if (!include.length) return [];
      return globSync(include, { cwd: config.root, exclude })
        .map((file) => realFile(path.resolve(config.root, file)))
        .filter((file): file is string => Boolean(file) && file !== from);
    }

    const { kind, specifier } = reference;
    const virtual = publicI18nId(specifier);
    if (kind === "module" && virtual) return [virtual];
    if (
      /^(?:[a-z][\w+.-]*:|\/\/)/i.test(specifier) ||
      (kind !== "module" && specifier.startsWith("#"))
    ) {
      return [];
    }
    const key = [kind, path.dirname(from), path.extname(from), specifier].join("\0");
    const cached = resolvedReferences.get(key);
    if (cached) return cached;
    const file = realFile(await resolvers[kind](client, specifier, from));
    const matches = file ? [file] : [];
    resolvedReferences.set(key, matches);
    return matches;
  };
}

function moduleSpecifier(node: SyntaxNode): ts.Expression | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return staticModuleSpecifier(node);
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
    return node.argument.literal;
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference))
    return node.moduleReference.expression;
}

function isImportMeta(node: ts.Expression) {
  return ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword;
}

function cssPosition(start?: { line: number; column: number }, offset = 0) {
  const line = start?.line ?? 1;
  const column = (start?.column ?? 1) - 1 + offset;
  return { line, column, endLine: line, endColumn: column + 1 };
}

function cssReferences(sourceText: string, fileName: string): ModuleSite[] {
  const references: ModuleSite[] = [];
  const root = postcss.parse(sourceText, { from: fileName });
  root.walkAtRules(/^import$/i, (rule) => {
    const match = /^(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^\s)]+))/i.exec(rule.params);
    const specifier = match?.[1] ?? match?.[2] ?? match?.[3];
    if (specifier)
      references.push({
        usage: "static",
        references: [{ kind: "css", specifier }],
        ...cssPosition(rule.source?.start),
      });
  });
  root.walkDecls((declaration) => {
    const urls = /(?<![\w-])url\(\s*(?:"([^"]+)"|'([^']+)'|((?:\\.|[^\s"'()\\])+))\s*\)/gi;
    for (const match of declaration.value.matchAll(urls)) {
      const specifier = (match[1] ?? match[2] ?? match[3]).replace(/\\(\W)/g, "$1");
      references.push({
        usage: "asset",
        references: [{ kind: "asset", specifier }],
        ...cssPosition(declaration.source?.start, match.index),
      });
    }
  });
  return references;
}

function localSymbols(sourceFile: ts.SourceFile) {
  const options = { noLib: true, noResolve: true, types: [], allowJs: true };
  const checker = ts
    .createProgram([sourceFile.fileName], options, {
      ...ts.createCompilerHost(options),
      getSourceFile: (file) => (file === sourceFile.fileName ? sourceFile : undefined),
    })
    .getTypeChecker();
  return (identifier: ts.Identifier) => {
    const symbol = checker.getSymbolAtLocation(identifier);
    return symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  };
}

function staticStrings(
  node: ts.Expression | undefined,
  binding: ReturnType<typeof localSymbols>,
  seen = new Set<ts.VariableDeclaration>(),
): (string | undefined)[] {
  if (!node) return [undefined];
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node)
  ) {
    return staticStrings(node.expression, binding, seen);
  }
  const values = (part: ts.Expression) => staticStrings(part, binding, seen);
  const join = (left: (string | undefined)[], right: (string | undefined)[]) => [
    ...new Set(
      left.flatMap((a) =>
        right.map((b) => (a === undefined || b === undefined ? undefined : a + b)),
      ),
    ),
  ];
  if (
    ts.isElementAccessExpression(node) &&
    ts.isArrayLiteralExpression(node.expression) &&
    ts.isNumericLiteral(node.argumentExpression) &&
    !node.expression.elements.some(ts.isSpreadElement)
  ) {
    return staticStrings(
      node.expression.elements[Number(node.argumentExpression.text)],
      binding,
      seen,
    );
  }
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce<(string | undefined)[]>(
      (prefix, span) => join(join(prefix, values(span.expression)), [span.literal.text]),
      [node.head.text],
    );
  }
  if (ts.isConditionalExpression(node))
    return [...new Set([...values(node.whenTrue), ...values(node.whenFalse)])];
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
    return join(values(node.left), values(node.right));
  if (ts.isIdentifier(node)) {
    const declaration = binding(node);
    if (
      declaration &&
      ts.isVariableDeclaration(declaration) &&
      ts.isVariableDeclarationList(declaration.parent) &&
      declaration.parent.flags & ts.NodeFlags.Const &&
      !seen.has(declaration)
    ) {
      seen.add(declaration);
      const result = staticStrings(declaration.initializer, binding, seen);
      seen.delete(declaration);
      return result;
    }
  }
  return [undefined];
}

function referenceSyntax(node: SyntaxNode, source: ts.SourceFile) {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    true,
    ts.LanguageVariant.Standard,
    node.getText(source),
  );
  const tokens: string[] = [];
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
    if (kind !== ts.SyntaxKind.SemicolonToken)
      tokens.push(
        kind === ts.SyntaxKind.StringLiteral
          ? JSON.stringify(scanner.getTokenValue())
          : scanner.getTokenText(),
      );
  }
  return JSON.stringify(tokens);
}

function collectModuleReferences(
  fileName: string,
  sourceText = readFileSync(fileName, "utf8"),
): ModuleSite[] {
  if (fileName.endsWith(".css")) return cssReferences(sourceText, fileName);

  const references: ModuleSite[] = [];
  const sourceFile = parseSource(sourceText, fileName);
  let symbols: ReturnType<typeof localSymbols> | undefined;
  const binding = (identifier: ts.Identifier) => (symbols ??= localSymbols(sourceFile))(identifier);

  const expressionSite = (
    node: ts.Expression | undefined,
    usage: "dynamic" | "asset" | "static",
  ) => {
    const strings = staticStrings(node, binding);
    return {
      usage,
      incomplete: strings.includes(undefined),
      references: strings.flatMap((specifier) =>
        specifier === undefined
          ? []
          : [{ kind: usage === "asset" ? ("asset" as const) : ("module" as const), specifier }],
      ),
    };
  };
  const referenceAt = (
    node: SyntaxNode,
  ): Omit<ModuleSite, "line" | "column" | "endLine" | "endColumn"> | undefined => {
    const specifier = moduleSpecifier(node);
    if (specifier && ts.isStringLiteralLike(specifier))
      return {
        usage:
          ts.isImportTypeNode(node) ||
          (ts.isImportEqualsDeclaration(node) && node.isTypeOnly) ||
          (ts.isImportDeclaration(node) && isTypeOnlyImport(node.importClause)) ||
          (ts.isExportDeclaration(node) && isTypeOnlyExport(node))
            ? "type"
            : "static",
        references: [{ kind: "module", specifier: specifier.text }],
      };

    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === "require" && !binding(callee))
      ) {
        const argument = node.arguments[0];
        if (!argument) return;
        return {
          ...expressionSite(
            argument,
            callee.kind === ts.SyntaxKind.ImportKeyword ? "dynamic" : "static",
          ),
          call: {
            start: node.getStart(sourceFile),
            argumentStart: argument.getStart(sourceFile),
            argumentEnd: argument.end,
            end: node.end,
          },
        };
      }
      if (
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === "glob" &&
        isImportMeta(callee.expression)
      ) {
        const [argument, options] = node.arguments;
        if (!argument) return;
        const values = ts.isArrayLiteralExpression(argument) ? argument.elements : [argument];
        const patterns = values.flatMap((value) =>
          ts.isStringLiteralLike(value) ? [value.text] : [],
        );
        if (!patterns.length || patterns.length !== values.length) return;
        const baseOption =
          options && ts.isObjectLiteralExpression(options)
            ? options.properties.find(
                (property) =>
                  ts.isPropertyAssignment(property) &&
                  property.name.getText(sourceFile).replace(/['"]/g, "") === "base",
              )
            : undefined;
        const base =
          baseOption &&
          ts.isPropertyAssignment(baseOption) &&
          ts.isStringLiteralLike(baseOption.initializer)
            ? baseOption.initializer.text
            : undefined;
        return { usage: "asset", references: [{ kind: "glob", patterns, base }] };
      }
    }

    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "URL"
    ) {
      const [url, base] = node.arguments ?? [];
      if (
        url &&
        base &&
        ts.isPropertyAccessExpression(base) &&
        base.name.text === "url" &&
        isImportMeta(base.expression) &&
        !binding(node.expression)
      ) {
        return expressionSite(url, "asset");
      }
    }
  };

  const visit = (node: SyntaxNode) => {
    const reference = referenceAt(node);
    if (reference) {
      const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      const end = sourceFile.getLineAndCharacterOfPosition(node.end);
      references.push({
        ...reference,
        syntax: referenceSyntax(node, sourceFile),
        line: start.line + 1,
        column: start.character,
        endLine: end.line + 1,
        endColumn: end.character,
      });
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return references;
}

export async function resolvedModuleSites(
  file: string,
  resolve: ReturnType<typeof studioModuleResolver>,
  code?: string,
) {
  return Promise.all(
    collectModuleReferences(file, code).map(async ({ references, ...site }) => ({
      ...site,
      targets: new Set(
        (await Promise.all(references.map((reference) => resolve(file, reference)))).flat(),
      ),
    })),
  );
}
