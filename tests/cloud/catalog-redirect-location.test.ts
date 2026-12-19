import test from 'node:test';
import assert from 'node:assert/strict';
import { safeCatalogRedirectLocation } from '../../src/services/catalog-service.ts';

test('an absolute HTTPS location is used for the redirect', () => {
  assert.equal(
    safeCatalogRedirectLocation('https://cdn.example.test/templates/poster.jpg'),
    'https://cdn.example.test/templates/poster.jpg',
  );
});

test('a location with any other scheme is refused', () => {
  // Catalogue metadata is written remotely, so the browser must not follow http:, data:,
  // javascript: or a filesystem path through a server-issued redirect.
  for (const value of ['http://cdn.example.test/x.jpg', 'javascript:alert(1)', 'data:text/html,<script>', 'file:///etc/passwd', '/web/catalog/covers/a.jpg', '//cdn.example.test/x.jpg']) {
    assert.equal(safeCatalogRedirectLocation(value), undefined, `value ${value}`);
  }
});

test('a location that carries credentials is refused', () => {
  assert.equal(safeCatalogRedirectLocation('https://user:pass@cdn.example.test/x.jpg'), undefined);
});

test('a missing or non-string location is refused instead of producing a redirect', () => {
  for (const value of [undefined, null, '', 42, {}, []]) {
    assert.equal(safeCatalogRedirectLocation(value), undefined, `value ${String(value)}`);
  }
});