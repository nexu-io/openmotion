import { existsSync, statSync } from "node:fs";
import path from "node:path";
export { collectRuntimeSpecifiers } from "../../scripts/boundary/references";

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
