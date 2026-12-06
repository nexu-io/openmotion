import { createI18n } from "@opendesignai/shell-sdk/react";
import * as messages from "../../i18n/messages";

export const { I18nProvider, useI18n, languages, sourceMessage } = createI18n(messages);
export { useRouteDocumentTitle } from "@opendesignai/shell-sdk/react";
export type { Message, NonEnglishLocale } from "../../i18n/manifest";
export {
  ensureLocaleLoaded,
  isKnownMessage,
  isLocale,
  isLocaleLoaded,
  translate,
} from "../../i18n/messages";
export type { Locale, MessageValues, Translate } from "../../i18n/messages";
