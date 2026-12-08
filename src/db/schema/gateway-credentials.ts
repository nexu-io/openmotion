import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { workspaces } from './auth.ts';

export type WorkspaceGatewayCredentialStatus = 'active' | 'revoked';

export const workspaceGatewayCredentials = pgTable(
  'workspace_gateway_credentials',
  {
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 32 }).notNull(),
    gatewayOrigin: text('gateway_origin').notNull(),
    externalUserId: integer('external_user_id').notNull(),
    externalUsername: varchar('external_username', { length: 64 }).notNull(),
    externalTokenId: integer('external_token_id').notNull(),
    tokenPrefix: varchar('token_prefix', { length: 16 }).notNull(),
    keyCiphertext: text('key_ciphertext').notNull(),
    keyVersion: smallint('key_version').notNull().default(1),
    status: varchar('status', { length: 16 })
      .$type<WorkspaceGatewayCredentialStatus>()
      .notNull()
      .default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'pk_workspace_gateway_credentials',
      columns: [t.workspaceId, t.provider],
    }),
    uniqueIndex('uq_workspace_gateway_credentials_external_user').on(
      t.provider,
      t.gatewayOrigin,
      t.externalUserId,
    ),
    check('chk_workspace_gateway_credentials_status', sql`${t.status} IN ('active', 'revoked')`),
  ],
);
