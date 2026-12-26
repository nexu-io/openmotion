import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  UI_LANGUAGES,
  UI_MESSAGES,
  normalizeUiLanguage,
  placeholdersOf,
  resolveUiLanguage,
  translateLanguage,
} from "../src/i18n";

const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const localeDir = join(pluginRoot, "locale");
const identicalBrandKeys = new Set([
  "home.version",
  "nav.studio",
  "studio.frameTitle",
  "editing.studioTitle",
  "embed.frameTitle",
]);

describe("workspace UI locale dictionaries", () => {
  it("ships one locale JSON per supported UI language and keeps UI copy in sync", () => {
    const files = readdirSync(localeDir).filter(name => name.endsWith(".json")).sort();
    expect(files).toEqual(UI_LANGUAGES.map(lang => lang + ".json").sort());
    for (const lang of UI_LANGUAGES) {
      const json = JSON.parse(readFileSync(join(localeDir, lang + ".json"), "utf8"));
      expect(json.meta.title).toBe("OpenMotion");
      expect(typeof json.meta.description).toBe("string");
      expect(json.meta.description.length).toBeGreaterThan(8);
      expect(json.ui).toEqual(UI_MESSAGES[lang]);
    }
  });

  it("has complete, non-empty keys with identical placeholders in every language", () => {
    const en = UI_MESSAGES.en;
    const keys = Object.keys(en).sort();
    expect(keys.length).toBeGreaterThan(120);
    for (const lang of UI_LANGUAGES) {
      const dict = UI_MESSAGES[lang];
      expect(Object.keys(dict).sort(), lang + " key set").toEqual(keys);
      for (const key of keys) {
        const value = dict[key];
        expect(typeof value, lang + ":" + key).toBe("string");
        expect(value.trim().length, lang + ":" + key).toBeGreaterThan(0);
        expect(placeholdersOf(value), lang + ":" + key).toEqual(placeholdersOf(en[key]));
      }
    }
  });

  it("actually translates every non-English key instead of leaving English residue", () => {
    const en = UI_MESSAGES.en;
    const banned = [
      "Manage projects",
      "Agent chat",
      "Could not load projects",
      "Delete permanently",
      "Create with agent",
      "Refresh templates",
      "A fresh start",
    ];
    for (const lang of UI_LANGUAGES) {
      if (lang === "en") continue;
      const dict = UI_MESSAGES[lang];
      const identical = Object.keys(en).filter(key => !identicalBrandKeys.has(key) && dict[key] === en[key]);
      expect(identical, lang + " values identical to English").toEqual([]);
      for (const phrase of banned) {
        expect(Object.values(dict), lang + " leaked " + phrase).not.toContain(phrase);
      }
    }
  });

  it("normalizes Chinese variants, regional tags and unknown languages", () => {
    expect(normalizeUiLanguage("zh-TW")).toBe("zh-hant");
    expect(normalizeUiLanguage("zh_HK")).toBe("zh-hant");
    expect(normalizeUiLanguage("zh_CN")).toBe("zh");
    expect(normalizeUiLanguage("de-DE")).toBe("de");
    expect(normalizeUiLanguage("fr-CA")).toBe("fr");
    expect(normalizeUiLanguage("pt-BR")).toBe("pt");
    expect(normalizeUiLanguage("hi")).toBeUndefined();
    expect(resolveUiLanguage("id-ID")).toBe("en");
    expect(resolveUiLanguage(undefined)).toBe("en");
  });

  it("interpolates named placeholders without touching unknown ones", () => {
    expect(translateLanguage("zh", "manager.selectedCount", { count: 3 })).toContain("3");
    expect(translateLanguage("zh", "manager.actionFailed", { reason: "boom" })).toContain("boom");
    expect(translateLanguage("en", "manager.selectedCount", { count: 2 })).toBe("2 selected");
    expect(translateLanguage("en", "embed.frameTitle", { page: "Templates" })).toBe("OpenMotion Templates");
  });
});
