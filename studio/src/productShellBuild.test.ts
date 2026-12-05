import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { expect, it } from "vitest";
import { baselineFile, nonProductInventory, shellInventory } from "../../scripts/boundary/policy";

const cases: Record<
  string,
  { js?: string; css?: string; filename?: string; target?: string; files?: Record<string, string> }
> = {
  clean: {},
  relative: { js: 'import "../../i18n/messages";', target: "messages.ts" },
  root: { js: 'import "/src/i18n/messages";', target: "messages.ts" },
  "alias-traverse": { js: 'import "@/shell/../../i18n/messages";', target: "messages.ts" },
  interface: { js: 'export { translate } from "@/shell/i18n";' },
  dynamic: { js: 'import("../../i18n/messages");', target: "messages.ts" },
  reexport: { js: 'export { translate } from "../../i18n/messages";', target: "messages.ts" },
  "css-string": { css: '@import "../theme.css";', target: "theme.css" },
  "css-import-url": { css: '@import url("../theme.css");', target: "theme.css" },
  "css-decl-url": {
    css: '.a {background:url("../community-discord.svg")}',
    target: "community-discord.svg",
  },
  raw: {
    js: 'export { default } from "../community-discord.svg?raw";',
    target: "community-discord.svg",
  },
  "url-query": {
    js: 'export { default } from "../community-discord.svg?url";',
    target: "community-discord.svg",
  },
  case: { js: 'import "../COMMUNITY-DISCORD.svg?raw";', target: "community-discord.svg" },
  symlink: { js: 'import "./link.svg?raw";', target: "community-discord.svg" },
  "test-only": { files: { "source.test.ts": 'import "../../i18n/messages";' } },
  "test-reachable": {
    js: 'export { translate } from "./source.test";',
    files: { "source.test.ts": 'export { translate } from "../../i18n/messages";' },
    target: "source.test.ts",
  },
  "new-dir": {
    js: 'import "./nested/entry";',
    files: { "nested/entry.ts": 'import "../../../i18n/messages";' },
    target: "messages.ts",
  },
  "js-swap": { js: 'import "../../i18n/messages.js";', target: "messages.ts" },
  glob: {
    js: 'console.log(import.meta.glob("../community-discord.svg",{eager:true,query:"?raw"}));',
    target: "community-discord.svg",
  },
  "const-import": {
    js: 'const item="../community-discord.svg?raw"; import(item);',
    target: "community-discord.svg",
  },
  "static-concat": {
    js: 'import("../community-"+"discord.svg?raw");',
    target: "community-discord.svg",
  },
  "new-url": {
    js: 'console.log(new URL("../community-discord.svg",import.meta.url));',
    target: "community-discord.svg",
  },
  "json-extension": {
    js: 'import data from "../../i18n/settings-ui";console.log(data);',
    target: "settings-ui.json",
  },
  "other-alias": {
    js: 'import "open-design-ui/../../studio/src/i18n/messages";',
    target: "messages.ts",
  },
  "outside-bridge": {
    js: 'import "../../../bridge";',
    files: { "../../../bridge.ts": 'import "./src/i18n/messages";' },
    target: "messages.ts",
  },
  "image-set": {
    css: '.p { background-image: image-set("../community-discord.svg" 1x); }',
    target: "community-discord.svg",
  },
  "webkit-set": {
    css: '.p { background-image: -webkit-image-set("../community-discord.svg" 1x); }',
    target: "community-discord.svg",
  },
  "css-composes": {
    css: '.probe { composes: link from "../GitHubLink.module.css"; color: red; }',
    filename: "probe.module.css",
    target: "GitHubLink.module.css",
  },
  "encoded-css": {
    css: '.p { background: url("../community%2Ddiscord.svg"); }',
    target: "community-discord.svg",
  },
  pcss: {
    css: '.p { background: url("../community-discord.svg"); }',
    filename: "probe.pcss",
    target: "community-discord.svg",
  },
  "css-text": {
    css: ".p::after { content: 'url(\"../community-discord.svg\")'; }",
    target: "community-discord.svg",
  },
  "url-template": {
    js: "console.log(new URL(`../community-${location.hash.slice(1)}.svg`, import.meta.url));",
    target: "community-discord.svg",
  },
  "url-encoded": { js: 'console.log(new URL("../community%2Ddiscord.svg", import.meta.url));' },
  "import-template": {
    js: 'const tail = "discord"; import(`../community-${tail}.svg?raw`).then(console.log);',
    target: "community-discord.svg",
  },
  "import-conditional": {
    js: 'import(location.hash ? "../community-discord.svg?raw" : "../community-discord.svg?url").then(console.log);',
    target: "community-discord.svg",
  },
  "import-expr": {
    js: 'const x = "../community-discord.svg?raw"; import(x!).then(console.log);',
    target: "community-discord.svg",
  },
  "new-worker": {
    js: 'console.log(new Worker(new URL("./worker.test.ts", import.meta.url), {type:"module"}));',
    files: {
      "worker.test.ts": 'import svg from "../community-discord.svg?raw"; console.log(svg);',
    },
    target: "worker.test.ts",
  },
  "glob-subdir": {
    js: 'console.log(import.meta.glob("./community-*.svg", {base:"..",eager:true,query:"?raw",import:"default"}));',
    target: "community-discord.svg",
  },
  "glob-alias": {
    js: 'console.log(import.meta.glob("@/shell/../community-*.svg",{eager:true,query:"?raw",import:"default"}));',
    target: "community-discord.svg",
  },
  "css-upper-url": { css: '.p { background: URL("../community-discord.svg"); }' },
  "glob-negative": {
    js: 'console.log(import.meta.glob(["../community-*.svg","!../community-discord.svg"],{eager:true,query:"?raw"}));',
  },
  "dynamic-branch": {
    js: 'const selection = location.hash ? "discord" : "other"; console.log(new URL(`../community-${selection}.svg`, import.meta.url));',
    target: "community-discord.svg",
  },
  "asset-fragment": {
    js: 'import s from "../community-discord.svg?url#shape"; console.log(s);',
    target: "community-discord.svg",
  },
  "inlined-product-sheet": {
    files: { "nested.pcss": '.product { background:image-set("../community-discord.svg" 1x); }' },
    target: "community-discord.svg",
  },
  "legacy-import-with-new-query": {
    js: 'import "../../i18n/messages"; import(location.hash ? "../../i18n/messages?raw" : "../../i18n/messages?url");',
    target: "messages.ts",
  },
  "full-css": {
    css: '.audit-shell-image-set {background:image-set("../community-discord.svg" 1x)}',
    target: "community-discord.svg",
  },
  "full-js": {
    js: 'import(location.hash ? "../community-discord.svg?raw" : "../community-discord.svg?url").then(x=>console.log("audit-js-shell",x.default))',
    target: "community-discord.svg",
  },
  "move-listed": { js: 'import "@/shell/i18n";' },
  "registered-cross-directory-import": {
    js: 'import "../../../renamed.json";',
    target: "renamed.json",
  },
  "product-asset": {
    css: '.ok {background:image-set("./product.svg" 1x),url("https://example.invalid/icon.svg")}',
    files: { "product.svg": "<svg/>" },
  },
  "worker-interface": {
    js: 'console.log(new Worker(new URL("./worker.ts",import.meta.url), {type:"module"}))',
    files: {
      "worker.ts": 'import {translate} from "../../motion/shell/i18n"; console.log(translate);',
    },
  },
};

