import assert from 'node:assert/strict';
import test from 'node:test';
import { assertLegacyPartialKeyFloor } from '../../scripts/check-i18n.ts';

const file = 'studio/src/i18n/settings-ui.json';
const floor = { 'zh-CN': 3, de: 2, ja: 1 };
const keys = (count: number) => Object.fromEntries(['a', 'b', 'c'].slice(0, count).map(key => [key, key]));
const data = (zhCN: number, de: number, ja: number) => ({ 'zh-CN': keys(zhCN), de: keys(de), ja: keys(ja) });

test('legacy partial files pass at their recorded floor', () => {
  assert.doesNotThrow(() => assertLegacyPartialKeyFloor(file, floor, data(3, 2, 1)));
});

test('losing translated keys fails and names the locale and the gap', () => {
  assert.throws(
    () => assertLegacyPartialKeyFloor(file, floor, data(3, 1, 1)),
    /\[de\] lost 1 translated keys \(floor 2, actual 1\)/,
  );
  assert.throws(
    () => assertLegacyPartialKeyFloor(file, floor, data(2, 2, 1)),
    /\[zh-CN\] lost 1 translated keys/,
  );
});

test('adding keys without recording them fails so progress stays visible', () => {
  assert.throws(() => assertLegacyPartialKeyFloor(file, floor, data(3, 2, 2)), /\[ja\] now ships 2 keys/);
});