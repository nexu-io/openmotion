import { randomUUID } from 'node:crypto';
import type { WorkBuddySignInStatus } from '../../../shared/local-agent-chat.ts';
import { CloudError } from '../../contracts/errors.ts';
import { beginWorkBuddySignIn, saveWorkBuddyCredentials, workBuddyAuthFile } from './workbuddy-auth.ts';

interface SignInSession {
  readonly owner: string;
  view: WorkBuddySignInStatus;
  readonly controller: AbortController;
  saving: boolean;
  finished?: Promise<void>;
}

/** One host account, with an initiating-user-bound, bounded browser sign-in. */
export class WorkBuddySignInService {
  private session: SignInSession | null = null;
  private starting: { owner: string; promise: Promise<WorkBuddySignInStatus> } | null = null;
  private readonly begin: typeof beginWorkBuddySignIn;
  private readonly save: typeof saveWorkBuddyCredentials;
  private readonly file: string;
  private readonly now: () => number;

  constructor(options: {
    begin?: typeof beginWorkBuddySignIn;
    save?: typeof saveWorkBuddyCredentials;
    file?: string;
    now?: () => number;
  } = {}) {
    this.begin = options.begin ?? beginWorkBuddySignIn;
    this.save = options.save ?? saveWorkBuddyCredentials;
    this.file = options.file ?? workBuddyAuthFile();
    this.now = options.now ?? Date.now;
  }

  current(owner: string): WorkBuddySignInStatus | null {
    const session = this.session;
    if (!session || session.owner !== owner) return null;
    if (session.view.status === 'pending' && !session.saving && session.view.expiresAt <= this.now()) {
      this.setStatus(session, 'expired');
      session.controller.abort();
    }
    return { ...session.view };
  }

  private setStatus(session: SignInSession, status: WorkBuddySignInStatus['status']) {
    session.view = { ...session.view, status };
  }

  async start(owner: string): Promise<WorkBuddySignInStatus> {
    if (this.starting) {
      if (this.starting.owner !== owner) throw this.busy();
      return this.starting.promise;
    }
    if (this.session) {
      this.current(this.session.owner);
      if (this.session.view.status === 'pending') {
        if (this.session.owner !== owner) throw this.busy();
        return { ...this.session.view };
      }
    }
    const promise = this.open(owner);
    this.starting = { owner, promise };
    try { return await promise; }
    finally { this.starting = null; }
  }

  private busy() {
    return new CloudError('REQUEST_ID_CONFLICT', 'Another WorkBuddy sign-in is in progress.', { status: 409, applied: false });
  }

  private async open(owner: string): Promise<WorkBuddySignInStatus> {
    let flow: Awaited<ReturnType<typeof beginWorkBuddySignIn>>;
    try { flow = await this.begin(); }
    catch {
      throw new CloudError('SERVICE_UNAVAILABLE', 'Could not open WorkBuddy sign-in. Try again.', { status: 502, applied: false });
    }
    const session: SignInSession = {
      owner,
      view: { id: randomUUID(), status: 'pending', url: flow.url, expiresAt: flow.expiresAt },
      controller: new AbortController(),
      saving: false,
    };
    this.session = session;
    const timer = setTimeout(() => {
      if (session.view.status !== 'pending' || session.saving) return;
      this.setStatus(session, 'expired');
      session.controller.abort();
    }, Math.max(0, session.view.expiresAt - this.now()));
    timer.unref();
    session.finished = (async () => {
      try {
        const credentials = await flow.complete(session.controller.signal);
        if (session.controller.signal.aborted || this.current(owner)?.id !== session.view.id || session.view.status !== 'pending') return;
        session.saving = true;
        await this.save(this.file, credentials);
        this.setStatus(session, 'connected');
      } catch {
        if (session.view.status === 'pending') this.setStatus(session, this.now() >= session.view.expiresAt ? 'expired' : 'failed');
      } finally {
        clearTimeout(timer);
      }
    })();
    return { ...session.view };
  }

  async cancel(owner: string, id: string): Promise<WorkBuddySignInStatus> {
    const view = this.current(owner);
    if (!view || view.id !== id) throw new CloudError('NOT_FOUND', 'WorkBuddy sign-in was not found.', { status: 404, applied: false });
    const session = this.session!;
    // A credential write already in progress must finish before reporting its result.
    if (session.saving) await session.finished;
    else if (session.view.status === 'pending') {
      this.setStatus(session, 'cancelled');
      session.controller.abort();
    }
    return { ...session.view };
  }
}
