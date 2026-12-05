import { existsSync, globSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";
// TypeScript 7.0 ships without the compiler API.
import ts, { type Node as SyntaxNode } from "typescript-5";
import { BuildEnvironment, createIdResolver, resolveConfig } from "vite";

const resolveExts = ["", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx"];
const jsToTsSwaps: readonly [RegExp, readonly string[]][] = [
  [/\.jsx$/i, [".tsx", ".ts"]],
  [/\.js$/i, [".ts", ".tsx"]],
  [/\.mjs$/i, [".mts", ".ts"]],
  [/\.cjs$/i, [".cts", ".ts"]],
];

export function resolveRelativeModule(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith(".")) return null;
  return resolveModuleFile(path.resolve(path.dirname(fromFile), specifier));
}

function resolveModuleFile(base: string): string | null {
  for (const ext of resolveExts) {
    const candidate = base + ext;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  for (const [pattern, replacements] of jsToTsSwaps) {
    if (!pattern.test(base)) continue;
    for (const replacement of replacements) {
      const candidate = base.replace(pattern, replacement);
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    }
  }
  return null;
}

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
type ModuleReference = ModuleTarget & { line: number };

export async function createStudioModuleResolver(studioDir: string) {
  const config = await resolveConfig(
    { configFile: path.join(studioDir, "vite.config.ts"), logLevel: "silent" },
    "build",
    "production",
    "production",
  );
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

  return async (from: string, reference: ModuleReference): Promise<string[]> => {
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
  if (ts.isExternalModuleReference(node)) return node.expression;
}

function isImportMeta(node: ts.Expression) {
  return ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword;
}

function cssReferences(sourceText: string, fileName: string): ModuleReference[] {
  const references: ModuleReference[] = [];
  const root = postcss.parse(sourceText, { from: fileName });
  root.walkAtRules(/^import$/i, (rule) => {
    const match = /^(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^\s)]+))/i.exec(rule.params);
    const specifier = match?.[1] ?? match?.[2] ?? match?.[3];
    if (specifier) references.push({ kind: "css", specifier, line: rule.source?.start?.line ?? 1 });
  });
  root.walkDecls((declaration) => {
    const urls = /(?<![\w-])url\(\s*(?:"([^"]+)"|'([^']+)'|((?:\\.|[^\s"'()\\])+))\s*\)/gi;
    for (const match of declaration.value.matchAll(urls)) {
      const specifier = (match[1] ?? match[2] ?? match[3]).replace(/\\(\W)/g, "$1");
      references.push({ kind: "asset", specifier, line: declaration.source?.start?.line ?? 1 });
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

function staticString(
  node: ts.Expression | undefined,
  binding: ReturnType<typeof localSymbols>,
  seen = new Set<ts.VariableDeclaration>(),
): string | undefined {
  if (!node) return;
  if (ts.isStringLiteralLike(node)) return node.text;
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    return staticString(node.expression, binding, seen);
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticString(node.left, binding, seen);
    const right = staticString(node.right, binding, seen);
    if (left !== undefined && right !== undefined) return left + right;
  }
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
      const value = staticString(declaration.initializer, binding, seen);
      seen.delete(declaration);
      return value;
    }
  }
}

export function collectModuleReferences(fileName: string): ModuleReference[] {
  const sourceText = readFileSync(fileName, "utf8");
  if (fileName.endsWith(".css")) return cssReferences(sourceText, fileName);

  const references: ModuleReference[] = [];
  const sourceFile = parseSource(sourceText, fileName);
  let symbols: ReturnType<typeof localSymbols> | undefined;
  const binding = (identifier: ts.Identifier) => (symbols ??= localSymbols(sourceFile))(identifier);

  const referenceAt = (node: SyntaxNode): ModuleTarget | undefined => {
    const specifier = moduleSpecifier(node);
    if (specifier && ts.isStringLiteralLike(specifier))
      return { kind: "module", specifier: specifier.text };

    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === "require" && !binding(callee))
      ) {
        const value = staticString(node.arguments[0], binding);
        if (value !== undefined) return { kind: "module", specifier: value };
      }
      if (
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === "glob" &&
        isImportMeta(callee.expression)
      ) {
        const [argument, options] = node.arguments;
        if (!argument) return;
        const values = ts.isArrayLiteralExpression(argument) ? argument.elements : [argument];
        const patterns = values.filter(ts.isStringLiteralLike).map((value) => value.text);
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
        return { kind: "glob", patterns, base };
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
        const value = staticString(url, binding);
        if (value !== undefined) return { kind: "asset", specifier: value };
      }
    }
  };

  const visit = (node: SyntaxNode) => {
    const reference = referenceAt(node);
    if (reference) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      references.push({ ...reference, line: line + 1 });
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return references;
}
