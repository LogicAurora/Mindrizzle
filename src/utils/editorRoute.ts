export const loadEditorComponent = () => import('../Views/Editor.vue');

export type EditorBodyResult = { content: string } | { error: unknown };

export async function preloadEditorBlocks(bodyPromise: Promise<EditorBodyResult>): Promise<void> {
  const result = await bodyPromise;
  if ('error' in result) return;
  try {
    const { preloadNoteBlocks } = await import('./editorPreload');
    await preloadNoteBlocks(result.content);
  } catch {
    // 预加载只是提速，失败不阻断打开
  }
}

export interface EditorNoteRef {
  fileName: string;
  dir?: string;
  filePath?: string;
  draft?: boolean;
}

const noteKeyOf = (note: EditorNoteRef): string =>
  `${note.draft ? 'draft' : ''}\u0000${note.filePath ?? ''}\u0000${note.dir ?? ''}\u0000${note.fileName}`;

let pendingEditorBody: {
  key: string;
  bodyPromise: Promise<EditorBodyResult>;
} | null = null;

export function storePendingEditorBody(
  note: EditorNoteRef,
  bodyPromise: Promise<EditorBodyResult>,
) {
  pendingEditorBody = { key: noteKeyOf(note), bodyPromise };
}

export function takePendingEditorBody(note: EditorNoteRef) {
  if (!pendingEditorBody || pendingEditorBody.key !== noteKeyOf(note)) return null;
  const bodyPromise = pendingEditorBody.bodyPromise;
  pendingEditorBody = null;
  return bodyPromise;
}
