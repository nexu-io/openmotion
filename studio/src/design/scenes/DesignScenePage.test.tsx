// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n/I18n';
import { DesignScenePage } from './DesignScenePage';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('DesignScenePage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({}));
  });

  afterEach(() => {
    act(() => { root.unmount(); });
    container.remove();
    vi.restoreAllMocks();
  });

  it('reaches the project list from the gallery category tabs', async () => {
    const scenes: string[] = [];
    await act(async () => {
      root.render(
        <I18nProvider>
          <DesignScenePage
            scene="prototype"
            onSelectDesignScene={scene => scenes.push(scene)}
            onOpenProject={() => {}}
            onExplore={() => {}}
            onOpenMcp={() => {}}
          />
        </I18nProvider>,
      );
    });

    const projects = Array.from(container.querySelectorAll('.om-design-scene-tabs button'))
      .find(button => button.textContent?.trim() === 'Projects');
    expect(projects).toBeTruthy();

    await act(async () => { projects!.click(); });

    expect(scenes).toEqual(['projects']);
  });
});
