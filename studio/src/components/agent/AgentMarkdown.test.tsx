// @vitest-environment jsdom
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentMarkdown } from './AgentMarkdown';
import { describeToolStep, formatStepDuration, formatToolPayload } from './agentToolFormat';

vi.mock('../../i18n/I18n', () => ({
  useI18n: () => ({
    t: (key: string) => key,
    locale: 'zh-CN',
  }),
}));

describe('AgentMarkdown', () => {
  let host: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    host.remove();
    vi.restoreAllMocks();
  });

  it('renders headings, bold, lists, inline code, tables, blockquotes, and fenced code blocks', async () => {
    const md = [
      '## 画面分析',
      '',
      '这是一张 **16:9 横幅** 图，调用了 `openmotion_get_project` 并保留 _斜体_ 与 ~~删除线~~。',
      '',
      '- **场景**：大棚内挂满红灯笼',
      '- [x] 已识别主视觉',
      '- [ ] 待生成分镜',
      '',
      '> 建议先做 3 秒开场推进。',
      '',
      '| 镜头 | 时长 |',
      '| --- | ---: |',
      '| 开场 | 3s |',
      '',
      '```ts',
      'const fps = 30;',
      '```',
    ].join('\n');

    await act(async () => {
      root = createRoot(host);
      root.render(<AgentMarkdown content={md} />);
    });

    expect(host.querySelector('h2')?.textContent).toBe('画面分析');
    expect(host.querySelector('strong')?.textContent).toBe('16:9 横幅');
    // snake_case identifier inside inline code stays intact
    expect(host.querySelector('.om-agent-md-inline-code')?.textContent).toBe('openmotion_get_project');
    expect(host.querySelector('em')?.textContent).toBe('斜体');
    expect(host.querySelector('del')?.textContent).toBe('删除线');
    expect(host.querySelectorAll('ul > li').length).toBe(3);
    expect(host.querySelectorAll('.om-agent-md-task-box[data-checked="true"]').length).toBe(1);
    expect(host.querySelector('blockquote')?.textContent).toContain('建议先做 3 秒开场推进');
    expect(host.querySelector('table thead th')?.textContent).toBe('镜头');
    expect(host.querySelector('table tbody td:last-child')?.textContent).toBe('3s');
    expect(host.querySelector('.om-agent-md-code-lang')?.textContent).toBe('ts');
    expect(host.querySelector('.om-agent-md-pre code')?.textContent).toBe('const fps = 30;');
  });

  it('keeps snake_case identifiers in prose intact and blocks unsafe javascript: links', async () => {
    const md =
      'Call openmotion_get_project or visit [docs](https://example.com/guide) and [bad](javascript:alert(1)).';

    await act(async () => {
      root = createRoot(host);
      root.render(<AgentMarkdown content={md} />);
    });

    expect(host.querySelector('em')).toBeNull();
    expect(host.textContent).toContain('openmotion_get_project');
    const links = host.querySelectorAll('a');
    expect(links.length).toBe(1);
    expect(links[0].getAttribute('href')).toBe('https://example.com/guide');
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
    expect(host.textContent).toContain('bad');
  });

  it('handles unclosed streaming fenced code blocks gracefully', async () => {
    await act(async () => {
      root = createRoot(host);
      root.render(<AgentMarkdown content={'```json\n{"fps": 30'} />);
    });

    expect(host.querySelector('.om-agent-md-code-lang')?.textContent).toBe('json');
    expect(host.querySelector('.om-agent-md-pre code')?.textContent).toBe('{"fps": 30');
  });
});

describe('agentToolFormat', () => {
  it('describes known MCP tools with human-friendly labels and compact targets', () => {
    const step = {
      callId: 'c1',
      name: 'read_mcp_resource',
      status: 'done' as const,
      inputPreview: '{"server":"openmotion","uri":"openmotion://workflow/director/actions"}',
      startedAt: 1000,
      finishedAt: 2450,
    };

    const zh = describeToolStep(step, 'zh-CN');
    expect(zh.label).toBe('读取工作流指南');
    expect(zh.target).toBe('director/actions');
    expect(zh.duration).toBe('1.5s');

    const en = describeToolStep(step, 'en');
    expect(en.label).toBe('Read guide');
    expect(en.target).toBe('director/actions');
  });

  it('unwraps nested MCP content/resource envelopes into readable JSON', () => {
    const nested = JSON.stringify({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            server: 'openmotion',
            uri: 'openmotion://workflow/director/craft',
            contents: [
              {
                uri: 'openmotion://workflow/director/craft',
                mimeType: 'application/json',
                text: JSON.stringify({ workflow: 'director', stage: 'craft' }),
              },
            ],
          }),
        },
      ],
    });

    const formatted = formatToolPayload(nested);
    expect(formatted).toContain('"workflow": "director"');
    expect(formatted).toContain('"stage": "craft"');
    expect(formatted).not.toContain('\\"workflow\\"');
  });

  it('cleans truncated MCP response previews instead of dumping escaped quote soup', () => {
    const truncated =
      '{"content":[{"type":"text","text":"{\\"projectId\\":\\"8b8a2c6f\\",\\"title\\":\\"Demo\\"…';
    const formatted = formatToolPayload(truncated);
    expect(formatted).toContain('"projectId":"8b8a2c6f"');
    expect(formatted).not.toContain('\\"projectId\\"');
  });

  it('formats durations cleanly', () => {
    expect(formatStepDuration(1000, 1250)).toBe('0.3s');
    expect(formatStepDuration(1000, 65000)).toBe('1m 4s');
    expect(formatStepDuration(1000, undefined)).toBeUndefined();
  });
});
