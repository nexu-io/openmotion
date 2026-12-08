import type {
  AgentStreamEvent,
  LocalAgentBridgeStatus,
  LocalAgentProjectHistory,
  LocalAgentProviderId,
  LocalAgentTurnRequest,
  WorkBuddySignInStatus,
} from '../../../../shared/local-agent-chat';

const BASE = '/motion-api/local-agent';

async function workBuddySignInRequest(method: 'GET' | 'POST', suffix = ''): Promise<WorkBuddySignInStatus | null> {
  const response = await fetch(`${BASE}/workbuddy/sign-in${suffix}`, {
    method, credentials: 'same-origin', headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(await readErrorMessage(response));
  return response.json();
}

export const fetchWorkBuddySignIn = () => workBuddySignInRequest('GET');
export const startWorkBuddySignIn = () => workBuddySignInRequest('POST');
export const cancelWorkBuddySignIn = (id: string) => workBuddySignInRequest('POST', `/${encodeURIComponent(id)}/cancel`);

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: string; message?: string };
    if (typeof data.error === 'string' && data.error.trim()) return data.error.trim();
    if (typeof data.message === 'string' && data.message.trim()) return data.message.trim();
  } catch {
    // ignore non-JSON body
  }
  return `Request failed (${response.status})`;
}

export async function fetchLocalAgentStatus(forceRefresh = false): Promise<LocalAgentBridgeStatus> {
  const query = forceRefresh ? '?refresh=1' : '';
  const response = await fetch(`${BASE}/status${query}`, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }
  return (await response.json()) as LocalAgentBridgeStatus;
}

export async function fetchLocalAgentHistory(projectId: string): Promise<LocalAgentProjectHistory> {
  const response = await fetch(`${BASE}/projects/${encodeURIComponent(projectId)}/history`, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }
  return (await response.json()) as LocalAgentProjectHistory;
}

export async function resetLocalAgentThread(
  projectId: string,
  provider?: LocalAgentProviderId,
): Promise<{ projectId: string; threads: Partial<Record<LocalAgentProviderId, string>> }> {
  const query = provider ? `?provider=${encodeURIComponent(provider)}` : '';
  const response = await fetch(`${BASE}/projects/${encodeURIComponent(projectId)}/thread${query}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }
  return (await response.json()) as {
    projectId: string;
    threads: Partial<Record<LocalAgentProviderId, string>>;
  };
}

export async function abortLocalAgentRun(runId: string): Promise<boolean> {
  const response = await fetch(`${BASE}/runs/${encodeURIComponent(runId)}/abort`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) return false;
  const data = (await response.json().catch(() => null)) as { aborted?: boolean } | null;
  return Boolean(data?.aborted);
}

export async function streamLocalAgentTurn(
  projectId: string,
  request: LocalAgentTurnRequest,
  onEvent: (event: AgentStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(`${BASE}/projects/${encodeURIComponent(projectId)}/turns`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(request),
    signal,
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  if (!response.body) {
    throw new Error('Streaming response body is unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const flushBlock = (rawBlock: string) => {
    const lines = rawBlock.split(/\r?\n/);
    const dataLines: string[] = [];
    for (const line of lines) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) return;
    const rawJson = dataLines.join('\n');
    try {
      const parsed = JSON.parse(rawJson) as AgentStreamEvent;
      if (parsed && typeof parsed.type === 'string') {
        onEvent(parsed);
      }
    } catch {
      // ignore malformed SSE chunk
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sepIndex = buffer.indexOf('\n\n');
      while (sepIndex !== -1) {
        const block = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        flushBlock(block);
        sepIndex = buffer.indexOf('\n\n');
      }
    }
    if (buffer.trim()) {
      flushBlock(buffer);
    }
  } finally {
    reader.releaseLock();
  }
}
