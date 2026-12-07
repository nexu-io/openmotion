import { IconButton } from 'open-design-ui/icon-button';
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n/I18n';
import { RemixIcon } from '../../icons/RemixIcons';

type TableAlign = 'left' | 'center' | 'right';

type MarkdownBlock =
  | { type: 'heading'; depth: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { type: 'code'; lang: string; code: string }
  | { type: 'blockquote'; blocks: MarkdownBlock[] }
  | { type: 'list'; ordered: boolean; start: number; items: MarkdownListItem[] }
  | { type: 'table'; headers: string[]; alignments: TableAlign[]; rows: string[][] }
  | { type: 'hr' }
  | { type: 'paragraph'; lines: string[] };

interface MarkdownListItem {
  text: string;
  checked?: boolean;
  children: MarkdownBlock[];
}

const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE_OPEN_RE = /^\s{0,3}(`{3,}|~{3,})([^\n]*)$/;
const HR_RE = /^\s{0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
const BLOCKQUOTE_RE = /^\s{0,3}>\s?(.*)$/;
const UL_ITEM_RE = /^(\s*)([-*+])\s+(.*)$/;
const OL_ITEM_RE = /^(\s*)(\d+)[.)]\s+(.*)$/;
const TASK_PREFIX_RE = /^\[([ xX])\]\s+(.*)$/;

function isSafeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  let inCode = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && i + 1 < trimmed.length && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseTableSeparator(line: string): TableAlign[] | null {
  if (!line.includes('|') && !line.trim().startsWith('-')) return null;
  const cells = splitTableRow(line);
  if (cells.length === 0) return null;
  const alignments: TableAlign[] = [];
  for (const cell of cells) {
    const trimmed = cell.trim();
    if (!/^:?-{3,}:?$/.test(trimmed)) return null;
    const left = trimmed.startsWith(':');
    const right = trimmed.endsWith(':');
    if (left && right) alignments.push('center');
    else if (right) alignments.push('right');
    else alignments.push('left');
  }
  return alignments;
}

function isTableStart(lines: readonly string[], index: number): boolean {
  if (index + 1 >= lines.length) return false;
  const headerLine = lines[index];
  const sepLine = lines[index + 1];
  if (!headerLine.includes('|')) return false;
  const alignments = parseTableSeparator(sepLine);
  if (!alignments) return false;
  const headers = splitTableRow(headerLine);
  return headers.length > 0 && headers.length === alignments.length;
}

function isBlockBoundary(lines: readonly string[], index: number): boolean {
  const line = lines[index];
  if (!line.trim()) return true;
  if (FENCE_OPEN_RE.test(line)) return true;
  if (HEADING_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (UL_ITEM_RE.test(line) || OL_ITEM_RE.test(line)) return true;
  if (isTableStart(lines, index)) return true;
  return false;
}

function parseList(
  lines: readonly string[],
  startIndex: number,
  baseIndent: number,
  ordered: boolean,
): { block: Extract<MarkdownBlock, { type: 'list' }>; nextIndex: number } {
  const items: MarkdownListItem[] = [];
  let i = startIndex;
  let listStart = 1;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // Check if the list continues after a single blank line at the same indentation.
      if (i + 1 < lines.length) {
        const nextLine = lines[i + 1];
        const nextMatch = ordered ? nextLine.match(OL_ITEM_RE) : nextLine.match(UL_ITEM_RE);
        if (nextMatch && nextMatch[1].length === baseIndent) {
          i += 1;
          continue;
        }
      }
      break;
    }

    const match = ordered ? line.match(OL_ITEM_RE) : line.match(UL_ITEM_RE);
    if (!match || match[1].length !== baseIndent) break;

    if (items.length === 0 && ordered) {
      listStart = Number.parseInt(match[2], 10) || 1;
    }

    let rawText = match[3];
    let checked: boolean | undefined;
    if (!ordered) {
      const taskMatch = rawText.match(TASK_PREFIX_RE);
      if (taskMatch) {
        checked = taskMatch[1].toLowerCase() === 'x';
        rawText = taskMatch[2];
      }
    }

    const itemLines: string[] = [rawText];
    const nestedLines: string[] = [];
    i += 1;

    while (i < lines.length) {
      const nextLine = lines[i];
      if (!nextLine.trim()) {
        if (i + 1 < lines.length) {
          const afterBlank = lines[i + 1];
          const afterIndent = afterBlank.match(/^(\s*)/)?.[1].length ?? 0;
          if (afterIndent > baseIndent) {
            nestedLines.push('');
            i += 1;
            continue;
          }
        }
        break;
      }

      const indent = nextLine.match(/^(\s*)/)?.[1].length ?? 0;
      const ulMatch = nextLine.match(UL_ITEM_RE);
      const olMatch = nextLine.match(OL_ITEM_RE);
      if ((ulMatch && ulMatch[1].length <= baseIndent) || (olMatch && olMatch[1].length <= baseIndent)) {
        break;
      }

      if (indent > baseIndent) {
        if (ulMatch || olMatch || nestedLines.length > 0 || FENCE_OPEN_RE.test(nextLine.trimStart())) {
          const stripLen = Math.min(indent, baseIndent + 2);
          nestedLines.push(nextLine.slice(stripLen));
        } else {
          itemLines.push(nextLine.trim());
        }
        i += 1;
        continue;
      }

      if (isBlockBoundary(lines, i)) break;
      itemLines.push(nextLine.trim());
      i += 1;
    }

    items.push({
      text: itemLines.join('\n'),
      ...(checked !== undefined ? { checked } : {}),
      children: nestedLines.length > 0 ? parseBlocks(nestedLines) : [],
    });
  }

  return {
    block: { type: 'list', ordered, start: listStart, items },
    nextIndex: i,
  };
}

function parseBlocks(lines: readonly string[]): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block (supports unclosed fences during streaming)
    const fenceMatch = line.match(FENCE_OPEN_RE);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      const markerChar = marker[0];
      const lang = fenceMatch[2].trim().split(/\s+/)[0] ?? '';
      const closeRe = new RegExp(`^\\s{0,3}${markerChar}{${marker.length},}\\s*$`);
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
      continue;
    }

    // Heading
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        depth: Math.min(6, headingMatch[1].length) as 1 | 2 | 3 | 4 | 5 | 6,
        text: headingMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Blockquote
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const m = lines[i].match(BLOCKQUOTE_RE);
        if (!m) break;
        quoteLines.push(m[1]);
        i += 1;
      }
      blocks.push({ type: 'blockquote', blocks: parseBlocks(quoteLines) });
      continue;
    }

    // GFM Table
    if (isTableStart(lines, i)) {
      const headers = splitTableRow(lines[i]);
      const alignments = parseTableSeparator(lines[i + 1]) ?? headers.map(() => 'left' as const);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowLine = lines[i];
        if (!rowLine.trim() || !rowLine.includes('|')) break;
        if (FENCE_OPEN_RE.test(rowLine) || HEADING_RE.test(rowLine)) break;
        const cells = splitTableRow(rowLine);
        while (cells.length < headers.length) cells.push('');
        rows.push(cells.slice(0, headers.length));
        i += 1;
      }
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    // Lists
    const ulMatch = line.match(UL_ITEM_RE);
    if (ulMatch) {
      const parsed = parseList(lines, i, ulMatch[1].length, false);
      blocks.push(parsed.block);
      i = parsed.nextIndex;
      continue;
    }

    const olMatch = line.match(OL_ITEM_RE);
    if (olMatch) {
      const parsed = parseList(lines, i, olMatch[1].length, true);
      blocks.push(parsed.block);
      i = parsed.nextIndex;
      continue;
    }

    // Paragraph
    const paragraphLines: string[] = [line];
    i += 1;
    while (i < lines.length && !isBlockBoundary(lines, i)) {
      paragraphLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: 'paragraph', lines: paragraphLines });
  }

  return blocks;
}

function findMatchingDelimiter(text: string, start: number, delimiter: string): number {
  let idx = start;
  while (idx < text.length) {
    const found = text.indexOf(delimiter, idx);
    if (found === -1) return -1;
    if (found > 0 && text[found - 1] === '\\') {
      idx = found + 1;
      continue;
    }
    return found;
  }
  return -1;
}

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9_]/.test(ch));
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let buffer = '';
  let keyCounter = 0;

  const flushBuffer = () => {
    if (buffer) {
      nodes.push(buffer);
      buffer = '';
    }
  };

  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    // Hard/soft line break inside multi-line inline content
    if (ch === '\n') {
      flushBuffer();
      nodes.push(<br key={`${keyPrefix}-br-${keyCounter++}`} />);
      i += 1;
      continue;
    }

    // Backslash escape for ASCII punctuation
    if (ch === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!~|>]/.test(text[i + 1])) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }

    // Inline code (`code` or ``code``)
    if (ch === '`') {
      let tickCount = 1;
      while (i + tickCount < text.length && text[i + tickCount] === '`') tickCount += 1;
      const delimiter = '`'.repeat(tickCount);
      const closeIdx = text.indexOf(delimiter, i + tickCount);
      if (closeIdx !== -1) {
        flushBuffer();
        let codeText = text.slice(i + tickCount, closeIdx);
        if (codeText.length >= 2 && codeText.startsWith(' ') && codeText.endsWith(' ') && codeText.trim()) {
          codeText = codeText.slice(1, -1);
        }
        nodes.push(
          <code key={`${keyPrefix}-code-${keyCounter++}`} className="om-agent-md-inline-code">
            {codeText}
          </code>,
        );
        i = closeIdx + tickCount;
        continue;
      }
    }

    // Markdown link: [label](url)
    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        let depth = 1;
        let cursor = closeBracket + 2;
        while (cursor < text.length && depth > 0) {
          if (text[cursor] === '(') depth += 1;
          else if (text[cursor] === ')') depth -= 1;
          cursor += 1;
        }
        if (depth === 0) {
          const label = text.slice(i + 1, closeBracket);
          const rawUrl = text.slice(closeBracket + 2, cursor - 1).trim();
          const urlPart = rawUrl.split(/\s+/)[0] ?? '';
          const safeHref = isSafeHref(urlPart);
          flushBuffer();
          const linkKey = `${keyPrefix}-a-${keyCounter++}`;
          if (safeHref) {
            nodes.push(
              <a
                key={linkKey}
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="om-agent-md-link"
              >
                {renderInline(label, linkKey)}
              </a>,
            );
          } else {
            nodes.push(<Fragment key={linkKey}>{renderInline(label, linkKey)}</Fragment>);
          }
          i = cursor;
          continue;
        }
      }
    }

    // Bare HTTP(S) autolink
    if ((ch === 'h' || ch === 'H') && /^https?:\/\/[^\s<>]+/i.test(text.slice(i))) {
      const match = text.slice(i).match(/^https?:\/\/[^\s<>]+/i);
      if (match) {
        let rawUrl = match[0];
        while (/[.,;:!?'"」』】）)\]]$/.test(rawUrl)) {
          if (rawUrl.endsWith(')') && (rawUrl.match(/\(/g)?.length ?? 0) >= (rawUrl.match(/\)/g)?.length ?? 0)) {
            break;
          }
          rawUrl = rawUrl.slice(0, -1);
        }
        const safeHref = isSafeHref(rawUrl);
        if (safeHref) {
          flushBuffer();
          nodes.push(
            <a
              key={`${keyPrefix}-url-${keyCounter++}`}
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="om-agent-md-link"
            >
              {rawUrl}
            </a>,
          );
          i += rawUrl.length;
          continue;
        }
      }
    }

    // Strikethrough: ~~text~~
    if (ch === '~' && text[i + 1] === '~') {
      const closeIdx = findMatchingDelimiter(text, i + 2, '~~');
      if (closeIdx > i + 2) {
        flushBuffer();
        const delKey = `${keyPrefix}-del-${keyCounter++}`;
        nodes.push(<del key={delKey}>{renderInline(text.slice(i + 2, closeIdx), delKey)}</del>);
        i = closeIdx + 2;
        continue;
      }
    }

    // Bold + italic: ***text***
    if (ch === '*' && text[i + 1] === '*' && text[i + 2] === '*') {
      const closeIdx = findMatchingDelimiter(text, i + 3, '***');
      if (closeIdx > i + 3) {
        flushBuffer();
        const biKey = `${keyPrefix}-bi-${keyCounter++}`;
        nodes.push(
          <strong key={biKey}>
            <em>{renderInline(text.slice(i + 3, closeIdx), biKey)}</em>
          </strong>,
        );
        i = closeIdx + 3;
        continue;
      }
    }

    // Bold: **text** or __text__ (word-boundary guarded for underscore)
    if ((ch === '*' && text[i + 1] === '*') || (ch === '_' && text[i + 1] === '_' && !isWordChar(text[i - 1]))) {
      const delim = ch === '*' ? '**' : '__';
      const closeIdx = findMatchingDelimiter(text, i + 2, delim);
      if (
        closeIdx > i + 2 &&
        (ch === '*' || !isWordChar(text[closeIdx + 2])) &&
        text[i + 2] !== ' ' &&
        text[closeIdx - 1] !== ' '
      ) {
        flushBuffer();
        const strongKey = `${keyPrefix}-b-${keyCounter++}`;
        nodes.push(<strong key={strongKey}>{renderInline(text.slice(i + 2, closeIdx), strongKey)}</strong>);
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic: *text* or _text_ (word-boundary guarded so snake_case identifiers stay intact)
    if (
      (ch === '*' && text[i + 1] !== '*' && text[i + 1] !== ' ') ||
      (ch === '_' && text[i + 1] !== '_' && text[i + 1] !== ' ' && !isWordChar(text[i - 1]))
    ) {
      const closeIdx = findMatchingDelimiter(text, i + 1, ch);
      if (
        closeIdx > i + 1 &&
        text[closeIdx - 1] !== ' ' &&
        (ch === '*' || !isWordChar(text[closeIdx + 1]))
      ) {
        flushBuffer();
        const emKey = `${keyPrefix}-em-${keyCounter++}`;
        nodes.push(<em key={emKey}>{renderInline(text.slice(i + 1, closeIdx), emKey)}</em>);
        i = closeIdx + 1;
        continue;
      }
    }

    buffer += ch;
    i += 1;
  }

  flushBuffer();
  return nodes;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const { locale } = useI18n();
  const isZh = locale.toLowerCase().startsWith('zh');
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }, [code]);

  const copyLabel = copied ? (isZh ? '已复制' : 'Copied') : isZh ? '复制代码' : 'Copy code';

  return (
    <div className="om-agent-md-code-wrap">
      <div className="om-agent-md-code-header">
        <span className="om-agent-md-code-lang">{lang || 'code'}</span>
        <IconButton
          type="button"
          size="sm"
          variant="plain"
          className="om-agent-md-code-copy"
          aria-label={copyLabel}
          title={copyLabel}
          icon={<RemixIcon name={copied ? 'check-line' : 'file-copy-line'} size={12} />}
          onClick={() => void handleCopy()}
        />
      </div>
      <pre className="om-agent-md-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderBlocks(blocks: readonly MarkdownBlock[], keyPrefix: string): ReactNode[] {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (block.type) {
      case 'heading': {
        const children = renderInline(block.text, key);
        if (block.depth === 1) return <h1 key={key} className="om-agent-md-h1">{children}</h1>;
        if (block.depth === 2) return <h2 key={key} className="om-agent-md-h2">{children}</h2>;
        if (block.depth === 3) return <h3 key={key} className="om-agent-md-h3">{children}</h3>;
        if (block.depth === 4) return <h4 key={key} className="om-agent-md-h4">{children}</h4>;
        if (block.depth === 5) return <h5 key={key} className="om-agent-md-h5">{children}</h5>;
        return <h6 key={key} className="om-agent-md-h6">{children}</h6>;
      }

      case 'code':
        return <CodeBlock key={key} lang={block.lang} code={block.code} />;

      case 'hr':
        return <hr key={key} className="om-agent-md-hr" />;

      case 'blockquote':
        return (
          <blockquote key={key} className="om-agent-md-quote">
            {renderBlocks(block.blocks, `${key}-q`)}
          </blockquote>
        );

      case 'list': {
        const ListTag = block.ordered ? 'ol' : 'ul';
        return (
          <ListTag
            key={key}
            className="om-agent-md-list"
            start={block.ordered && block.start !== 1 ? block.start : undefined}
          >
            {block.items.map((item, itemIdx) => {
              const itemKey = `${key}-li-${itemIdx}`;
              return (
                <li
                  key={itemKey}
                  className={item.checked !== undefined ? 'om-agent-md-task-item' : undefined}
                >
                  {item.checked !== undefined && (
                    <span
                      className="om-agent-md-task-box"
                      data-checked={item.checked}
                      aria-hidden="true"
                    >
                      {item.checked && <RemixIcon name="check-line" size={10} />}
                    </span>
                  )}
                  <span className="om-agent-md-li-body">
                    {renderInline(item.text, itemKey)}
                    {item.children.length > 0 && renderBlocks(item.children, `${itemKey}-sub`)}
                  </span>
                </li>
              );
            })}
          </ListTag>
        );
      }

      case 'table':
        return (
          <div key={key} className="om-agent-md-table-wrap">
            <table className="om-agent-md-table">
              <thead>
                <tr>
                  {block.headers.map((header, colIdx) => (
                    <th key={`${key}-th-${colIdx}`} style={{ textAlign: block.alignments[colIdx] }}>
                      {renderInline(header, `${key}-th-${colIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIdx) => (
                  <tr key={`${key}-tr-${rowIdx}`}>
                    {row.map((cell, colIdx) => (
                      <td key={`${key}-td-${rowIdx}-${colIdx}`} style={{ textAlign: block.alignments[colIdx] }}>
                        {renderInline(cell, `${key}-td-${rowIdx}-${colIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case 'paragraph':
        return (
          <p key={key} className="om-agent-md-p">
            {renderInline(block.lines.join('\n'), key)}
          </p>
        );
    }
  });
}

export interface AgentMarkdownProps {
  readonly content: string;
  readonly compact?: boolean;
}

export const AgentMarkdown = memo(function AgentMarkdown({ content, compact = false }: AgentMarkdownProps) {
  const blocks = useMemo(() => {
    const normalized = content.replace(/\r\n?/g, '\n');
    return parseBlocks(normalized.split('\n'));
  }, [content]);

  return (
    <div className="om-agent-md" data-compact={compact || undefined}>
      {renderBlocks(blocks, 'md')}
    </div>
  );
});
