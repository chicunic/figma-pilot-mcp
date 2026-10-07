import { describe, expect, test } from 'bun:test';
import { assertOneGroup } from './modification-tools.ts';

// Dispatch tools must reject competing parameter groups instead of dropping parameters.
describe('assertOneGroup', () => {
  test('allows exactly one group', () => {
    expect(() => assertOneGroup({ color: true, gradientType: false })).not.toThrow();
  });

  test('allows zero groups (callers handle the empty case themselves)', () => {
    expect(() => assertOneGroup({ color: false, gradientType: false })).not.toThrow();
    expect(() => assertOneGroup({})).not.toThrow();
  });

  test('rejects two groups', () => {
    expect(() => assertOneGroup({ color: true, gradientType: true })).toThrow(/Ambiguous parameters/);
  });

  test('rejects more than two groups', () => {
    expect(() => assertOneGroup({ positioning: true, sizing: true, align: true })).toThrow(/Ambiguous parameters/);
  });

  test('names every conflicting group in the message', () => {
    expect(() => assertOneGroup({ color: true, gradientType: true })).toThrow(/color and gradientType/);
  });

  test('lists all three when three conflict', () => {
    let message = '';
    try {
      assertOneGroup({ positioning: true, sizing: true, 'min/max size': true });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('positioning');
    expect(message).toContain('sizing');
    expect(message).toContain('min/max size');
  });

  test('tells the caller what to do instead', () => {
    expect(() => assertOneGroup({ a: true, b: true })).toThrow(/Use separate calls/);
  });

  test('ignores false groups when reporting', () => {
    expect(() => assertOneGroup({ color: true, gradientType: true, unrelated: false })).toThrow(
      /color and gradientType/,
    );
  });
});
