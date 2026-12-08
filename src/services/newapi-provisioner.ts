import { and, eq } from 'drizzle-orm';
import { readCappedText, type Fetcher } from '../../gateway/network.ts';
import type { Database } from '../db/client.ts';
import { asInsert } from '../db/helpers.ts';
import {
  workspaceGatewayCredentials,
  type WorkspaceGatewayCredentialStatus,
} from '../db/schema/gateway-credentials.ts';
import type { AppConfig } from '../infra/config.ts';
import type { Logger } from '../infra/logger.ts';
import {
  decryptSecret,
  encryptSecret,
  maskSecretPrefix,
  parseEncryptionKeyRing,
  type SecretKeyRing,
} from '../infra/secret-box.ts';
import { GatewayError, type GatewayCallContext } from './model-gateway.ts';

const PROVIDER_NEWAPI = 'newapi';
const MAX_PROVISION_JSON_BYTES = 2 * 1024 * 1024;
const DEFAULT_PROVISION_TIMEOUT_MS = 15_000;

export interface WorkspaceGatewayCredentialRecord {
  readonly workspaceId: string;
  readonly provider: string;
  readonly gatewayOrigin: string;
  readonly externalUserId: number;
  readonly externalUsername: string;
  readonly externalTokenId: number;
  readonly tokenPrefix: string;
  readonly keyCiphertext: string;
  readonly keyVersion: number;
  readonly status: WorkspaceGatewayCredentialStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface InsertWorkspaceGatewayCredentialInput {
  readonly workspaceId: string;
  readonly provider: string;
  readonly gatewayOrigin: string;
  readonly externalUserId: number;
  readonly externalUsername: string;
  readonly externalTokenId: number;
  readonly tokenPrefix: string;
  readonly keyCiphertext: string;
  readonly keyVersion: number;
}

export interface WorkspaceGatewayCredentialStore {
  findActive(
    workspaceId: string,
    provider: string,
    gatewayOrigin: string,
  ): Promise<WorkspaceGatewayCredentialRecord | null>;
  insertIfAbsent(input: InsertWorkspaceGatewayCredentialInput): Promise<boolean>;
}

export function createPgWorkspaceGatewayCredentialStore(
  db: Database,
): WorkspaceGatewayCredentialStore {
  return {
    async findActive(workspaceId, provider, gatewayOrigin) {
      const rows = await db
        .select()
        .from(workspaceGatewayCredentials)
        .where(
          and(
            eq(workspaceGatewayCredentials.workspaceId, workspaceId),
            eq(workspaceGatewayCredentials.provider, provider),
            eq(workspaceGatewayCredentials.gatewayOrigin, gatewayOrigin),
            eq(workspaceGatewayCredentials.status, 'active'),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    async insertIfAbsent(input) {
      const inserted = await db
        .insert(workspaceGatewayCredentials)
        .values(
          asInsert(workspaceGatewayCredentials, {
            workspaceId: input.workspaceId,
            provider: input.provider,
            gatewayOrigin: input.gatewayOrigin,
            externalUserId: input.externalUserId,
            externalUsername: input.externalUsername,
            externalTokenId: input.externalTokenId,
            tokenPrefix: input.tokenPrefix,
            keyCiphertext: input.keyCiphertext,
            keyVersion: input.keyVersion,
            status: 'active',
          }),
        )
        .onConflictDoNothing({
          target: [workspaceGatewayCredentials.workspaceId, workspaceGatewayCredentials.provider],
        })
        .returning({ workspaceId: workspaceGatewayCredentials.workspaceId });
      return inserted.length > 0;
    },
  };
}

export class InMemoryWorkspaceGatewayCredentialStore implements WorkspaceGatewayCredentialStore {
  private readonly rows = new Map<string, WorkspaceGatewayCredentialRecord>();

  private rowKey(workspaceId: string, provider: string): string {
    return `${workspaceId}:${provider}`;
  }

  async findActive(
    workspaceId: string,
    provider: string,
    gatewayOrigin: string,
  ): Promise<WorkspaceGatewayCredentialRecord | null> {
    const row = this.rows.get(this.rowKey(workspaceId, provider));
    if (!row || row.status !== 'active' || row.gatewayOrigin !== gatewayOrigin) {
      return null;
    }
    return row;
  }

  async insertIfAbsent(input: InsertWorkspaceGatewayCredentialInput): Promise<boolean> {
    const key = this.rowKey(input.workspaceId, input.provider);
    if (this.rows.has(key)) return false;
    const now = new Date();
    this.rows.set(key, {
      ...input,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
    return true;
  }

  /** Inspection helper for tests; never returns decrypted plaintext. */
  getStoredRecord(workspaceId: string, provider = PROVIDER_NEWAPI): WorkspaceGatewayCredentialRecord | null {
    return this.rows.get(this.rowKey(workspaceId, provider)) ?? null;
  }
}

export interface NewApiProvisionerOptions {
  readonly baseUrl: string;
  readonly adminToken: string;
  readonly encryptionKeyRing: SecretKeyRing;
  readonly store: WorkspaceGatewayCredentialStore;
  readonly defaultGroup?: string;
  readonly initialQuota?: number;
  readonly tokenName?: string;
  readonly tokenUnlimitedQuota?: boolean;
  readonly fetcher?: Fetcher;
  readonly logger?: Logger;
  readonly timeoutMs?: number;
}

export interface ProvisionWorkspaceInput {
  readonly workspaceId: string;
  readonly displayName?: string;
  readonly email?: string | null;
  readonly signal?: AbortSignal;
}

export interface ProvisionedCredential {
  readonly apiKey: string;
  readonly externalUserId: number;
  readonly externalUsername: string;
  readonly externalTokenId: number;
  readonly tokenPrefix: string;
  readonly newlyProvisioned: boolean;
}

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  return trimmed.endsWith('/v1') ? trimmed.slice(0, -3) : trimmed;
}

function credentialAad(workspaceId: string, gatewayOrigin: string): string {
  return `${workspaceId}:${PROVIDER_NEWAPI}:${gatewayOrigin}`;
}

export class NewApiProvisioner {
  private readonly baseUrl: string;
  private readonly gatewayOrigin: string;
  private readonly adminToken: string;
  private readonly encryptionKeyRing: SecretKeyRing;
  private readonly store: WorkspaceGatewayCredentialStore;
  private readonly defaultGroup?: string;
  private readonly initialQuota?: number;
  private readonly tokenName: string;
  private readonly tokenUnlimitedQuota: boolean;
  private readonly fetcher: Fetcher;
  private readonly logger?: Logger;
  private readonly timeoutMs: number;
  private readonly inFlight = new Map<string, Promise<ProvisionedCredential>>();

  constructor(options: NewApiProvisionerOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.gatewayOrigin = new URL(this.baseUrl).origin;
    this.adminToken = options.adminToken;
    this.encryptionKeyRing = options.encryptionKeyRing;
    this.store = options.store;
    this.defaultGroup = options.defaultGroup?.trim() || undefined;
    this.initialQuota = options.initialQuota;
    this.tokenName = options.tokenName?.trim() || 'openmotion-default';
    this.tokenUnlimitedQuota = options.tokenUnlimitedQuota ?? true;
    this.fetcher = options.fetcher ?? fetch;
    this.logger = options.logger;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_PROVISION_TIMEOUT_MS;
  }

  /**
   * Resolves a workspace's decrypted New API `sk-...` key, provisioning one
   * idempotently via `POST /api/user/provision` if the workspace has none yet.
   * Refuses anonymous/public pseudo-workspace IDs so unauthenticated catalog
   * calls never create users in New API.
   */
  async resolveApiKey(ctx: GatewayCallContext): Promise<string> {
    const workspaceId = ctx.workspaceId?.trim();
    if (!workspaceId || workspaceId === 'public') {
      throw new GatewayError(
        'unauthorized',
        'Workspace authentication is required to resolve a New API workspace credential.',
        { status: 401 },
      );
    }
    const provisioned = await this.provisionWorkspace({
      workspaceId,
      signal: ctx.signal,
    });
    return provisioned.apiKey;
  }

  async provisionWorkspace(input: ProvisionWorkspaceInput): Promise<ProvisionedCredential> {
    const workspaceId = input.workspaceId.trim();
    if (!workspaceId || workspaceId === 'public') {
      throw new GatewayError('invalid_request', 'Valid workspaceId is required for New API provisioning', {
        status: 400,
      });
    }

    const existing = await this.readActiveCredential(workspaceId);
    if (existing) return existing;

    // Coalesce concurrent callers within the same process.
    const pending = this.inFlight.get(workspaceId);
    if (pending) return pending;

    const promise = this.provisionUncached(workspaceId, input)
      .finally(() => {
        if (this.inFlight.get(workspaceId) === promise) {
          this.inFlight.delete(workspaceId);
        }
      });
    this.inFlight.set(workspaceId, promise);
    return promise;
  }

  private async readActiveCredential(workspaceId: string): Promise<ProvisionedCredential | null> {
    const row = await this.store.findActive(workspaceId, PROVIDER_NEWAPI, this.gatewayOrigin);
    if (!row) return null;
    const apiKey = decryptSecret(
      row.keyCiphertext,
      this.encryptionKeyRing,
      credentialAad(workspaceId, this.gatewayOrigin),
    );
    return {
      apiKey,
      externalUserId: row.externalUserId,
      externalUsername: row.externalUsername,
      externalTokenId: row.externalTokenId,
      tokenPrefix: row.tokenPrefix,
      newlyProvisioned: false,
    };
  }

  private async provisionUncached(
    workspaceId: string,
    input: ProvisionWorkspaceInput,
  ): Promise<ProvisionedCredential> {
    const rechecked = await this.readActiveCredential(workspaceId);
    if (rechecked) return rechecked;

    const signal = input.signal
      ? AbortSignal.any([input.signal, AbortSignal.timeout(this.timeoutMs)])
      : AbortSignal.timeout(this.timeoutMs);

    const payload: Record<string, unknown> = {
      external_id: `om_ws:${workspaceId}`,
      token_name: this.tokenName,
      token_unlimited_quota: this.tokenUnlimitedQuota,
      ...(input.displayName?.trim() ? { display_name: input.displayName.trim() } : {}),
      ...(input.email?.trim() ? { email: input.email.trim() } : {}),
      ...(this.defaultGroup ? { group: this.defaultGroup } : {}),
      ...(typeof this.initialQuota === 'number' ? { initial_quota: this.initialQuota } : {}),
    };

    const response = await this.fetcher(`${this.baseUrl}/api/user/provision`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.adminToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal,
    });

    const rawText = await readCappedText(response, MAX_PROVISION_JSON_BYTES);
    let parsed: Record<string, unknown> = {};
    if (rawText.trim()) {
      try {
        const json = JSON.parse(rawText) as unknown;
        if (json && typeof json === 'object' && !Array.isArray(json)) {
          parsed = json as Record<string, unknown>;
        }
      } catch {
        throw new GatewayError('provider_error', 'New API /api/user/provision returned invalid JSON', {
          status: response.status,
        });
      }
    }

    if (!response.ok || parsed.success !== true) {
      const status = response.status;
      const code =
        status === 401
          ? 'unauthorized'
          : status === 403
            ? 'forbidden_api_key'
            : status === 429
              ? 'rate_limited'
              : 'provider_error';
      const detail =
        typeof parsed.message === 'string' && parsed.message.trim()
          ? parsed.message.trim()
          : `New API provisioning failed with HTTP ${status}`;
      throw new GatewayError(code, detail, {
        status,
        retryable: status === 429 || status >= 500,
      });
    }

    const data =
      parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
        ? (parsed.data as Record<string, unknown>)
        : null;
    const externalUserId = typeof data?.user_id === 'number' ? data.user_id : Number.NaN;
    const externalTokenId = typeof data?.token_id === 'number' ? data.token_id : Number.NaN;
    const externalUsername = typeof data?.username === 'string' ? data.username.trim() : '';
    const rawKey = typeof data?.key === 'string' ? data.key.trim() : '';
    if (
      !Number.isInteger(externalUserId) ||
      externalUserId <= 0 ||
      !Number.isInteger(externalTokenId) ||
      externalTokenId <= 0 ||
      !externalUsername ||
      !rawKey
    ) {
      throw new GatewayError(
        'provider_error',
        'New API /api/user/provision returned incomplete credential payload',
      );
    }

    const apiKey = rawKey.startsWith('sk-') ? rawKey : `sk-${rawKey}`;
    const tokenPrefix = maskSecretPrefix(apiKey);
    const { ciphertext, keyVersion } = encryptSecret(
      apiKey,
      this.encryptionKeyRing,
      credentialAad(workspaceId, this.gatewayOrigin),
    );

    const inserted = await this.store.insertIfAbsent({
      workspaceId,
      provider: PROVIDER_NEWAPI,
      gatewayOrigin: this.gatewayOrigin,
      externalUserId,
      externalUsername,
      externalTokenId,
      tokenPrefix,
      keyCiphertext: ciphertext,
      keyVersion,
    });

    if (!inserted) {
      // Another replica won the race; read back and use the canonical persisted row.
      const winner = await this.readActiveCredential(workspaceId);
      if (winner) return winner;
    }

    this.logger?.info('Provisioned workspace New API credential', {
      workspaceId,
      externalUserId,
      externalTokenId,
      tokenPrefix,
      gatewayOrigin: this.gatewayOrigin,
    });

    return {
      apiKey,
      externalUserId,
      externalUsername,
      externalTokenId,
      tokenPrefix,
      newlyProvisioned: inserted,
    };
  }
}

export function createNewApiProvisionerFromConfig(
  config: Pick<
    AppConfig,
    | 'MODEL_GATEWAY_MODE'
    | 'NEW_API_BASE_URL'
    | 'NEW_API_ADMIN_TOKEN'
    | 'NEW_API_PROVISION_GROUP'
    | 'NEW_API_PROVISION_INITIAL_QUOTA'
    | 'GATEWAY_CREDENTIAL_ENCRYPTION_KEY'
  >,
  deps: {
    db?: Database;
    store?: WorkspaceGatewayCredentialStore;
    logger?: Logger;
    fetcher?: Fetcher;
  },
): NewApiProvisioner | undefined {
  if (config.MODEL_GATEWAY_MODE !== 'newapi') return undefined;
  if (!config.NEW_API_BASE_URL || !config.NEW_API_ADMIN_TOKEN || !config.GATEWAY_CREDENTIAL_ENCRYPTION_KEY) {
    return undefined;
  }
  const store = deps.store ?? (deps.db ? createPgWorkspaceGatewayCredentialStore(deps.db) : undefined);
  if (!store) return undefined;

  return new NewApiProvisioner({
    baseUrl: config.NEW_API_BASE_URL,
    adminToken: config.NEW_API_ADMIN_TOKEN,
    encryptionKeyRing: parseEncryptionKeyRing(config.GATEWAY_CREDENTIAL_ENCRYPTION_KEY),
    store,
    defaultGroup: config.NEW_API_PROVISION_GROUP,
    initialQuota: config.NEW_API_PROVISION_INITIAL_QUOTA,
    logger: deps.logger,
    fetcher: deps.fetcher,
  });
}
