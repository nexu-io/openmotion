// @vitest-environment happy-dom
import { storageKey } from "@opendesignai/contracts";
import { assertContract, checkProduct } from "@opendesignai/contracts/testing";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import manifest from "./open-design.json";
import { HOME_DRAFT_STORAGE_KEY, MOTION_STORAGE_MIGRATION_KEYS } from "./storageKeys";

afterEach(() => {
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

it("checks the hosted Motion platform contract", async () => {
  history.replaceState(null, "", "/motion");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ error: "Sign in required" }, { status: 401 })),
  );

  const draft = "Saved draft";
  const report = await checkProduct({
    manifest,
    load: () => import("./App"),
    host: {
      env: { features: { diskless: true } },
      state: { storage: { local: new Map([[HOME_DRAFT_STORAGE_KEY, draft]]) } },
    },
    settle: () => act(async () => {}),
    timeoutMs: 10_000,
    exercise: async ({ element, host }) => {
      const { motionLocalStorage } = await import("./storage");
      expect(motionLocalStorage.getItem(HOME_DRAFT_STORAGE_KEY)).toBe(draft);
      expect(host.state.storage.local.get(storageKey("motion", HOME_DRAFT_STORAGE_KEY))).toBe(
        draft,
      );
      await act(async () => host.emit("i18n@1", "localeChanged", { locale: "ja" }));
      expect(element.querySelector(".om-root")?.getAttribute("lang")).toBe("ja");
    },
  });
  const failed = ({ status, severity }: { status: string; severity: string }) =>
    status === "fail" && severity === "error";
  expect(report.checks.filter(failed)).toEqual([]);
  expect(
    report.runtimeChecks
      ?.filter(failed)
      .map(({ id, details }) => ({ id, details: details.toSorted() })),
  ).toEqual([
    { id: "globals.storage", details: ["localStorage.removeItem()", "localStorage.setItem()"] },
    {
      id: "unmount.releases-listeners",
      details: ["document: visibilitychange", "window: pagehide"],
    },
  ]);
  expect(() => assertContract(report)).toThrow("contract check for motion: FAILED");
}, 15_000);

it("declares Motion's mount entry and storage migration keys", () => {
  expect(manifest.od.app.mount.expose).toBe("./App");
  expect(manifest.od.storage.schemaVersion).toBe(1);
  const legacyKeys = (["local", "session"] as const).flatMap((area) => {
    const { static: keys, patterns } = MOTION_STORAGE_MIGRATION_KEYS[area];
    const prefixes = patterns.map((pattern) => {
      const prefix = pattern.match(/^\^((?:[A-Za-z0-9_:-]|\\\.)+:)/)?.[1];
      if (!prefix) throw new Error(`No literal storage prefix in ${pattern}`);
      return prefix.replaceAll("\\.", ".") + "*";
    });
    return [...new Set([...keys, ...prefixes])].map((key) => ({ key, legacy: key, area }));
  });
  expect(manifest.od.storage.legacyKeys).toEqual(legacyKeys);
});
