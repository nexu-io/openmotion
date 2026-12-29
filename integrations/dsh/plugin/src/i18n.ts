import en from "../locale/en.json";
import zh from "../locale/zh.json";
import zhHant from "../locale/zh-hant.json";
import ja from "../locale/ja.json";
import ko from "../locale/ko.json";
import es from "../locale/es.json";
import fr from "../locale/fr.json";
import de from "../locale/de.json";
import pt from "../locale/pt.json";
import ru from "../locale/ru.json";
import it from "../locale/it.json";

/** Namespace for the workspace UI dictionaries registered with DSH's locale service. */
export const UI_LOCALE_NAMESPACE = "openmotion-dsh";

/** DSH built-in language codes supported by the workspace UI. */
export const UI_LANGUAGES = [
  "en",
  "zh",
  "zh-hant",
  "ja",
  "ko",
  "es",
  "fr",
  "de",
  "pt",
  "ru",
  "it",
] as const;

export type UiLanguage = (typeof UI_LANGUAGES)[number];
export type UiDictionary = Record<string, string>;
export type UiVars = Record<string, string | number>;
export type UiT = (key: string, vars?: UiVars) => string;

/**
 * The locale/*.json files are the single source of truth for both plugin
 * metadata and workspace UI copy. DSH ignores extra top-level keys, and the
 * built client inlines the dictionaries through this import.
 */
export const UI_MESSAGES: Record<UiLanguage, UiDictionary> = {
  en: en.ui,
  zh: zh.ui,
  "zh-hant": zhHant.ui,
  ja: ja.ui,
  ko: ko.ui,
  es: es.ui,
  fr: fr.ui,
  de: de.ui,
  pt: pt.ui,
  ru: ru.ui,
  it: it.ui,
};

export const DEFAULT_UI_LANGUAGE: UiLanguage = "en";

function isUiLanguage(value: string): value is UiLanguage {
  return (UI_LANGUAGES as readonly string[]).includes(value);
}

/**
 * Resolve a BCP-47-ish tag to a supported UI language. Chinese variants are
 * checked first so zh-TW / zh-HK / zh-Hant all land on zh-hant instead of
 * falling back to Simplified Chinese via their base tag.
 */
export function normalizeUiLanguage(tag: string | null | undefined): UiLanguage | undefined {
  const value = String(tag || "").trim().toLowerCase().replace(/_/g, "-");
  if (!value) return undefined;
  if (/^zh-(hant|tw|hk|mo)(-|$)/.test(value)) return "zh-hant";
  if (isUiLanguage(value)) return value;
  const base = value.split("-")[0];
  return isUiLanguage(base) ? base : undefined;
}

/** Unknown host languages fall back to English. */
export function resolveUiLanguage(tag: string | null | undefined): UiLanguage {
  return normalizeUiLanguage(tag) || DEFAULT_UI_LANGUAGE;
}

export function interpolate(template: string, vars?: UiVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
  );
}

export function translateLanguage(
  language: UiLanguage,
  key: string,
  vars?: UiVars,
): string {
  const dictionary = UI_MESSAGES[language] || UI_MESSAGES[DEFAULT_UI_LANGUAGE];
  const template = dictionary[key] ?? UI_MESSAGES[DEFAULT_UI_LANGUAGE][key] ?? key;
  return interpolate(template, vars);
}

export function createTranslator(language: UiLanguage): UiT {
  return (key, vars) => translateLanguage(language, key, vars);
}

/** Placeholder names used in a message (for parity tests and linting). */
export function placeholdersOf(template: string): string[] {
  return [...String(template).matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
}
