// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"disableIframePageLoading":true}}
import { expect, it, vi } from "vitest";
import * as transport from "../legacy-shell/tracking/tracking";

it("reports interactions on a standalone template guide through the standalone host", async () => {
  const config = document.createElement("script");
  config.type = "application/json";
  config.id = "openmotion-guide-page";
  config.textContent = JSON.stringify({
    id: "launch-film",
    title: "Launch film",
    sourceUrl: "https://example.com/source",
    authored: false,
  });
  document.body.append(config);
  vi.stubGlobal("__OPENMOTION_GUIDE_ICONS__", {});
  const sent = vi.spyOn(transport, "trackMotion").mockResolvedValue("queued");

  await import("./templateGuide");
  const source = await vi.waitFor(() => {
    const link = document.querySelector<HTMLAnchorElement>('a[href="https://example.com/source"]');
    expect(link).not.toBeNull();
    return link!;
  });
  source.dispatchEvent(new MouseEvent("click", { cancelable: true }));

  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledExactlyOnceWith(
      "template_guide_interaction",
      expect.objectContaining({
        action: "source",
        page_name: "studio",
        template_id: "launch-film",
      }),
    ),
  );
});
