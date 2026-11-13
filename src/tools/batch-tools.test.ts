import { describe, expect, test } from 'bun:test';
import { resolveReferences, resolveValue } from '../commands/batch.ts';

const first = { id: '1:10', name: 'Card', children: [{ id: '1:11' }, { id: '1:12' }] };
const second = { id: '1:20', name: 'Title' };
const results: unknown[] = [first, second];

describe('resolveValue', () => {
  test('resolves a bare reference to the whole result', () => {
    expect(resolveValue('$0', results)).toEqual(first);
  });

  test('resolves a dotted path', () => {
    expect(resolveValue('$0.id', results)).toBe('1:10');
    expect(resolveValue('$1.name', results)).toBe('Title');
  });

  test('resolves a nested path', () => {
    expect(resolveValue('$0.children', results)).toEqual(first.children);
  });

  // Dot paths also traverse array indices.
  test('traverses array indices via dot notation', () => {
    expect(resolveValue('$0.children.0.id', results)).toBe('1:11');
    expect(resolveValue('$0.children.1.id', results)).toBe('1:12');
  });

  test('does NOT support bracket index syntax', () => {
    // '$0.children[0]' is not matched as a path; it fails on the literal key.
    expect(() => resolveValue('$0.children[0]', results)).toThrow(/Cannot resolve path/);
  });

  test('leaves non-reference strings untouched', () => {
    expect(resolveValue('hello', results)).toBe('hello');
    expect(resolveValue('', results)).toBe('');
    expect(resolveValue('1:23', results)).toBe('1:23');
  });

  // References must occupy the entire value.
  test('does NOT interpolate a reference that is not at the start', () => {
    expect(resolveValue('prefix-$0.id', results)).toBe('prefix-$0.id');
  });

  // Trailing text becomes part of the property path and fails resolution.
  test('throws when trailing text follows a dotted reference', () => {
    expect(() => resolveValue('$0.id-suffix', results)).toThrow(/Cannot resolve path \.id-suffix/);
    expect(() => resolveValue('$0.id $1.id', results)).toThrow(/Cannot resolve path/);
  });

  test('throws when the referenced index does not exist yet', () => {
    expect(() => resolveValue('$5', results)).toThrow(/Reference \$5 not available/);
    expect(() => resolveValue('$2.id', results)).toThrow(/only 2 results/);
  });

  test('throws on a path that does not exist', () => {
    expect(() => resolveValue('$0.missing', results)).toThrow(/Cannot resolve path/);
    expect(() => resolveValue('$0.id.deeper', results)).toThrow(/Cannot resolve path/);
  });

  test('recurses into arrays', () => {
    expect(resolveValue(['$0.id', 'literal', '$1.id'], results)).toEqual(['1:10', 'literal', '1:20']);
  });

  test('recurses into nested objects', () => {
    expect(resolveValue({ parentId: '$0.id', opts: { target: '$1.id', keep: 5 } }, results)).toEqual({
      parentId: '1:10',
      opts: { target: '1:20', keep: 5 },
    });
  });

  test('passes through non-string primitives unchanged', () => {
    expect(resolveValue(42, results)).toBe(42);
    expect(resolveValue(true, results)).toBe(true);
    expect(resolveValue(null, results)).toBe(null);
    expect(resolveValue(undefined, results)).toBe(undefined);
  });

  test('resolves against an empty result set only by failing', () => {
    expect(() => resolveValue('$0', [])).toThrow(/Reference \$0 not available/);
    expect(resolveValue('plain', [])).toBe('plain');
  });

  test('resolves multi-digit indices', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}` }));
    expect(resolveValue('$10.id', many)).toBe('n10');
  });
});

describe('resolveReferences', () => {
  test('resolves every value in a params object', () => {
    expect(resolveReferences({ parentId: '$0.id', characters: 'Hello', x: 10 }, results)).toEqual({
      parentId: '1:10',
      characters: 'Hello',
      x: 10,
    });
  });

  test('returns an empty object unchanged', () => {
    expect(resolveReferences({}, results)).toEqual({});
  });

  test('propagates resolution errors', () => {
    expect(() => resolveReferences({ nodeId: '$9.id' }, results)).toThrow(/not available/);
  });
});
