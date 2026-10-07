import { describe, expect, test } from 'bun:test';
import { colorSchema, parseColor } from './color.ts';

describe('parseColor', () => {
  test('parses 6-digit hex', () => {
    expect(parseColor('#FF0000')).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(parseColor('#00FF00')).toEqual({ r: 0, g: 1, b: 0, a: 1 });
    expect(parseColor('#000000')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
  });

  test('accepts hex without leading #', () => {
    expect(parseColor('FF0000')).toEqual(parseColor('#FF0000'));
  });

  test('is case-insensitive', () => {
    expect(parseColor('#ff5500')).toEqual(parseColor('#FF5500'));
  });

  test('expands 3-digit shorthand by doubling each nibble', () => {
    // #F00 → #FF0000, not #F00000
    expect(parseColor('#F00')).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(parseColor('#ABC')).toEqual(parseColor('#AABBCC'));
  });

  test('parses 8-digit hex with alpha', () => {
    expect(parseColor('#FF000080')).toEqual({ r: 1, g: 0, b: 0, a: 128 / 255 });
    expect(parseColor('#FF0000FF')).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(parseColor('#FF000000')).toEqual({ r: 1, g: 0, b: 0, a: 0 });
  });

  test('parses 4-digit shorthand with alpha', () => {
    expect(parseColor('#F008')).toEqual(parseColor('#FF000088'));
  });

  test('defaults alpha to 1 when omitted', () => {
    expect(parseColor('#FF0000').a).toBe(1);
    expect(parseColor('#F00').a).toBe(1);
  });

  test('normalizes channels to 0-1', () => {
    const c = parseColor('#804020');
    expect(c.r).toBeCloseTo(128 / 255, 10);
    expect(c.g).toBeCloseTo(64 / 255, 10);
    expect(c.b).toBeCloseTo(32 / 255, 10);
  });

  test('passes through RGBA objects', () => {
    expect(parseColor({ r: 0.5, g: 0.25, b: 0.125, a: 0.8 })).toEqual({ r: 0.5, g: 0.25, b: 0.125, a: 0.8 });
  });

  test('defaults object alpha to 1', () => {
    expect(parseColor({ r: 1, g: 0, b: 0 })).toEqual({ r: 1, g: 0, b: 0, a: 1 });
  });

  test('preserves explicit zero alpha rather than defaulting it', () => {
    expect(parseColor({ r: 1, g: 0, b: 0, a: 0 }).a).toBe(0);
  });

  test('rejects hex of invalid length', () => {
    for (const bad of ['#FF', '#FFFFF', '#FFFFFFF', '#FFFFFFFFF', '']) {
      expect(() => parseColor(bad)).toThrow(/Invalid color format/);
    }
  });

  // parseColor is hex-only: named CSS colors and rgb() are NOT supported.
  test('rejects rgb() notation on length', () => {
    expect(() => parseColor('rgb(255, 0, 0)')).toThrow(/Invalid color format/);
  });

  // parseColor validates length but not character set, so a 3/4/6/8-character
  // non-hex string slips through as NaN instead of throwing. colorSchema is the
  // guard that actually rejects these, and every tool takes color through it.
  test('yields NaN channels for non-hex input of valid length', () => {
    expect(Number.isNaN(parseColor('#GGGGGG').r)).toBe(true);
    // "red" is 3 chars, so it is treated as shorthand hex rather than rejected
    expect(Number.isNaN(parseColor('red').r)).toBe(true);
    expect(colorSchema.safeParse('red').success).toBe(false);
  });
});

describe('colorSchema', () => {
  test('accepts every valid hex length', () => {
    for (const c of ['#FFF', '#FFFF', '#FFFFFF', '#FFFFFFFF']) {
      expect(colorSchema.safeParse(c).success).toBe(true);
    }
  });

  test('rejects malformed hex strings', () => {
    for (const c of ['#GGGGGG', 'FF0000', '#FF', 'red', 'rgb(255,0,0)']) {
      expect(colorSchema.safeParse(c).success).toBe(false);
    }
  });

  test('accepts RGBA objects within 0-1', () => {
    expect(colorSchema.safeParse({ r: 1, g: 0, b: 0 }).success).toBe(true);
    expect(colorSchema.safeParse({ r: 1, g: 0, b: 0, a: 0.5 }).success).toBe(true);
  });

  test('rejects out-of-range channels', () => {
    expect(colorSchema.safeParse({ r: 255, g: 0, b: 0 }).success).toBe(false);
    expect(colorSchema.safeParse({ r: -1, g: 0, b: 0 }).success).toBe(false);
  });

  test('rejects objects missing a channel', () => {
    expect(colorSchema.safeParse({ r: 1, g: 0 }).success).toBe(false);
  });
});
