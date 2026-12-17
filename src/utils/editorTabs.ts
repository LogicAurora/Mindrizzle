import { reactive, ref } from 'vue';

import type { EditorNoteRef } from './editorRoute';

export interface EditorTab extends EditorNoteRef {
  key: string;
  title: string;
}

export interface EditorTabSnapshot {
  body: string;
  savedBody: string;
}

export const editorTabs = ref<EditorTab[]>([]);
export const activeTabKey = ref('');
const unsavedTabKeys = reactive(new Set<string>());

export const setEditorTabUnsaved = (key: string, unsaved: boolean): void => {
  if (unsaved) unsavedTabKeys.add(key);
  else unsavedTabKeys.delete(key);
};

export const isEditorTabUnsaved = (key: string): boolean => unsavedTabKeys.has(key);

// 标签切换不再落盘，改为内存保留未保存快照，返回标签时原样恢复
const tabSnapshots = new Map<string, EditorTabSnapshot>();

export const getTabSnapshot = (key: string): EditorTabSnapshot | undefined => tabSnapshots.get(key);

export const setTabSnapshot = (key: string, snapshot: EditorTabSnapshot): void => {
  tabSnapshots.set(key, snapshot);
};

export const clearTabSnapshot = (key: string): void => {
  tabSnapshots.delete(key);
};

export const editorTabKeyOf = (note: EditorNoteRef): string =>
  `${note.draft ? 'draft' : ''}\u0000${note.filePath ?? ''}\u0000${note.dir ?? ''}\u0000${note.fileName}`;

const tabTitleOf = (note: EditorNoteRef): string => (note.draft ? '默认画布' : note.fileName);

export function ensureEditorTab(note: EditorNoteRef): string {
  const key = editorTabKeyOf(note);
  if (!editorTabs.value.some((tab) => tab.key === key)) {
    editorTabs.value = [...editorTabs.value, { ...note, key, title: tabTitleOf(note) }];
  }
  return key;
}

export function activateEditorTab(key: string): void {
  activeTabKey.value = key;
}

export function removeEditorTab(key: string): EditorTab | undefined {
  const index = editorTabs.value.findIndex((tab) => tab.key === key);
  if (index < 0) return undefined;
  tabSnapshots.delete(key);
  unsavedTabKeys.delete(key);
  const nextTabs = editorTabs.value.filter((tab) => tab.key !== key);
  editorTabs.value = nextTabs;
  if (activeTabKey.value !== key) return undefined;
  const next = nextTabs[index] ?? nextTabs[index - 1];
  activeTabKey.value = next?.key ?? '';
  return next;
}

export function setEditorTabTitle(key: string, title: string): void {
  if (!title) return;
  editorTabs.value = editorTabs.value.map((tab) =>
    tab.key === key && tab.title !== title ? { ...tab, title } : tab,
  );
}

export function renameEditorTab(key: string, nextNote: EditorNoteRef, title: string): void {
  const nextKey = editorTabKeyOf(nextNote);
  const snapshot = tabSnapshots.get(key);
  if (snapshot !== undefined) {
    tabSnapshots.delete(key);
    tabSnapshots.set(nextKey, snapshot);
  }
  if (unsavedTabKeys.delete(key)) unsavedTabKeys.add(nextKey);
  editorTabs.value = editorTabs.value.map((tab) =>
    tab.key === key ? { ...nextNote, key: nextKey, title } : tab,
  );
  activeTabKey.value = nextKey;
}
