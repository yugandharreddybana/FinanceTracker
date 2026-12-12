import assert from 'node:assert/strict';
import test from 'node:test';
import { addMoney, formatMoney } from './money.ts';

test('addMoney keeps scale 4 for tenth strings', () => {
  assert.equal(addMoney('0.1000', '0.2000'), '0.3000');
  assert.equal(addMoney('0.10', '0.20'), '0.3000');
});

test('addMoney is not the IEEE-754 sum of 0.1 and 0.2', () => {
  const exact = addMoney('0.1000', '0.2000');
  assert.equal(exact, '0.3000');
  assert.notEqual(exact, String(0.1 + 0.2));
});

test('formatMoney shows a real zero and a decimal for non-whole units', () => {
  const zero = formatMoney('0.0000', 'USD');
  assert.notEqual(zero.trim(), '');
  assert.match(zero, /0/);
  assert.match(formatMoney('1.5000', 'USD'), /\./);
  assert.doesNotMatch(formatMoney('1234.5000', 'JPY'), /\./);
});

test('adding a sum to its negation returns zero', () => {
  const next = lcg(7210);
  for (let i = 0; i < 100; i++) {
    const a = scale4(next);
    const b = scale4(next);
    const sum = addMoney(a, b);
    const negated = sum.startsWith('-') ? sum.slice(1) : sum === '0.0000' ? '0.0000' : `-${sum}`;
    assert.equal(addMoney(sum, negated), '0.0000');
  }
});

function lcg(seed: number): () => number {
  let state = seed % 2147483647;
  if (state <= 0) state += 2147483646;
  return () => {
    state = (state * 16807) % 2147483647;
    return state;
  };
}

function scale4(next: () => number): string {
  const units = (next() % 2_000_000_0001) - 1_000_000_0000;
  const sign = units < 0 ? '-' : '';
  const abs = Math.abs(units);
  const whole = Math.floor(abs / 10000);
  const frac = String(abs % 10000).padStart(4, '0');
  return `${sign}${whole}.${frac}`;
}
