import { expect, test } from 'bun:test';

test('reads unique direct links, keeps other links when a component is unavailable, and caps results', async () => {
  const mixed = Symbol('mixed');
  const node = {
    id: '1:23',
    type: 'INSTANCE',
    getMainComponentAsync: async () => ({ id: '2:3', key: 'shared-card' }),
    fillStyleId: 'S:paint',
    strokeStyleId: 'S:paint',
    effectStyleId: 'S:effect',
    boundVariables: {
      fills: [{ type: 'VARIABLE_ALIAS', id: 'VariableID:1' }],
      componentProperties: { 'Label#1': { type: 'VARIABLE_ALIAS', id: 'VariableID:1' } },
    },
    reactions: [
      {
        actions: [
          { type: 'NODE', destinationId: '1:24' },
          { type: 'CONDITIONAL', conditionalBlocks: [{ actions: [{ type: 'NODE', destinationId: '1:25' }] }] },
          { type: 'URL', url: 'https://example.com' },
        ],
      },
      { action: { type: 'NODE', destinationId: '1:24' } },
    ],
  };
  const text = {
    id: '1:26',
    type: 'TEXT',
    textStyleId: mixed,
    getStyledTextSegments: () => [
      { textStyleId: 'S:heading', fillStyleId: 'S:paint' },
      { textStyleId: 'S:body', fillStyleId: 'S:paint' },
    ],
  };
  const originalFigma = Reflect.get(globalThis, 'figma');
  Reflect.set(globalThis, 'figma', {
    mixed,
    getNodeByIdAsync: async (id: string) => [node, text].find((candidate) => candidate.id === id),
  });

  try {
    const { readNodeLinks } = await import(new URL('../plugin/links.ts', import.meta.url).href);
    expect(await readNodeLinks({ nodeId: node.id })).toEqual({
      nodeId: node.id,
      links: [
        { kind: 'component', id: '2:3', key: 'shared-card' },
        { kind: 'style', id: 'S:paint' },
        { kind: 'style', id: 'S:effect' },
        { kind: 'variable', id: 'VariableID:1' },
        { kind: 'prototype', id: '1:24' },
        { kind: 'prototype', id: '1:25' },
      ],
      truncated: false,
      unresolved: [],
    });
    expect(await readNodeLinks({ nodeId: node.id, kind: 'prototype', limit: 1 })).toMatchObject({
      links: [{ kind: 'prototype', id: '1:24' }],
      truncated: true,
    });
    expect(await readNodeLinks({ nodeId: text.id, kind: 'style' })).toMatchObject({
      links: [
        { kind: 'style', id: 'S:paint' },
        { kind: 'style', id: 'S:heading' },
        { kind: 'style', id: 'S:body' },
      ],
      unresolved: [],
    });
    node.getMainComponentAsync = async () => {
      throw new Error('Component unavailable');
    };
    const partial = await readNodeLinks({ nodeId: node.id });
    expect(partial.links).toHaveLength(5);
    expect(partial.unresolved).toEqual(['component']);
  } finally {
    if (originalFigma === undefined) Reflect.deleteProperty(globalThis, 'figma');
    else Reflect.set(globalThis, 'figma', originalFigma);
  }
});
