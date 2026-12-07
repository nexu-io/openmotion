// @vitest-environment jsdom
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isVideoStudioOnlyMode, setVideoStudioOnlyOverride } from '../../../../shared/product-profile';
import { AGENT_COLUMN_STORAGE_KEY, useAgentPanelStore } from './agentPanelStore';
import { EditorAgentToggleButton } from './EditorAgentToggleButton';

vi.mock('../../i18n/I18n', () => ({
  useI18n: () => ({ t: (key: string) => key, locale: 'en' }),
}));

describe('EditorAgentToggleButton & product profile', () => {
  let host: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    localStorage.clear();
    setVideoStudioOnlyOverride(null);
    useAgentPanelStore.setState({ columnOpen: false, columnWidth: 348 });
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    host.remove();
    localStorage.clear();
    setVideoStudioOnlyOverride(null);
    vi.restoreAllMocks();
  });

  it('supports runtime product profile override while keeping test default safe', () => {
    expect(isVideoStudioOnlyMode()).toBe(false);
    setVideoStudioOnlyOverride(true);
    expect(isVideoStudioOnlyMode()).toBe(true);
    setVideoStudioOnlyOverride(false);
    expect(isVideoStudioOnlyMode()).toBe(false);
  });

  it('toggles dedicated Agent column open and closed and persists state', async () => {
    await act(async () => {
      root = createRoot(host);
      root.render(<EditorAgentToggleButton />);
    });

    const btn = host.querySelector<HTMLButtonElement>('button')!;
    expect(btn.textContent).toContain('Agent');
    expect(btn.getAttribute('aria-pressed')).toBe('false');

    await act(async () => btn.click());
    expect(useAgentPanelStore.getState().columnOpen).toBe(true);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(JSON.parse(localStorage.getItem(AGENT_COLUMN_STORAGE_KEY) || '{}').open).toBe(true);

    await act(async () => btn.click());
    expect(useAgentPanelStore.getState().columnOpen).toBe(false);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(JSON.parse(localStorage.getItem(AGENT_COLUMN_STORAGE_KEY) || '{}').open).toBe(false);
  });
});
