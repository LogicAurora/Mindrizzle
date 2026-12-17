import { inject } from 'vue';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { fileOperations } from '../fileOperations';
import { noteFileContextOf, type NoteFileLocation } from '../fileOperations/types';
import {
  loadEditorComponent,
  preloadEditorBlocks,
  storePendingEditorBody,
  type EditorBodyResult,
} from './editorRoute';
import {
  isDebugLoadingEnabled,
  noteLoadControllerKey,
  startEditorTransitionKey,
} from './routeTransition';
import { recordRecentNote } from './homeActivity';
import {
  activateEditorTab,
  editorTabKeyOf,
  editorTabs,
  ensureEditorTab,
  removeEditorTab,
} from './editorTabs';

export function useOpenNote() {
  const startEditorTransition = inject(startEditorTransitionKey)!;
  const noteLoadController = inject(noteLoadControllerKey)!;

  return async function openNote(note: NoteFileLocation): Promise<boolean> {
    const noteContext = noteFileContextOf(note);
    const tabKey = editorTabKeyOf(noteContext);
    const hadTab = editorTabs.value.some((tab) => tab.key === tabKey);
    ensureEditorTab(noteContext);
    noteLoadController.setName(noteContext.fileName);
    let unlisten: (() => void) | undefined;
    try {
      if (isTauri()) {
        unlisten = await listen<number>('file-load-progress', (event) => {
          noteLoadController.setProgress(event.payload);
        });
      }

      const bodyPromise: Promise<EditorBodyResult> = fileOperations
        .getNoteBody(note, isDebugLoadingEnabled.value)
        .then(
          (body) => ({ content: body.content ?? '' }),
          (error: unknown) => ({ error }),
        );
      storePendingEditorBody(noteContext, bodyPromise);
      await Promise.all([loadEditorComponent(), bodyPromise, preloadEditorBlocks(bodyPromise)]);
      const didNavigate = await startEditorTransition(
        {
          name: 'editor',
          params: { fileName: noteContext.fileName },
          query: {
            ...(noteContext.dir ? { dir: noteContext.dir } : {}),
            ...(noteContext.filePath ? { path: noteContext.filePath } : {}),
            ...(noteContext.draft ? { draft: '1' } : {}),
          },
        },
        () => Promise.resolve(),
      );
      if (!didNavigate) {
        if (!hadTab) removeEditorTab(tabKey);
        return false;
      }
      activateEditorTab(tabKey);
      recordRecentNote(noteContext);
      return true;
    } catch (error) {
      if (!hadTab) removeEditorTab(tabKey);
      throw error;
    } finally {
      unlisten?.();
    }
  };
}
