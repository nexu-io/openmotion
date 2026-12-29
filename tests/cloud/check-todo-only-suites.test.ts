import assert from 'node:assert/strict';
import test from 'node:test';
import { assertNoTodoOnlySuite, countTestCases } from '../../scripts/check-todo-only-suites.ts';

const describeCases = (source: string) => countTestCases(source, 'sample.test.ts');

test('a suite whose every case is todo is rejected', () => {
  const counts = describeCases(`
    import { describe, it } from 'vitest';
    describe('ops', () => {
      it.todo('move op has shape');
      it.todo('resize op has shape');
    });
  `);
  assert.deepEqual(counts, { total: 2, disabled: 2 });
  assert.throws(() => assertNoTodoOnlySuite(counts, 'sample.test.ts'), /every one is todo\/skip/);
});

test('a suite whose every case is skipped is rejected', () => {
  const counts = describeCases(`
    import { test as it } from 'vitest';
    it.skip('needs postgres');
    it.skip('needs redis');
  `);
  assert.deepEqual(counts, { total: 2, disabled: 2 });
  assert.throws(() => assertNoTodoOnlySuite(counts, 'sample.test.ts'));
});

test('mixing todo placeholders with real cases is allowed', () => {
  const counts = describeCases(`
    import { describe, it } from 'vitest';
    describe('partial', () => {
      it('runs', () => { assert.ok(true); });
      it.todo('not written yet');
    });
  `);
  assert.deepEqual(counts, { total: 2, disabled: 1 });
  assert.doesNotThrow(() => assertNoTodoOnlySuite(counts, 'sample.test.ts'));
});

test('a suite of real cases only is allowed', () => {
  const counts = describeCases(`
    import { test } from 'node:test';
    test('one', () => {});
    test('two', () => {});
  `);
  assert.deepEqual(counts, { total: 2, disabled: 0 });
  assert.doesNotThrow(() => assertNoTodoOnlySuite(counts, 'sample.test.ts'));
});

test('a file with no cases at all is not treated as a todo-only suite', () => {
  const counts = describeCases(`export const helper = 1;`);
  assert.deepEqual(counts, { total: 0, disabled: 0 });
  assert.doesNotThrow(() => assertNoTodoOnlySuite(counts, 'sample.test.ts'));
});

test('modifier chains such as it.only.skip are counted and treated as disabled', () => {
  const counts = describeCases(`it.only.skip('selective', () => {});`);
  assert.deepEqual(counts, { total: 1, disabled: 1 });
  assert.throws(() => assertNoTodoOnlySuite(counts, 'sample.test.ts'));
});

test('describe.todo is not counted as a case', () => {
  const counts = describeCases(`describe.todo('placeholder group');`);
  assert.deepEqual(counts, { total: 0, disabled: 0 });
  assert.doesNotThrow(() => assertNoTodoOnlySuite(counts, 'sample.test.ts'));
});

test('cases inside a skipped describe block are counted as disabled', () => {
  const counts = describeCases(`
    import { describe, it } from 'vitest';
    describe.skip('suite', () => {
      it('moves a layer', () => {});
      it('resizes a layer', () => {});
    });
  `);
  assert.deepEqual(counts, { total: 2, disabled: 2 });
  assert.throws(() => assertNoTodoOnlySuite(counts, 'sample.test.ts'), /every one is todo\/skip/);
});

test('cases inside a todo describe block are counted as disabled', () => {
  const counts = describeCases(`describe.todo('suite', () => { it('a', () => {}); it('b', () => {}); });`);
  assert.deepEqual(counts, { total: 2, disabled: 2 });
  assert.throws(() => assertNoTodoOnlySuite(counts, 'sample.test.ts'));
});

test('a disabled describe block does not disable a sibling block', () => {
  const counts = describeCases(`
    describe.skip('hidden', () => { it('a', () => {}); });
    describe('visible', () => { it('b', () => {}); it('c', () => {}); });
  `);
  assert.deepEqual(counts, { total: 3, disabled: 1 });
  assert.doesNotThrow(() => assertNoTodoOnlySuite(counts, 'sample.test.ts'));
});

test('an enabled describe block keeps its cases enabled', () => {
  const counts = describeCases(`
    describe('suite', () => {
      it('runs', () => {});
      it.skip('deferred', () => {});
    });
  `);
  assert.deepEqual(counts, { total: 2, disabled: 1 });
  assert.doesNotThrow(() => assertNoTodoOnlySuite(counts, 'sample.test.ts'));
});