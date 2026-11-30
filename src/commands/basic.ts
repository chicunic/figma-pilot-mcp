import { z } from 'zod';

export const createFrameInput = z.object({
  name: z.string().optional().describe('Name'),
  x: z.number().default(0).describe('X'),
  y: z.number().default(0).describe('Y'),
  width: z.number().default(100).describe('Width'),
  height: z.number().default(100).describe('Height'),
  parentId: z.string().optional().describe('Parent node ID'),
});

export const createTextInput = z.object({
  characters: z.string().default('').describe('Text content'),
  x: z.number().default(0).describe('X'),
  y: z.number().default(0).describe('Y'),
  fontSize: z.number().optional().describe('Font size'),
  fontFamily: z.string().default('Inter').describe('Font family'),
  fontStyle: z.string().default('Regular').describe('Font style'),
  parentId: z.string().optional().describe('Parent node ID'),
});

export const autoLayoutInput = z.object({
  nodeId: z.string().describe('Frame ID'),
  mode: z.enum(['HORIZONTAL', 'VERTICAL', 'NONE']).describe('Direction'),
  padding: z
    .object({
      top: z.number().default(0),
      right: z.number().default(0),
      bottom: z.number().default(0),
      left: z.number().default(0),
    })
    .optional()
    .describe('Padding'),
  itemSpacing: z.number().default(0).describe('Item spacing'),
  primaryAxisAlignItems: z.enum(['MIN', 'CENTER', 'MAX', 'SPACE_BETWEEN']).default('MIN').describe('Main axis'),
  counterAxisAlignItems: z.enum(['MIN', 'CENTER', 'MAX', 'BASELINE']).default('MIN').describe('Cross axis'),
  primaryAxisSizingMode: z.enum(['FIXED', 'AUTO']).optional().describe('Main sizing'),
  counterAxisSizingMode: z.enum(['FIXED', 'AUTO']).optional().describe('Cross sizing'),
});
