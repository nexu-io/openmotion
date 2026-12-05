import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { launchStudioChrome } from "./chrome-executable.mjs";

const server = await createServer({
  configFile: fileURLToPath(new URL("../../vite.config.ts", import.meta.url)),
  server: { host: "127.0.0.1", port: 0 },
});
let browser;
try {
  await server.listen();
  ({ browser } = await launchStudioChrome());
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const fixture = await server.transformIndexHtml(
    "/motion",
    `<!doctype html><html lang="en" data-theme="dark"><body>
    <div id="slot" style="height: 600px; width: 900px"></div>
    <script type="module">
      import { mount } from "/src/motion/App.tsx";
      window.motion = mount(document.querySelector("#slot"), {
        basePath: "/motion", locale: "en", bridge: {}, env: { mode: "web", features: {} },
      });
    </script></body></html>`,
  );
  const page = await browser.newPage();
  await page.setViewport({ width: 1100, height: 800 });
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== origin) return request.abort();
    if (request.isNavigationRequest() && url.pathname === "/motion") {
      return request.respond({ contentType: "text/html", body: fixture });
    }
    if (/^\/(?:api|auth|motion-api)(?:\/|$)/.test(url.pathname)) {
      return request.respond({ contentType: "application/json", status: 401, body: "{}" });
    }
    return request.continue();
  });

  await page.goto(`${origin}/motion?hostChrome=1`);
  await page.waitForSelector("#slot .om-application .motion-workspace");
  const layouts = await page.evaluate(() => {
    const slot = document.querySelector("#slot");
    const application = slot.querySelector(".om-application");
    const workspace = application.querySelector(".motion-workspace");
    return [600, 450].map((height) => {
      slot.style.height = `${height}px`;
      return [slot, application, workspace].map(
        (element) => element.getBoundingClientRect().height,
      );
    });
  });
  console.log("Host, application and workspace heights:", layouts);
  assert.deepEqual(
    layouts.map(([host, application]) => [host, application]),
    [
      [600, 600],
      [450, 450],
    ],
  );
  assert.ok(layouts[0][2] > layouts[1][2] && layouts[1][2] > 0);

  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  await page.waitForSelector('#slot > .om-root[data-theme="light"]');
  await page.evaluate(() => window.motion.unmount());
  assert.equal(await page.$("#slot > *"), null);
} finally {
  await browser?.close();
  await server.close();
}