it.for(Object.entries(cases))(
  "builds the Studio boundary case %s",
  async ([name, fixture], ctx) => {
    const checkout = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "studio-boundary-")));
    ctx.onTestFinished(() => rmSync(checkout, { recursive: true, force: true }));
    const studio = path.join(checkout, "studio");
    function write(file: string, body: string) {
      const dest = path.join(checkout, file);
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, body);
    }
    const motion = "studio/src/motion/";
    const product = motion + "product/";
    const shellFiles: Record<string, string> = {
      [motion + "community-discord.svg"]:
        '<svg xmlns="http://www.w3.org/2000/svg"><path fill="red"/></svg>',
      [motion + "theme.css"]: ".shell { color: red }",
      [motion + "GitHubLink.module.css"]: ".link {color:red}",
      "studio/src/i18n/settings-ui.json": "{}",
      "studio/src/i18n/messages.ts": 'export const translate = "shell";',
    };
    if (name === "registered-cross-directory-import") shellFiles["studio/renamed.json"] = "{}";
    if (name === "move-listed") {
      shellFiles[motion + "renamed.svg"] = shellFiles[motion + "community-discord.svg"];
      delete shellFiles[motion + "community-discord.svg"];
      shellFiles[motion + "CommunityLink.ts"] = 'import "./renamed.svg";';
      write(motion + "MotionStudioHost.test.ts", 'import "./renamed.svg";');
    }
    if (name === "inlined-product-sheet")
      shellFiles[motion + "theme.css"] = '@import "./product/nested.pcss";';
    shellFiles["studio/src/startStudio.ts"] = 'import("./main");';
    shellFiles["studio/src/main.tsx"] =
      'import "./motion/product/entry";' +
      (name === "move-listed" ? 'import "./motion/CommunityLink";' : "");
    if (name === "inlined-product-sheet")
      shellFiles["studio/src/main.tsx"] += 'import "./motion/theme.css";';
    for (const [file, body] of Object.entries(shellFiles)) write(file, body);
    write(shellInventory, Object.keys(shellFiles).join("\n"));
    write(nonProductInventory, "");
    write(
      baselineFile,
      name === "legacy-import-with-new-query"
        ? product + "entry.ts\tstudio/src/i18n/messages.ts"
        : "",
    );
    write(motion + "shell/i18n.ts", 'export {translate} from "../../i18n/messages";');
    write("studio/index.html", '<script type="module" src="/src/startStudio.ts"></script>');
    mkdirSync(path.join(checkout, "packages/open-design-ui"), { recursive: true });
    if (name === "case" && !existsSync(path.join(checkout, motion + "COMMUNITY-DISCORD.svg")))
      ctx.skip("Case-sensitive volume");
    const filename = fixture.filename ?? "probe.css";
    if (fixture.css) write(product + filename, fixture.css);
    for (const [file, body] of Object.entries(fixture.files ?? {})) write(product + file, body);
    const cssImport = filename.endsWith(".module.css")
      ? `import styles from "./${filename}"; console.log(styles)`
      : `import "./${filename}";`;
    write(product + "entry.ts", fixture.js ?? (fixture.css ? cssImport : "console.log('product')"));
    if (name === "symlink") {
      try {
        symlinkSync("../community-discord.svg", path.join(checkout, product + "link.svg"));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EPERM") ctx.skip("Symlinks unavailable");
        throw error;
      }
    }
    const result = build({
      root: studio,
      configFile: path.resolve(import.meta.dirname, "../vite.config.ts"),
      logLevel: "silent",
      resolve: {
        alias: [
          { find: "@/shell", replacement: path.join(checkout, motion + "shell") },
          { find: "open-design-ui", replacement: path.join(checkout, "packages/open-design-ui") },
        ],
      },
      build: { write: false },
    });
    if (fixture.target) {
      const target =
        Object.keys(shellFiles).find((file) => file.endsWith("/" + fixture.target)) ??
        product + fixture.target;
      const source =
        name === "outside-bridge"
          ? "studio/bridge.ts"
          : product +
            (name === "inlined-product-sheet"
              ? "nested.pcss"
              : name === "new-dir"
                ? "nested/entry.ts"
                : fixture.css
                  ? filename
                  : "entry.ts");
      await expect(result).rejects.toThrow(
        `${source} imports ${fixture.target.endsWith(".test.ts") ? "test-only module " : ""}${target}.`,
      );
    } else {
      await expect(result).resolves.toBeDefined();
    }
  },
);
