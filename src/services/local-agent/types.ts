import { execFile } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import { access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AgentStreamEvent,
  AgentWorkflowMode,
  LocalAgentEditorContext,
  LocalAgentProviderId,
  LocalAgentProviderStatus,
} from '../../../shared/local-agent-chat.ts';

const execFileAsync = promisify(execFile);

export interface LocalAgentMcpConnection {
  readonly mcpUrl: string;
  readonly bearerToken: string;
}

export interface LocalAgentImageAttachment {
  readonly projectPath: string;
  readonly localPath: string;
  readonly mimeType: string;
}

export interface LocalAgentAdapterRunInput {
  readonly runId: string;
  readonly prompt: string;
  readonly cwd: string;
  readonly mcp: LocalAgentMcpConnection;
  readonly cliSessionId?: string;
  readonly model?: string;
  readonly effort?: string;
  readonly imageFiles?: readonly LocalAgentImageAttachment[];
  readonly signal: AbortSignal;
  readonly timeoutMs: number;
  readonly onEvent: (event: AgentStreamEvent) => void;
}

export interface LocalAgentAdapterRunResult {
  readonly text: string;
  readonly thinking: string;
  readonly cliSessionId?: string;
  readonly aborted: boolean;
  readonly timedOut?: boolean;
}

export interface LocalAgentAdapter {
  readonly id: LocalAgentProviderId;
  readonly label: string;
  readonly bin: string;
  detect(): Promise<LocalAgentProviderStatus>;
  runTurn(input: LocalAgentAdapterRunInput): Promise<LocalAgentAdapterRunResult>;
}

const EXTRA_BIN_DIRS = [
  path.join(os.homedir(), '.local', 'bin'),
  '/opt/homebrew/bin',
  '/usr/local/bin',
  path.join(os.homedir(), '.npm-global', 'bin'),
];

export function buildAugmentedPath(basePath = process.env.PATH ?? ''): string {
  const parts = basePath.split(path.delimiter).filter(Boolean);
  for (const dir of EXTRA_BIN_DIRS) {
    if (!parts.includes(dir)) parts.push(dir);
  }
  return parts.join(path.delimiter);
}

export async function resolveCliBinary(bin: string): Promise<string | null> {
  const dirs = buildAugmentedPath().split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, bin);
    try {
      await access(candidate, fsConstants.X_OK);
      return candidate;
    } catch {
      // continue searching PATH
    }
  }
  return null;
}

export async function probeCliVersion(binPath: string): Promise<string | undefined> {
  const { stdout, stderr } = await execFileAsync(binPath, ['--version'], {
    timeout: 5000,
    env: { ...process.env, PATH: buildAugmentedPath() },
  });
  const firstLine = (stdout || stderr)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  return firstLine ? firstLine.slice(0, 120) : undefined;
}

export function truncatePreview(value: unknown, maxChars = 240): string | undefined {
  if (value === undefined || value === null) return undefined;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (!text) return undefined;
  const compact = text.replace(/\s+/g, ' ').trim();
  if (!compact) return undefined;
  return compact.length <= maxChars ? compact : `${compact.slice(0, maxChars - 1)}…`;
}

export function normalizeToolName(rawName: string): string {
  // Strip common MCP prefixes like `mcp__openmotion__` for cleaner UI display.
  return rawName.replace(/^mcp__openmotion__/i, '').replace(/^openmotion\//i, '');
}

const MODE_INSTRUCTIONS: Record<AgentWorkflowMode, string> = {
  auto: 'Choose the right OpenMotion workflow for the user intent (director for original video creation, edit/production for modifying the active project, template for browsing/adapting templates).',
  director:
    'Workflow mode: Director (original creative planning & storyboarding). Before coding a new video, read MCP resource `openmotion://workflow/director/start` and `openmotion://workflow/director/actions`, align on creative judgment and shot/action script, then build or update the project via OpenMotion MCP tools.',
  edit:
    'Workflow mode: Edit active project. Inspect the bound project first with `openmotion_get_project` and apply minimal, targeted updates via `openmotion_edit_project` (follow `openmotion://workflow/production/edit` when needed).',
  template:
    'Workflow mode: Template discovery & adaptation. Use `openmotion_list_templates` / `openmotion_get_template` (and follow `openmotion://workflow/template/start`) to recommend or adapt a template for the user brief.',
};

export interface EmbeddedPromptContext {
  readonly projectId: string;
  readonly projectTitle: string;
  readonly mode: AgentWorkflowMode;
  readonly isFirstTurnInThread: boolean;
  readonly editorContext?: LocalAgentEditorContext;
  readonly userPrompt: string;
}

export function buildEmbeddedAgentPrompt(ctx: EmbeddedPromptContext): string {
  const contextLines: string[] = [
    '[OpenMotion Studio Embedded Agent Context]',
    `- Active projectId: ${ctx.projectId}`,
    `- Active project title: ${ctx.projectTitle}`,
  ];

  if (ctx.editorContext?.compositionPath) {
    contextLines.push(`- Active composition: ${ctx.editorContext.compositionPath}`);
  }
  if (typeof ctx.editorContext?.currentTime === 'number' && Number.isFinite(ctx.editorContext.currentTime)) {
    contextLines.push(`- Playhead time: ${ctx.editorContext.currentTime.toFixed(2)}s`);
  }
  if (ctx.editorContext?.selectedElementIds && ctx.editorContext.selectedElementIds.length > 0) {
    contextLines.push(`- Selected elements: ${ctx.editorContext.selectedElementIds.slice(0, 10).join(', ')}`);
  }
  if (ctx.editorContext?.selectedSummary) {
    contextLines.push(`- Selection detail: ${ctx.editorContext.selectedSummary}`);
  }

  if (ctx.isFirstTurnInThread) {
    contextLines.push(
      '- You are running inside OpenMotion Studio right next to the live preview and timeline.',
      '- Always operate on projects through the connected `openmotion` MCP server tools; changes you save automatically refresh the user preview and timeline.',
      '- Whenever authored HTML scripts use GSAP (e.g. `gsap.timeline`, `gsap.fromTo`, `gsap.to`), include `<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>` (or local `assets/gsap.min.js` if present in the project) in `<head>` before your animation scripts.',
      '- Do not ask the user to copy commands or open another terminal; perform the edits directly via MCP and summarize what changed concisely.',
    );
  }

  contextLines.push(`- ${MODE_INSTRUCTIONS[ctx.mode]}`);

  return `${contextLines.join('\n')}\n\nUser request:\n${ctx.userPrompt.trim()}`;
}
