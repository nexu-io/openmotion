import type { DesktopUpdateState } from '../../shared/platform-host.ts';
import { compareSemver } from './updater.ts';

export function canInstallRequiredUpdate(state: DesktopUpdateState): boolean {
  return state.status === 'downloaded' && !!state.availableVersion && !!state.minRequiredVersion &&
    compareSemver(state.availableVersion, state.minRequiredVersion) >= 0;
}

export function shellGate(state: DesktopUpdateState, loginPending: boolean, zh: boolean, failed = false) {
  const buttons: Record<string, string> = {};
  if (!state.mandatory) {
    if (!loginPending) return null;
    buttons.cancel = zh ? '取消登录' : 'Cancel sign-in';
    return { title: zh ? '请在浏览器中完成登录' : 'Finish signing in in your browser', detail: '', buttons };
  }

  const title = zh ? `请更新至 ${state.minRequiredVersion} 或更高版本` : `Update to ${state.minRequiredVersion} or later`;
  let detail = zh ? '当前版本无法继续使用。' : 'This version is no longer supported.';
  if (canInstallRequiredUpdate(state)) {
    buttons.install = zh ? '重启并安装' : 'Restart and install';
    detail = zh ? '更新已下载。' : 'The update is ready.';
  } else if (state.status === 'checking') {
    detail = zh ? '正在检查更新…' : 'Checking for updates…';
  } else if (state.status === 'downloading' || state.status === 'available') {
    detail = (zh ? '正在下载更新… ' : 'Downloading update… ') + (state.progress == null ? '' : state.progress + '%');
  } else if (state.status !== 'unsupported') {
    buttons.retry = zh ? '检查更新' : 'Check for updates';
    if (state.status !== 'idle') detail = zh ? '未能获取所需版本，请重试或手动下载。' : 'Required update unavailable. Retry or download manually.';
  }
  if (failed) detail = zh ? '操作失败，请重试或手动下载。' : 'Update failed. Try again or download manually.';
  if (state.downloadUrl) buttons.download = zh ? '手动下载' : 'Download manually';
  buttons.quit = zh ? '退出' : 'Quit';
  return { title, detail, buttons };
}
