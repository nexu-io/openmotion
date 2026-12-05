import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";
// TypeScript 7.0 ships without the compiler API.
import ts, { type Node as SyntaxNode } from "typescript-5";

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

export function resolveStudioModule(studioDir: string, fromFile: string, specifier: string) {
  const [modulePath] = specifier.split(/[?#]/, 1);
  if (modulePath.startsWith("@/shell/")) {
    return resolveModuleFile(path.join(studioDir, "src/motion", modulePath.slice(2)));
  }
  if (modulePath.startsWith("/src/")) {
    return resolveModuleFile(path.join(studioDir, modulePath));
  }
  return resolveRelativeModule(fromFile, modulePath);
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
  if (!clause) return false; // Side-effect import: `import "pkg"`
  if (clause.isTypeOnly) return true;
  if (clause.name) return false; // Default value import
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

function moduleSpecifier(node: SyntaxNode): SyntaxNode | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return staticModuleSpecifier(node);
  }
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
    return node.argument.literal;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isCallExpression(node)) {
    const callee = node.expression;
    if (
      callee.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(callee) && callee.text === "require")
    ) {
      return node.arguments[0];
    }
  }
}

export function collectModuleReferences(fileName: string): { specifier: string; line: number }[] {
  const sourceText = readFileSync(fileName, "utf8");
  const references: { specifier: string; line: number }[] = [];
  if (fileName.endsWith(".css")) {
    postcss.parse(sourceText, { from: fileName }).walkAtRules(/^import$/i, (rule) => {
      const match = /^(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^\s)]+))/i.exec(rule.params);
      const specifier = match?.[1] ?? match?.[2] ?? match?.[3];
      if (specifier) references.push({ specifier, line: rule.source?.start?.line ?? 1 });
    });
    return references;
  }

  const sourceFile = parseSource(sourceText, fileName);
  const visit = (node: SyntaxNode) => {
    const specifier = moduleSpecifier(node);
    if (specifier && ts.isStringLiteralLike(specifier)) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      references.push({ specifier: specifier.text, line: line + 1 });
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return references;
}
