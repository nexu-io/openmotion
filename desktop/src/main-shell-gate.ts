import { type BrowserWindow, WebContentsView } from 'electron';
import type { DesktopUpdaterController } from './updater.ts';
import type { DesktopAuthHandoffManager } from './auth-handoff.ts';
import { shellGate } from './shell-gate.ts';

type GateOptions = {
  file: string;
  zh: boolean;
  theme: string;
  updater: DesktopUpdaterController;
  auth: DesktopAuthHandoffManager;
  cancel: () => void;
  install: () => Promise<{ ok: boolean }>;
  download: (url: string) => Promise<{ ok: boolean }>;
  quit: () => void;
};

// Only this local, preload-free view handles actions. Studio has no update IPC.
export function attachShellGate(win: BrowserWindow, opts: GateOptions): void {
  let view: WebContentsView | undefined;
  let failed = false;
  let loaded = false;
  let installing = false;
  const model = () => shellGate(opts.updater.getState(), opts.auth.getState().status === 'pending', opts.zh, failed);
  const resize = () => {
    const [width, height] = win.getContentSize();
    view?.setBounds({ x: 0, y: 0, width, height });
  };
  function remove() {
    const current = view;
    view = undefined;
    loaded = false;
    if (!current) return;
    if (!win.isDestroyed()) win.contentView.removeChildView(current);
    if (!current.webContents.isDestroyed()) current.webContents.close();
  }
  async function act(url: string) {
    const state = opts.updater.getState();
    const action = Object.keys(model()?.buttons ?? {}).find(key => url === 'https://shell.invalid/' + key);
    if (!action) return;
    failed = false;
    if (action === 'quit') return opts.quit();
    if (action === 'cancel') return opts.cancel();
    if (action === 'retry') return void opts.updater.checkForUpdates();
    try {
      if (action === 'download' && state.downloadUrl) failed = !(await opts.download(state.downloadUrl)).ok;
      if (action === 'install' && !installing) {
        installing = true;
        failed = !(await opts.install()).ok;
        installing = !failed;
      }
    } catch {
      installing = false;
      failed = true;
    }
    if (failed && view) refresh();
  }
  function refresh() {
    const next = model();
    if (!next) {
      failed = false;
      if (view) {
        remove();
        win.webContents.focus();
      }
      return;
    }
    if (!view) {
      const current = new WebContentsView({
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
      });
      view = current;
      const contents = current.webContents;
      const unavailable = () => {
        if (view !== current) return;
        if (opts.updater.getState().mandatory) opts.quit();
        else opts.cancel();
      };
      contents.setWindowOpenHandler(() => ({ action: 'deny' }));
      contents.on('will-navigate', event => {
        event.preventDefault();
        if (current === view) void act(event.url);
      });
      contents.on('render-process-gone', unavailable);
      win.contentView.addChildView(current);
      resize();
      void contents.loadFile(opts.file).then(() => {
        if (view !== current) return;
        loaded = true;
        contents.focus();
        refresh();
      }).catch(unavailable);
      return;
    }
    const contents = view.webContents;
    if (!loaded) return;
    const data = JSON.stringify({ ...next, theme: opts.theme, lang: opts.zh ? 'zh' : 'en' });
    void contents.executeJavaScript(`(() => {
      const {title, detail, buttons, theme, lang} = ${data};
      document.documentElement.dataset.theme = theme;
      document.documentElement.lang = lang;
      document.querySelector('h1').textContent = title;
      document.querySelector('p').textContent = detail;
      const nav = document.querySelector('nav');
      if (nav.dataset.keys === JSON.stringify(buttons)) return;
      nav.dataset.keys = JSON.stringify(buttons);
      nav.replaceChildren(...Object.entries(buttons).map(([key, label], i) => {
        const a = document.createElement('a');
        a.href = 'https://shell.invalid/' + key;
        a.className = i ? 'ui-button' : 'ui-button ui-button--primary';
        a.textContent = label;
        return a;
      }));
    })()`).catch(() => {
      if (view?.webContents === contents) {
        if (opts.updater.getState().mandatory) opts.quit();
        else opts.cancel();
      }
    });
  }
  const stopUpdates = opts.updater.subscribe(state => {
    if (state.status === 'error') installing = false;
    refresh();
  });
  const stopLogin = opts.auth.subscribe(refresh);
  win.on('resize', resize);
  win.webContents.on('before-input-event', event => {
    if (view) event.preventDefault();
  });
  win.once('closed', () => {
    stopUpdates();
    stopLogin();
    win.off('resize', resize);
    remove();
  });
  refresh();
}
