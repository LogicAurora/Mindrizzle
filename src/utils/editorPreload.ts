import { preloadBlockComponent } from '../Controls/Canvas/Registry/canvasComponents';
import { blockDefinitionOf } from '../Controls/Canvas/Sdk/blockRegistry';

interface NoteItemShape {
  component?: unknown;
}

const parseItems = (raw: string): unknown[] => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (Array.isArray(parsed)) return parsed;
  const items = (parsed as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? items : [];
};

export const blockKeysOfContent = (raw: string): string[] => {
  const keys = new Set<string>();
  for (const item of parseItems(raw)) {
    const component = (item as NoteItemShape | null)?.component;
    if (typeof component !== 'string' || !blockDefinitionOf(component)) continue;
    keys.add(component);
  }
  return [...keys];
};

// 打开前预加载块组件 chunk，避免编辑器挂载后逐个异步加载造成白块与卡顿
export const preloadNoteBlocks = async (raw: string): Promise<void> => {
  await Promise.allSettled(blockKeysOfContent(raw).map(preloadBlockComponent));
};
