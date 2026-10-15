import { test } from 'node:test';
import assert from 'node:assert/strict';
import { centsToDecimal, convertCents, fromCents, percentOf, sumCents, toCents } from '../../src/lib/money.js';

test('toCents parses DECIMAL strings exactly', () => {
  assert.equal(toCents('1000.10'), 100010);
  assert.equal(toCents('0.1'), 10);
  assert.equal(toCents('12'), 1200);
  assert.equal(toCents('-3.45'), -345);
  assert.equal(toCents(''), 0);
  assert.equal(toCents(null), 0);
});

test('toCents rounds half-up at the third decimal', () => {
  assert.equal(toCents('1.005'), 101);
  assert.equal(toCents('1.0049'), 100);
  assert.equal(toCents(1.005), 101); // binary 1.00499999… must still round up
  assert.equal(toCents(0.1 + 0.2), 30);
});

test('toCents rejects garbage', () => {
  assert.throws(() => toCents('abc'));
  assert.throws(() => toCents('1e5'));
  assert.throws(() => toCents(Number.NaN));
});

test('sums never drift', () => {
  assert.equal(sumCents(['0.10', '0.20']), 30);
  assert.equal(fromCents(toCents('1000.10') - sumCents(['0.20', '0.10'])), 999.8);
  assert.equal(sumCents(Array.from({ length: 1000 }, () => '0.01')), 1000);
});

test('centsToDecimal formats for SQL', () => {
  assert.equal(centsToDecimal(12345), '123.45');
  assert.equal(centsToDecimal(5), '0.05');
  assert.equal(centsToDecimal(-5), '-0.05');
  assert.equal(centsToDecimal(0), '0.00');
});

test('convertCents applies exchange rates with half-up rounding', () => {
  assert.equal(convertCents(10000, '1.08'), 10800);
  assert.equal(convertCents(10000, '0.89381'), 8938); // 89.381 -> 89.38
  assert.equal(convertCents(1, '0.5'), 1); // 0.005 rounds up
  assert.equal(convertCents(12345, '1'), 12345);
  assert.equal(convertCents(-10000, '1.5'), -15000);
  // Large amount × long rate stays exact (BigInt path).
  assert.equal(convertCents(99_999_999_99, '156.12345678'), 1_561_234_567_644); // 1,561,234,567,643.876…
});

test('percentOf handles zero baselines', () => {
  assert.equal(percentOf(50, 200), 25);
  assert.equal(percentOf(1, 3), 33.3);
  assert.equal(percentOf(0, 0), 0);
  assert.equal(percentOf(10, 0), 100);
});
