import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  checkMotionTokenCount,
  motionTokenReferences,
} from "../../scripts/boundary/motion-token-references";

const token = "var(--motion-review)";
const css = `.visible{color:${token}}`;
const opaque = Buffer.from([255, 0]);
const raw = (n: number, bytes = opaque) =>
  Buffer.concat([Buffer.from(css + "\n/*" + "x".repeat(n)), bytes, Buffer.from("*/")]);
const wasmSection = Buffer.from("\x06colors" + token);
const wasm = Buffer.concat([
  Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, 0, wasmSection.length]),
  wasmSection,
]);
const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");
const gifWithComment = Buffer.concat([
  gif.subarray(0, -1),
  Buffer.from([33, 254, token.length]),
  Buffer.from(token + "\0;"),
]);

function downloadPdf(title: string) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>",
    `<< /Title (${title}) >>`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  return `${pdf}xref\n0 5\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size 5 /Root 1 0 R /Info 4 0 R >>\nstartxref\n${Buffer.byteLength(pdf)}\n%%EOF\n`;
}

type Source = {
  file: string;
  body: string | Buffer;
  request?: string;
  count: number;
  download?: boolean;
};
const pdfTitle = "var(--motion-audit-test)";
const cases: Source[] = [
  { file: "plain.css", body: css, request: "", count: 1 },
  ...[
    "VAR(--motion-review)",
    "var( --motion-review)",
    "var(\n\t--motion-review)",
    "var(/**/--motion-review)",
    "var(--Motion-review)",
    "var (--motion-review)",
  ].map((value, i) => ({
    file: `spell-${i}.css`,
    body: `.x{color:${value}}`,
    request: "",
    count: 0,
  })),
  { file: "fallback.css", body: ".x{color:var(--motion-x  , red)}", request: "", count: 1 },
  {
    file: "Card.tsx",
    body: `export const Card = <i style={{color:"${token}"}}/>`,
    request: "",
    count: 1,
  },
  { file: "color.ts", body: "export const css = `color:" + token + "`", request: "", count: 1 },
  {
    file: "dynamic.ts",
    body: 'const ns = "--motion-"; export const css = `color:var(${ns}review)`',
    request: "",
    count: 0,
  },
  {
    file: "utility.tsx",
    body: `export const card = <i className="text-[${token}]"/>`,
    request: "",
    count: 1,
  },
  { file: "new/product/theme.css", body: css, request: "", count: 1 },
  { file: "real.pcss", body: css, request: "", count: 1 },
  { file: "theme.txt", body: css, request: "?raw", count: 1 },
  { file: "toolbar.spec.css", body: css, request: "", count: 1 },
  { file: "icon.svg", body: `<svg><path fill="${token}"/></svg>`, request: "?url", count: 1 },
  {
    file: "image-url.css",
    body: '.x{background-image:url("./css-icon.svg#icon")}',
    request: "",
    count: 0,
  },
  { file: "css-icon.svg", body: `<svg><path id="icon" fill="${token}"/></svg>`, count: 1 },
  { file: "linked.css", body: "/*\0*/" + css, request: "?url&no-inline", count: 1 },
  {
    file: "preview.html",
    body: `<!doctype html><body style="--motion-review:rgb(1,2,3)"><h1 style="color:${token}">Preview</h1>`,
    request: "?url",
    count: 1,
  },
  {
    file: "svg-preview.html",
    body: `<!doctype html><body style="--motion-review:rgb(1,2,3)"><svg width="32" height="32"><rect width="32" height="32" fill="${token}"/></svg>`,
    request: "?url&no-inline",
    count: 1,
  },
  {
    file: "script-preview.html",
    body: `<!doctype html><body style="--motion-review:rgb(1,2,3)"><h1>Preview</h1><script>document.querySelector("h1").style.color="${token}"</script>`,
    request: "?url&no-inline",
    count: 1,
  },
  {
    file: "readme.html",
    body: "<title>Example</title><pre>var(--motion-card)</pre>",
    request: "?url&no-inline",
    count: 0,
    download: true,
  },
  {
    file: "preview-with-example.html",
    body: `<!doctype html><h1 style="color:${token}">Preview</h1><code>${token}</code>`,
    request: "?url",
    count: 1,
  },
  { file: "Theme.CSS", body: css, request: "?url&no-inline", count: 1 },
  { file: "control.css", body: css, request: "?url&no-inline", count: 1 },
  {
    file: "manual-metadata.pdf",
    body: downloadPdf(pdfTitle),
    request: "?url",
    count: 0,
    download: true,
  },
  {
    file: "manual-clean.pdf",
    body: downloadPdf("z".repeat(pdfTitle.length)),
    request: "?url",
    count: 0,
    download: true,
  },
  { file: "download.txt", body: token, request: "?url&no-inline", count: 0, download: true },
  { file: "two.css", body: `.x{color:${token};background:${token}}`, request: "", count: 2 },
  ...[
    "tokens",
    "palette.TEST.CSS",
    "__fixtures__/colors.css",
    "chip.test.ts.css",
    "toolbar.spec.mjs",
    "__tests__/theme.yaml",
    "style.test.tsx.bak",
  ].map((file) => ({ file, body: css, request: "?raw", count: 1 })),
  ...["colors.test.ts", "colors.test.tsx"].map((file) => ({
    file,
    body: `export const color = "${token}"`,
    count: 0,
  })),
  { file: "image.bin", body: "\0" + token, request: "?url", count: 0 },
  {
    file: "image.dat",
    body: Buffer.from("\x89PNG\r\n\0" + css, "latin1"),
    request: "?url",
    count: 0,
  },
  { file: "early.css", body: "/* banner\0 */" + css, request: "", count: 1 },
  { file: "late.css", body: raw(65536, Buffer.from([0])), request: "", count: 1 },
  { file: "inline.css", body: "/*\0*/" + css, request: "?inline", count: 1 },
  { file: "short.txt", body: raw(0), request: "?raw", count: 1 },
  { file: "late.txt", body: raw(65536), request: "?raw", count: 1 },
  { file: "utf8.txt", body: raw(9000, Buffer.from([0])), request: "?raw", count: 1 },
  { file: "module.wasm", body: wasm, request: "?url", count: 0 },
  { file: "renamed.resource", body: wasm, request: "?url", count: 0 },
  { file: "misnamed.svg", body: wasm, request: "?url", count: 0 },
  { file: "dormant.txt", body: css, count: 0 },
  { file: "runtime.test.ts", body: css, request: "?raw", count: 1 },
  { file: "image.gif", body: gifWithComment, request: "?url", count: 0 },
  { file: "nested.css", body: '@import "./partial";', request: "", count: 0 },
  { file: "partial", body: raw(8), count: 1 },
];

