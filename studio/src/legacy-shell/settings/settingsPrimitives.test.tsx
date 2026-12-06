import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { designSystemAsset, providerIcons } from "../../../../packages/design-system/index.js";
import { ProviderAvatar } from "./settingsPrimitives";

it("serves bundled model artwork for built-in providers", () => {
  const file = (providerIcons as Record<string, { file?: string }>).bytedance?.file;
  expect(file).toMatch(/^providers\/models\//);
  const markup = renderToStaticMarkup(
    <ProviderAvatar name="ByteDance" provider={{ id: "bytedance", custom: false }} />,
  );
  const src = /<img src="([^"]+)"/.exec(markup)?.[1];
  expect(src).toBeTruthy();
  expect(src).not.toBe(designSystemAsset(file!));
});
