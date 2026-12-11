// Disposable migration demo only: local non-content preferences, never cloud
// upload or copying a browser profile.
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { BrowserWindow } from 'electron';

const locales = ['en', 'zh-CN', 'ja', 'ko', 'de', 'fr', 'ru', 'es', 'pt-BR', 'it', 'tr'] as const;
const themes = ['light', 'dark', 'system'] as const;
export type MigrationPreferences = { locale?: typeof locales[number]; theme?: typeof themes[number] };

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
export function validMigrationPreferences(v: unknown): v is MigrationPreferences {
  return isRecord(v) && Object.keys(v).every(key => key === 'locale' || key === 'theme') &&
    (!Object.hasOwn(v, 'locale') || locales.includes(v.locale as typeof locales[number])) &&
    (!Object.hasOwn(v, 'theme') || themes.includes(v.theme as typeof themes[number]));
}

export function parseMigrationPreferences(raw: string | undefined): MigrationPreferences | undefined {
  if (raw === undefined) return undefined;
  if (raw.length > 4096) throw new Error('Invalid local preference handoff.');
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('Invalid local preference handoff.'); }
  if (!validMigrationPreferences(value)) throw new Error('Invalid local preference handoff.');
  return value;
}

type PreferenceWindow = Pick<BrowserWindow, 'loadURL' | 'webContents'>;

// Only run in the already loaded, isolated Studio origin. The values are
// validated enums, never arbitrary script, old localStorage or session bytes.
export async function applyMigrationPreferences(
  win: PreferenceWindow, origin: string, profile: string, jobId: string, preferences: MigrationPreferences,
  assertLoaded: () => void = () => {},
): Promise<void> {
  if (!validMigrationPreferences(preferences)) throw new Error('Invalid local preference handoff.');
  const receipt = path.join(profile, 'migration-preferences-receipt.json');
  if (existsSync(receipt)) {
    const stat = lstatSync(receipt);
    if (!stat.isFile() || realpathSync(receipt) !== receipt || stat.size > 4096) throw new Error('Unsafe local preference receipt.');
    const prior: unknown = JSON.parse(readFileSync(receipt, 'utf8'));
    if (!isRecord(prior) || Object.keys(prior).sort().join(',') !== 'jobId,preferences,state' ||
      prior.jobId !== jobId || prior.state !== 'applied' || !validMigrationPreferences(prior.preferences) ||
      prior.preferences.locale !== preferences.locale || prior.preferences.theme !== preferences.theme) {
      throw new Error('Local preference receipt mismatch.');
    }
    // A later launch must not undo choices the user made after migrating.
    return;
  }
  if (new URL(win.webContents.getURL()).origin !== origin) throw new Error('Unexpected Studio origin.');
  const payload = JSON.stringify(preferences);
  const originLiteral = JSON.stringify(origin);
  const written = await win.webContents.executeJavaScript(`(() => {
    if (location.origin !== ${originLiteral} || window.top !== window.self) return false;
    const value = ${payload};
    if (value.locale !== undefined) localStorage.setItem('motion.studio.locale', value.locale);
    if (value.theme !== undefined) {
      let existing = {};
      try { const parsed = JSON.parse(localStorage.getItem('hf-studio-ui-preferences') || '{}');
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) existing = parsed;
      } catch {}
      localStorage.setItem('hf-studio-ui-preferences', JSON.stringify({ ...existing, theme: value.theme }));
    }
    return true;
  })()`);
  if (written !== true) throw new Error('Local preferences could not be applied.');
  // Reload while still hidden so the actual Studio boot and i18n code
  // consume the persisted choices, then verify both storage and rendered state.
  if (Object.keys(preferences).length) await win.loadURL(origin);
  if (new URL(win.webContents.getURL()).origin !== origin) throw new Error('Unexpected Studio preference reload origin.');
  assertLoaded();
  const verified = await win.webContents.executeJavaScript(`new Promise(resolve => {
    if (location.origin !== ${originLiteral} || window.top !== window.self) { resolve(false); return; }
    const value = ${payload};
    let observer, timer;
    const finish = success => { observer?.disconnect(); clearTimeout(timer); resolve(success); };
    const check = () => {
      try {
        const root = document.documentElement;
        const languageOk = value.locale === undefined || (localStorage.getItem('motion.studio.locale') === value.locale && root.lang === value.locale);
        const resolvedTheme = value.theme === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : value.theme;
        // Studio's boot contract sets data-theme=paper for light and removes
        // the attribute for dark; also verify its explicit preference token.
        const themeOk = value.theme === undefined || (JSON.parse(localStorage.getItem('hf-studio-ui-preferences') || '{}').theme === value.theme &&
          root.dataset.themePreference === value.theme &&
          (resolvedTheme === 'light' ? root.dataset.theme === 'paper' : root.dataset.theme === undefined));
        if (languageOk && themeOk) finish(true);
      } catch { finish(false); }
    };
    observer = new MutationObserver(check); observer.observe(document.documentElement, { attributes: true });
    timer = setTimeout(() => finish(false), 12000); check();
  })`);
  if (verified !== true) throw new Error('Local preference application was not verified.');
  const tmp = receipt + '.' + randomUUID() + '.tmp';
  writeFileSync(tmp, JSON.stringify({ jobId, state: 'applied', preferences }), { mode: 0o600, flag: 'wx' });
  renameSync(tmp, receipt);
}