describe("Motion token references in a tracked Studio project", () => {
  let root: string;
  const motion = "studio/src/motion";
  let references: Map<string, string[]>;
  function put(file: string, body: string | Buffer) {
    const absolute = path.join(root, file);
    mkdirSync(path.dirname(absolute), { recursive: true });
    writeFileSync(absolute, body);
  }
  function scan() {
    return motionTokenReferences(root, new Set(), {
      root: path.join(root, "studio"),
      oxc: { jsx: { runtime: "classic" } },
      configFile: false,
    });
  }

  beforeAll(async () => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), "motion-token-project-")));
    const imports: string[] = [];
    for (const { file, body, request, download } of cases) {
      put(`${motion}/${file}`, body);
      if (request !== undefined) {
        const module = JSON.stringify("./" + file + request);
        if (download) {
          const name = "url" + imports.length;
          imports.push(
            `import ${name} from ${module}; { const a = document.createElement("a"); a.href = ${name}; a.download = ${JSON.stringify(file)}; document.body.append(a); }`,
          );
        } else if (request === "?raw" || request === "?inline") {
          const name = "sheet" + imports.length;
          imports.push(
            `import ${name} from ${module}; document.head.appendChild(document.createElement("style")).textContent = ${name};`,
          );
        } else if (request.startsWith("?url") && file.endsWith(".html")) {
          const name = "url" + imports.length;
          imports.push(
            `import ${name} from ${module}; document.body.appendChild(document.createElement("iframe")).src = ${name};`,
          );
        } else if (request === "?url&no-inline" && /\.css$/i.test(file)) {
          const name = "url" + imports.length;
          imports.push(
            `import ${name} from ${module}; { const link = document.createElement("link"); link.rel = "stylesheet"; link.href = ${name}; document.head.append(link); }`,
          );
        } else if (request || /\.[jt]sx?$/.test(file)) {
          const name = "value" + imports.length;
          imports.push(
            `import * as ${name} from ${module}; globalThis[${JSON.stringify(name)}] = ${name};`,
          );
        } else imports.push(`import ${module};`);
      }
    }
    put("studio/styles/base.css", css);
    put("studio/styles/second.css", css);
    put(`${motion}/styles/plain.css`, ".x{color:blue}");
    for (const [link, target] of [
      ["shared", "../../styles"],
      ["shared.test.ts", "../../styles"],
      ["shared.css", "styles"],
    ]) {
      symlinkSync(target, path.join(root, motion, link), "dir");
    }
    symlinkSync(".", path.join(root, "studio/styles/again"), "dir");
    imports.push(
      'import "./shared/base.css"; import "./shared.test.ts/base.css"; import "./shared.test.ts/again/base.css"; import "./shared/second.css"; import "./shared.css/plain.css";',
    );
    imports.push('import "./dist/local.css"; import "./untracked.css";');
    put(`${motion}/entry.js`, imports.join("\n"));
    put("studio/index.html", '<script type="module" src="./src/motion/entry.js"></script>');
    put("studio/tw.html", '<script type="module" src="./src/motion/tw-entry.js"></script>');
    put(`${motion}/tw-entry.js`, 'import "./tw.css"; import "./live.js";');
    put(
      `${motion}/tw.css`,
      '@import "tailwindcss" source(none); @import "./tw-part.css"; @source "./live.js"; @source "./assertions.test.ts";',
    );
    put(`${motion}/tw-part.css`, raw(65536));
    const live = "text-[" + token + "]";
    put(`${motion}/live.js`, `document.body.className="${live}";`);
    const generated = `bg-[var(--motion-${"generated"})]`;
    put(
      `${motion}/assertions.test.ts`,
      `expect("${live} ${generated} ${generated}").toBe("${token}");`,
    );
    symlinkSync(
      path.resolve(import.meta.dirname, "../../node_modules"),
      path.join(root, "node_modules"),
      "dir",
    );
    put(".gitignore", "dist/\nnode_modules/\n");
    execFileSync("git", ["init", "-q", root]);
    execFileSync("git", ["-C", root, "add", "."]);
    put("studio/styles/dist/ignored.css", css);
    put(`${motion}/untracked.css`, css);
    put(`${motion}/dist/local.css`, css);
    references = await scan();
  }, 60_000);
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it.each(cases)("$file contributes $count literal references", ({ file, count }) => {
    const names = references.get(`${motion}/${file}`) ?? [];
    expect(names).toHaveLength(count);
    const gate = () => checkMotionTokenCount(5240 + names.length, 5240, [5240]);
    if (count) expect(gate).toThrow(`increased from 5240 to ${5240 + count}`);
    else expect(gate()).toBeUndefined();
  });
  it("uses valid WebAssembly and counts tracked files through multiple links once", () => {
    expect(WebAssembly.validate(wasm)).toBe(true);
    expect(references.get("studio/styles/base.css")).toEqual(["--motion-review"]);
    expect(references.get("studio/styles/second.css")).toEqual(["--motion-review"]);
    expect([...references.values()].flat()).toHaveLength(
      cases.reduce((sum, item) => sum + item.count, 2),
    );
    expect(references.has("studio/styles/dist/ignored.css")).toBe(false);
    expect(references.has(`${motion}/untracked.css`)).toBe(false);
    expect(references.has(`${motion}/dist/local.css`)).toBe(false);
  });
  it("passes a clean linked stylesheet with and without an ignored build product", async () => {
    put("studio/styles/base.css", ".x{color:blue}");
    put("studio/styles/second.css", ".y{color:red}");
    expect((await scan()).has("studio/styles/base.css")).toBe(false);
    rmSync(path.join(root, "studio/styles/dist"), { recursive: true });
    const clean = await scan();
    expect(clean.has("studio/styles/base.css")).toBe(false);
    expect(clean.has("studio/styles/dist/ignored.css")).toBe(false);
  });
  it("counts imported Tailwind CSS and each additional scan-only utility once", async () => {
    const sources = await motionTokenReferences(root, new Set(), {
      configFile: false,
      root: path.join(root, "studio"),
      plugins: [tailwindcss()],
      build: { rolldownOptions: { input: path.join(root, "studio/tw.html") } },
    });
    expect(sources.get(`${motion}/tw-part.css`)).toEqual(["--motion-review"]);
    expect(sources.get(`${motion}/live.js`)).toEqual(["--motion-review"]);
    expect(sources.get(`${motion}/assertions.test.ts`)).toEqual(["--motion-generated"]);
  });
  it("rejects an invalid production PCSS input at build time", async () => {
    put(`${motion}/real.pcss`, Buffer.concat([Buffer.from("/*"), opaque, Buffer.from("*/" + css)]));
    await expect(scan()).rejects.toThrow(/utf-?8/i);
  });
  it("reports the combined additions, a reduction and an inflated baseline", () => {
    const count = ["real.pcss", "theme.txt", "toolbar.spec.css"].flatMap(
      (file) => references.get(`${motion}/${file}`) ?? [],
    ).length;
    expect(() => checkMotionTokenCount(5240 + count, 5240, [5240])).toThrow(
      "increased from 5240 to 5243",
    );
    expect(checkMotionTokenCount(5239, 5240, [5240])).toContain(
      "motion-token-baseline.json to 5239",
    );
    expect(() => checkMotionTokenCount(5241, 5241, [5240])).toThrow("Restore it to 5240");
  });
});

describe("Motion token baseline after shell moves", () => {
  const target = "studio/src/motion/navigation/menu.css";
  const move = `studio/src/motion/menu.css\t${target}`;
  const migration = { moves: [move], references: new Map([[target, 2]]) };

  it("allows references counted in newly registered shell move targets", () => {
    expect(checkMotionTokenCount(5242, 5242, [5240], migration)).toBeUndefined();
  });

  it("rejects a baseline increase for references outside registered shell move targets", () => {
    const references = new Map([...migration.references, ["studio/src/motion/unmoved.css", 1]]);
    expect(() => checkMotionTokenCount(5243, 5243, [5240], { ...migration, references })).toThrow(
      "Restore it to 5242",
    );
  });

  it("rejects using a shell move already in the comparison base to increase the baseline", () => {
    const previous = [5240, { count: 5242, moves: [move] }];
    expect(() => checkMotionTokenCount(5243, 5243, previous, migration)).toThrow(
      "Restore it to 5242",
    );
  });
});
