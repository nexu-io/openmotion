// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { currentWorkspacePageHref } from '../motion/navigation/workspacePageRouting';
import { initializeWorkspaceHistory, registerWorkspaceHistoryBridge, workspaceHistoryIndex, workspaceHistorySession, workspaceHref, writeWorkspaceHistory } from '../motion/runtime/workspaceHistory';

afterEach(() => { vi.restoreAllMocks(); history.replaceState(null, '', '/'); });

it.each([
  ['/motion', '/motion?template=demo'],
  ['/motion/?embed=1#project/p1', '/motion?embed=1#project/p1'],
  ['/motion/explore', '/motion/explore'],
  ['/motion/explore?q=demo#section', '/motion/explore?q=demo#section'],
  ['/motion-extra', '/motion/motion-extra'],
])('resolves %s at the mounted base', (href, expected) => {
  history.replaceState(null, '', '/motion');
  const unregister = registerWorkspaceHistoryBridge({
    basename: '/motion',
    navigate: vi.fn(),
    getLocationState: () => null,
    getIndex: () => 0,
  });
  try {
    const target = href === '/motion' ? currentWorkspacePageHref({ template: 'demo' }) : href;
    expect(workspaceHref(target)).toBe(expected);
  } finally {
    unregister();
  }
});

it('retains history identity through editor hash writes and deduplicates the current destination', () => {
  history.replaceState({ integration: 'retained' }, '', '/mcp-setup?project=project#project/project');
  initializeWorkspaceHistory();
  const start = workspaceHistoryIndex();
  writeWorkspaceHistory('#project/project?v=1&t=8', true);
  expect(workspaceHistoryIndex()).toBe(start);
  expect(history.state.integration).toBe('retained');
  expect(location.pathname + location.search).toBe('/mcp-setup?project=project');
  const push = vi.spyOn(history, 'pushState');
  writeWorkspaceHistory(location.href);
  expect(push).not.toHaveBeenCalled();
  writeWorkspaceHistory('/settings/general?project=project#project/project?t=8');
  expect(workspaceHistoryIndex()).toBe(start! + 1);
  expect(push).toHaveBeenCalledOnce();
});

it('rejects cross-origin navigation before changing history', () => {
  const source = location.href;
  expect(() => writeWorkspaceHistory('https://example.com/')).toThrow('this origin');
  expect(location.href).toBe(source);
});

it('starts a copied or legacy URL with no product history', () => {
  history.replaceState({ openmotionHistoryIndex: 8, integration: true }, '', '/settings/about');
  initializeWorkspaceHistory();
  expect(workspaceHistorySession()).toBeTruthy();
  expect(workspaceHistoryIndex()).toBe(0);
  expect(history.state.integration).toBe(true);
});
