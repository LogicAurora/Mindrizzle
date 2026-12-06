// 每个富文本块各挂一份 window/document 监听会让指针、选区、画布变换事件随块数线性劣化，
// 所以同类事件全局只挂一份，再按事件目标的祖先反查归属块，只派发给命中的块

import { watchSyncEffect } from 'vue';

interface GlobalEventEntry<T extends Event = Event> {
  // 块根 DOM（.ProseMirror），事件目标向上回溯时用它反查归属
  dom: () => HTMLElement | null;
  // 没有归属块时也要派发（例如本块的 popup / 工具栏正显示）
  isActive?: () => boolean;
  onEvent: (event: T) => void;
}

interface GlobalEventRegistry {
  entries: GlobalEventEntry[];
  elements: Map<GlobalEventEntry, Element>;
  // 同一块 DOM 上可挂多个实例（hover 判定、选区工具栏…），所以归属是一组
  owners: WeakMap<Element, GlobalEventEntry[]>;
  pending: Set<GlobalEventEntry>;
  activeEntries: Set<GlobalEventEntry>;
  activeWatchers: Map<GlobalEventEntry, () => void>;
  indexActiveEntries: boolean;
  onEvent: (event: Event) => void;
}

const NO_OWNERS: GlobalEventEntry[] = [];
const INDEXED_EVENT_TYPES = new Set(['pointermove', 'Mindrizzle:canvas-transform']);
const registries = new Map<string, GlobalEventRegistry>();
const scopeIds = new WeakMap<EventTarget, number>();
let nextScopeId = 0;

function scopeIdOf(target: EventTarget): number {
  const cached = scopeIds.get(target);
  if (cached !== undefined) return cached;
  nextScopeId += 1;
  scopeIds.set(target, nextScopeId);
  return nextScopeId;
}

function registerOwner(registry: GlobalEventRegistry, dom: Element, entry: GlobalEventEntry) {
  registry.elements.set(entry, dom);
  const owners = registry.owners.get(dom);
  if (owners) owners.push(entry);
  else registry.owners.set(dom, [entry]);
}

function unregisterOwner(registry: GlobalEventRegistry, entry: GlobalEventEntry) {
  const dom = registry.elements.get(entry);
  registry.elements.delete(entry);
  const owners = dom ? registry.owners.get(dom) : undefined;
  if (!dom || !owners) return;
  const rest = owners.filter((item) => item !== entry);
  if (rest.length) registry.owners.set(dom, rest);
  else registry.owners.delete(dom);
}

// 块组件 onMounted 早于父级 editor.mount，此时取不到 DOM，所以未解析的实例留到首次事件再试
function resolvePending(registry: GlobalEventRegistry) {
  if (!registry.pending.size) return;
  for (const entry of registry.pending) {
    const dom = entry.dom();
    if (!dom) continue;
    registerOwner(registry, dom, entry);
    registry.pending.delete(entry);
  }
}

function trackActiveEntry(registry: GlobalEventRegistry, entry: GlobalEventEntry) {
  if (!registry.indexActiveEntries || !entry.isActive) return;
  const stop = watchSyncEffect(() => {
    if (entry.isActive?.()) registry.activeEntries.add(entry);
    else registry.activeEntries.delete(entry);
  });
  registry.activeWatchers.set(entry, stop);
}

function ownersOf(registry: GlobalEventRegistry, target: Node | null): GlobalEventEntry[] {
  for (let node: Node | null = target; node; node = node.parentNode) {
    if (!(node instanceof Element)) continue;
    const owners = registry.owners.get(node);
    if (owners) return owners;
  }
  return NO_OWNERS;
}

// selectionchange 的目标是 document，只能按选区锚点反查归属块
function eventNode(event: Event): Node | null {
  if (event.target instanceof Element) return event.target;
  return window.getSelection()?.anchorNode ?? null;
}

function dispatchToEntries(registry: GlobalEventRegistry, event: Event) {
  resolvePending(registry);
  const owners = ownersOf(registry, eventNode(event));
  for (const entry of owners) entry.onEvent(event);
  const candidates = registry.indexActiveEntries ? registry.activeEntries : registry.entries;
  for (const entry of candidates) {
    if (owners.includes(entry)) continue;
    if (registry.indexActiveEntries || entry.isActive?.()) entry.onEvent(event);
  }
}

function createRegistry(
  target: EventTarget,
  type: string,
  options: AddEventListenerOptions,
): GlobalEventRegistry {
  const registry: GlobalEventRegistry = {
    entries: [],
    elements: new Map(),
    owners: new WeakMap(),
    pending: new Set(),
    activeEntries: new Set(),
    activeWatchers: new Map(),
    indexActiveEntries: INDEXED_EVENT_TYPES.has(type),
    onEvent: (event) => {
      // 合成 pointermove 只供 ProseKit 更新缩放坐标，全局处理器都会过滤非可信事件
      if (type === 'pointermove' && !event.isTrusted) return;
      dispatchToEntries(registry, event);
    },
  };
  target.addEventListener(type, registry.onEvent, options);
  return registry;
}

export function bindEditorGlobalEvent<T extends Event = Event>(
  target: EventTarget,
  type: string,
  entry: GlobalEventEntry<T>,
  options?: AddEventListenerOptions,
): () => void {
  const key = `${scopeIdOf(target)}:${type}:${options?.capture ? 'c' : 'b'}`;
  const registry = registries.get(key) ?? createRegistry(target, type, options ?? {});
  registries.set(key, registry);
  const shared = entry as GlobalEventEntry;
  registry.entries.push(shared);
  registry.pending.add(shared);
  trackActiveEntry(registry, shared);
  return () => {
    registry.entries = registry.entries.filter((item) => item !== shared);
    registry.pending.delete(shared);
    registry.activeWatchers.get(shared)?.();
    registry.activeWatchers.delete(shared);
    registry.activeEntries.delete(shared);
    unregisterOwner(registry, shared);
    if (registry.entries.length) return;
    target.removeEventListener(type, registry.onEvent, options?.capture);
    registries.delete(key);
  };
}
