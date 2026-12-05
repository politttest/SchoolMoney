import { describe, expect, it } from 'vitest';
import { formatPLN, parsePLN, toInputValue } from './money';

const nb = (s: string) => s.replace(/ /g, ' ');

describe('formatPLN', () => {
  it('formats grosze with comma and grouped thousands', () => {
    expect(formatPLN(4500)).toBe(nb('45,00 zł'));
    expect(formatPLN(108000)).toBe(nb('1 080,00 zł'));
    expect(formatPLN(41238000, { decimals: false })).toBe(nb('412 380 zł'));
  });
  it('handles signs', () => {
    expect(formatPLN(-30000)).toBe(nb('−300,00 zł'));
    expect(formatPLN(1500, { sign: true })).toBe(nb('+15,00 zł'));
    expect(formatPLN(0, { sign: true })).toBe(nb('0,00 zł'));
  });
});

describe('parsePLN', () => {
  it.each([
    ['35', 3500],
    ['35,5', 3550],
    ['35.50', 3550],
    ['1 080,00 zł', 108000],
    ['0,01', 1],
  ])('parses %s', (input, expected) => {
    expect(parsePLN(input)).toBe(expected);
  });
  it.each(['', 'abc', '-5', '1,234', '12,3,4'])('rejects %s', (input) => {
    expect(parsePLN(input)).toBeNull();
  });
  it('round-trips with toInputValue', () => {
    expect(parsePLN(toInputValue(123456))).toBe(123456);
  });
});
