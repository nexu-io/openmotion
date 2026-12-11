import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OPENDESIGN_CONSOLE_URL,
  DEFAULT_OPENDESIGN_ORIGIN,
  deriveOpenDesignConsoleUrlFromOrigin,
  deriveOpenDesignOriginFromHostname,
  deriveOpenDesignPricingOrigin,
} from '../../shared/opendesign-urls.ts';
import { parseConfig } from '../../src/infra/config.ts';

const baseDevEnv = (overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv => ({
  DATABASE_URL: 'postgres://user:pass@127.0.0.1:5432/openmotion',
  REDIS_URL: 'redis://127.0.0.1:6379',
  AUTH_MODE: 'dev',
  MODEL_GATEWAY_MODE: 'mock',
  ...overrides,
});

test('deriveOpenDesignOriginFromHostname maps prod, staging, non-prod, and loopback hosts cleanly', () => {
  // Prod OpenDesign domains
  assert.equal(deriveOpenDesignOriginFromHostname('apps.open-design.ai'), 'https://open-design.ai');
  assert.equal(deriveOpenDesignOriginFromHostname('motion.open-design.ai'), 'https://open-design.ai');
  assert.equal(deriveOpenDesignOriginFromHostname('open-design.ai'), 'https://open-design.ai');

  // Staging subdomain under open-design.ai
  assert.equal(deriveOpenDesignOriginFromHostname('staging.open-design.ai'), 'https://staging.open-design.ai');
  assert.equal(deriveOpenDesignOriginFromHostname('motion.staging.open-design.ai'), 'https://staging.open-design.ai');

  // Non-prod multi-label domain (openmotion.<domain> / *.open-design.<domain>)
  assert.equal(deriveOpenDesignOriginFromHostname('openmotion.example.net'), 'https://open-design.example.net');
  assert.equal(deriveOpenDesignOriginFromHostname('pr-42.openmotion.example.net'), 'https://open-design.example.net');
  assert.equal(deriveOpenDesignOriginFromHostname('motion.open-design.example.net'), 'https://open-design.example.net');
  assert.equal(deriveOpenDesignOriginFromHostname('open-design.example.net'), 'https://open-design.example.net');

  // Loopback, IP literals, single-label, openmotion.ai, and unrelated hosts fall back to prod
  assert.equal(deriveOpenDesignOriginFromHostname('localhost'), DEFAULT_OPENDESIGN_ORIGIN);
  assert.equal(deriveOpenDesignOriginFromHostname('127.0.0.1'), DEFAULT_OPENDESIGN_ORIGIN);
  assert.equal(deriveOpenDesignOriginFromHostname('::1'), DEFAULT_OPENDESIGN_ORIGIN);
  assert.equal(deriveOpenDesignOriginFromHostname('openmotion.ai'), DEFAULT_OPENDESIGN_ORIGIN);
  assert.equal(deriveOpenDesignOriginFromHostname('studio.unrelated.com'), DEFAULT_OPENDESIGN_ORIGIN);
  assert.equal(deriveOpenDesignOriginFromHostname(''), DEFAULT_OPENDESIGN_ORIGIN);
});

test('deriveOpenDesignConsoleUrlFromOrigin and deriveOpenDesignPricingOrigin honor precedence', () => {
  assert.equal(deriveOpenDesignConsoleUrlFromOrigin('https://openmotion.example.net'), 'https://open-design.example.net/cloud');
  assert.equal(deriveOpenDesignConsoleUrlFromOrigin('https://apps.open-design.ai'), DEFAULT_OPENDESIGN_CONSOLE_URL);
  assert.equal(deriveOpenDesignConsoleUrlFromOrigin('http://127.0.0.1:4173'), DEFAULT_OPENDESIGN_CONSOLE_URL);
  assert.equal(deriveOpenDesignConsoleUrlFromOrigin('not-a-url'), DEFAULT_OPENDESIGN_CONSOLE_URL);

  assert.equal(
    deriveOpenDesignPricingOrigin({
      pricingUrl: 'https://pricing.example.net/pricing',
      consoleUrl: 'https://open-design.example.net/cloud',
      currentOrigin: 'https://openmotion.other.net',
    }),
    'https://pricing.example.net',
  );
  assert.equal(
    deriveOpenDesignPricingOrigin({
      consoleUrl: 'https://open-design.example.net/cloud',
      currentOrigin: 'https://openmotion.other.net',
    }),
    'https://open-design.example.net',
  );
  assert.equal(
    deriveOpenDesignPricingOrigin({
      currentOrigin: 'https://openmotion.example.net',
    }),
    'https://open-design.example.net',
  );
});

test('parseConfig keeps the OpenDesign internal token on TLS outside loopback and in-cluster hosts', () => {
  // Plaintext loopback stays valid for local development.
  assert.equal(
    parseConfig(baseDevEnv({ OPENDESIGN_API_URL: 'http://127.0.0.1:8080' })).OPENDESIGN_API_URL,
    'http://127.0.0.1:8080',
  );

  // A public plaintext upstream would carry `x-internal-token` in clear text to a remote host.
  assert.throws(
    () => parseConfig(baseDevEnv({ OPENDESIGN_API_URL: 'http://amr-api.example.com' })),
    /INVALID_CONFIG \(OPENDESIGN_API_URL\)/,
  );
  assert.throws(
    () => parseConfig(baseDevEnv({ OPENDESIGN_LINK_URL: 'http://amr-link.example.com' })),
    /INVALID_CONFIG \(OPENDESIGN_LINK_URL\)/,
  );
  assert.throws(
    () => parseConfig(baseDevEnv({ OPENDESIGN_ASR_URL: 'http://asr.example.com' })),
    /INVALID_CONFIG \(OPENDESIGN_ASR_URL\)/,
  );

  // The dedicated One Tap S2S URL keeps its documented in-cluster plaintext form, including the
  // fully-qualified spelling with a trailing dot ...
  assert.equal(
    parseConfig(
      baseDevEnv({ OPENDESIGN_ONE_TAP_INTERNAL_URL: 'http://amr-api.nexu.svc.cluster.local:18080' }),
    ).OPENDESIGN_ONE_TAP_INTERNAL_URL,
    'http://amr-api.nexu.svc.cluster.local:18080',
  );
  assert.equal(
    parseConfig(
      baseDevEnv({ OPENDESIGN_ONE_TAP_INTERNAL_URL: 'http://amr-api.nexu.svc.cluster.local.:18080' }),
    ).OPENDESIGN_ONE_TAP_INTERNAL_URL,
    'http://amr-api.nexu.svc.cluster.local.:18080',
  );

  // ... but plaintext is never accepted for a public host, a bare service label, or an mDNS name:
  // those resolve through the host's search domains or multicast DNS and can land on a LAN host.
  for (const refused of [
    'http://amr-api.open-design.ai',
    'http://amr-api',
    'http://amr-api.local',
    'http://amr-api.internal:18080',
  ]) {
    assert.throws(
      () => parseConfig(baseDevEnv({ OPENDESIGN_ONE_TAP_INTERNAL_URL: refused })),
      /INVALID_CONFIG \(OPENDESIGN_ONE_TAP_INTERNAL_URL\)/,
      `expected refusal for ${refused}`,
    );
  }

  // Credentials inside the URL are refused: the token travels in a header, not userinfo.
  assert.throws(
    () => parseConfig(baseDevEnv({ OPENDESIGN_API_URL: 'https://user:pass@amr-api.example.com' })),
    /INVALID_CONFIG \(OPENDESIGN_API_URL\)/,
  );
});

test('parseConfig derives OPENDESIGN_CONSOLE_URL from APP_PUBLIC_ORIGIN unless explicitly overridden', () => {
  // Default localhost -> prod console
  assert.equal(parseConfig(baseDevEnv()).OPENDESIGN_CONSOLE_URL, 'https://open-design.ai/cloud');

  // Prod APP_PUBLIC_ORIGIN -> prod console
  assert.equal(
    parseConfig(baseDevEnv({ APP_PUBLIC_ORIGIN: 'https://apps.open-design.ai' })).OPENDESIGN_CONSOLE_URL,
    'https://open-design.ai/cloud',
  );

  // Non-prod APP_PUBLIC_ORIGIN without explicit OPENDESIGN_CONSOLE_URL -> derived matching console
  assert.equal(
    parseConfig(baseDevEnv({ APP_PUBLIC_ORIGIN: 'https://openmotion.example.net' })).OPENDESIGN_CONSOLE_URL,
    'https://open-design.example.net/cloud',
  );

  // Explicit OPENDESIGN_CONSOLE_URL override always wins
  assert.equal(
    parseConfig(
      baseDevEnv({
        APP_PUBLIC_ORIGIN: 'https://openmotion.example.net',
        OPENDESIGN_CONSOLE_URL: 'https://custom-console.example.org/cloud',
      }),
    ).OPENDESIGN_CONSOLE_URL,
    'https://custom-console.example.org/cloud',
  );
});
