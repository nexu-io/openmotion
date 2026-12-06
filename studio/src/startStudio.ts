import { readLocale } from "./legacy-shell/i18n/localePreference";
import { importLocaleChunk } from "./motion/i18n/importLocaleChunk";
import { bindVitePreloadErrorReload, warmModule } from "./motion/runtime/chunkLoadRecovery";
import { isInitialExplore } from "./legacy-shell/runtime/initialExplore";
import { loadExplorePage } from "./motion/router/pageImports";

const unbindPreloadErrorReload = bindVitePreloadErrorReload(window, {
  reload: () => window.location.reload(),
});
import.meta.hot?.dispose(unbindPreloadErrorReload);

// Discover the shell, selected dictionary and confirmed landing route together.
// Mount still waits for localization; the page uses its normal Suspense boundary.
void import("./main");
const locale = readLocale();
if (locale !== "en") void importLocaleChunk(locale).catch(() => {});
if (isInitialExplore(location)) void warmModule(loadExplorePage);
