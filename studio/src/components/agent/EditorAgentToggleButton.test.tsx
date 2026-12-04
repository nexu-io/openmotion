// @vitest-environment jsdom
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isVideoStudioOnlyMode, setVideoStudioOnlyOverride } from '../../../../shared/product-profile';
import { useDockLayoutStore } from '../dock/dockLayoutStore';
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
    setVideoStudioOnlyOverride(null);
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    host.remove();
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

  it('activates & expands Agent panel when collapsed, and collapses it when showing', async () => {
    const activate = vi.fn();
    const setGroupCollapsed = vi.fn();
    useDockLayoutStore.setState({
      visiblePanels: new Set(['preview', 'timeline', 'design']),
      collapsedZones: ['right'],
      controller: {
        open: vi.fn(),
        activate,
        setTitle: vi.fn(),
        close: vi.fn(),
        setGroupVisible: vi.fn(),
        setGroupCollapsed,
        reset: vi.fn(),
      },
    });

    await act(async () => {
      root = createRoot(host);
      root.render(<EditorAgentToggleButton />);
    });

    const btn = host.querySelector<HTMLButtonElement>('button')!;
    expect(btn.textContent).toContain('Agent');
    expect(btn.getAttribute('aria-pressed')).toBe('false');

    await act(async () => btn.click());
    expect(activate).toHaveBeenCalledWith('agent');
    expect(setGroupCollapsed).toHaveBeenCalledWith('agent', false, true);

    await act(async () => {
      useDockLayoutStore.setState({
        visiblePanels: new Set(['preview', 'timeline', 'agent']),
        collapsedZones: [],
      });
    });

    expect(btn.getAttribute('aria-pressed')).toBe('true');
    await act(async () => btn.click());
    expect(setGroupCollapsed).toHaveBeenCalledWith('agent', true, true);
  });
});
