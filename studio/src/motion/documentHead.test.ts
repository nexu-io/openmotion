import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript-5";
import { expect, it } from "vitest";
import {
  interfaces,
  listedFiles,
  nonProductInventory,
  shellInventory,
  testPattern,
} from "../../../scripts/boundary/policy";

const repository = path.resolve(import.meta.dirname, "../../..");
const headTags = new Set(["title", "meta"]);

function headElements(file: string, source: string) {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: string[] = [];
  const report = (node: ts.Node, tag: string) => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    found.push(`${file}:${line + 1} <${tag}>`);
  };
  const visit = (node: ts.Node, inSvg: boolean): void => {
    let svg = inSvg;
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = (ts.isJsxElement(node) ? node.openingElement : node).tagName.getText(sourceFile);
      if (headTags.has(tag) && !inSvg) report(node, tag);
      svg ||= tag === "svg";
    }
    if (
      ts.isCallExpression(node) &&
      /(?:^|\.)createElement$/.test(node.expression.getText(sourceFile)) &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      headTags.has(node.arguments[0].text)
    ) {
      report(node, node.arguments[0].text);
    }
    ts.forEachChild(node, (child) => visit(child, svg));
  };
  visit(sourceFile, false);
  return found;
}

it("finds head elements outside SVG", () => {
  expect(
    headElements(
      "sample.tsx",
      'const a = <div><title>Page</title><svg><title>Icon</title></svg><meta name="x" /></div>;\nReact.createElement("title");\ndocument.createElement("META");',
    ),
  ).toEqual([
    "sample.tsx:1 <title>",
    "sample.tsx:1 <meta>",
    "sample.tsx:2 <title>",
    "sample.tsx:3 <META>",
  ]);
});

it("keeps title and meta elements out of Motion; the shell owns the document head", () => {
  const excluded = new Set([
    ...listedFiles(repository, shellInventory),
    ...listedFiles(repository, nonProductInventory),
    ...interfaces,
  ]);
  const files = execFileSync("git", ["ls-files", "-z", "--", "studio/src/"], {
    cwd: repository,
    encoding: "utf8",
  })
    .split("\0")
    .filter((file) => /\.[jt]sx?$/.test(file) && !testPattern.test(file) && !excluded.has(file));
  expect(files.length).toBeGreaterThan(500);
  const found = files.flatMap((file) =>
    headElements(file, readFileSync(path.join(repository, file), "utf8")),
  );
  expect(found).toEqual([]);
});
