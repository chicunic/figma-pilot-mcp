import { describe, expect, test } from 'bun:test';
import { pickFields } from './registry.ts';

describe('pickFields', () => {
  const node = { id: '1:23', name: 'Card', width: 300, height: 200, visible: true };

  test('keeps only the requested fields', () => {
    expect(pickFields(node, ['id', 'name'])).toEqual({ id: '1:23', name: 'Card' });
  });

  test('preserves value types', () => {
    expect(pickFields(node, ['width', 'visible'])).toEqual({ width: 300, visible: true });
  });

  test('silently skips fields that are absent', () => {
    expect(pickFields(node, ['id', 'nope'])).toEqual({ id: '1:23' });
  });

  test('returns an empty object when no field matches', () => {
    expect(pickFields(node, ['nope', 'alsoNope'])).toEqual({});
  });

  test('returns an empty object for an empty field list', () => {
    expect(pickFields(node, [])).toEqual({});
  });

  test('keeps falsy values rather than dropping them', () => {
    const n = { zero: 0, empty: '', no: false, nothing: null };
    expect(pickFields(n, ['zero', 'empty', 'no', 'nothing'])).toEqual(n);
  });

  test('includes an explicitly undefined property when the key exists', () => {
    // `in` is the membership test, so a key set to undefined still counts.
    expect(pickFields({ a: undefined, b: 1 }, ['a'])).toEqual({ a: undefined });
  });

  test('ignores duplicate field names', () => {
    expect(pickFields(node, ['id', 'id'])).toEqual({ id: '1:23' });
  });

  test('does not mutate the source object', () => {
    const source = { ...node };
    pickFields(source, ['id']);
    expect(source).toEqual(node);
  });

  test('includes requested inherited properties', () => {
    const parent = { inherited: 'x' };
    const child = Object.create(parent) as Record<string, unknown>;
    child.own = 'y';
    // `in` traverses the prototype chain, so this documents actual behavior.
    expect(pickFields(child, ['own', 'inherited'])).toEqual({ own: 'y', inherited: 'x' });
  });
});
