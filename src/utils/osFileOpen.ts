import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { error as logError } from '@tauri-apps/plugin-log';

import type { NoteFileLocation } from '../fileOperations/types';
import { getErrorMessage } from './getErrorMessage';
import { loadWorkspaceState, rememberExternalNote } from './workspaceStore';

const OPEN_FILE_EVENT = 'mdrf-open-file';
const PENDING_OPEN_COMMAND = 'take_pending_open_file';
const MDRF_EXTENSION = /\.mdrf$/i;
const PATH_SEPARATOR = /[\\/]/;

interface OpenFileRequest {
  id: number;
  path: string;
}

const fileNameOfPath = (path: string): string =>
  (path.split(PATH_SEPARATOR).pop() ?? '').replace(MDRF_EXTENSION, '');

async function rememberOpenedFile(path: string, fileName: string) {
  try {
    // 先加载既有记录，避免直接写设置时覆盖用户已收藏的其他外部笔记
    await loadWorkspaceState();
    await rememberExternalNote({ path, fileName, name: fileName, updatedAt: Date.now() });
  } catch (error) {
    await logError(`记录外部笔记失败：${getErrorMessage(error)}`);
  }
}

let lastHandledId = 0;

type OpenNoteHandler = (note: NoteFileLocation) => Promise<unknown>;

async function openRequest(openNote: OpenNoteHandler, request: OpenFileRequest): Promise<boolean> {
  if (request.id <= lastHandledId) return false;
  lastHandledId = request.id;
  const fileName = fileNameOfPath(request.path);
  if (!MDRF_EXTENSION.test(request.path) || !fileName) return false;
  try {
    await openNote({ kind: 'externalFile', fileName, filePath: request.path });
  } catch (error) {
    await logError(`打开关联笔记失败：${getErrorMessage(error)}`);
    return false;
  }
  await rememberOpenedFile(request.path, fileName);
  return true;
}

// 启动页要在默认画布前优先响应关联文件，所以取出待处理请求交给调用方决定
export async function openPendingOsFile(openNote: OpenNoteHandler): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const pending = await invoke<OpenFileRequest | null>(PENDING_OPEN_COMMAND);
    if (!pending) return false;
    return await openRequest(openNote, pending);
  } catch (error) {
    await logError(`读取启动关联文件失败：${getErrorMessage(error)}`);
    return false;
  }
}

export function watchOsOpenFile(openNote: OpenNoteHandler): () => void {
  if (!isTauri()) return () => undefined;

  let isStopped = false;
  let unlisten: (() => void) | undefined;

  void (async () => {
    unlisten = await listen<OpenFileRequest>(OPEN_FILE_EVENT, (event) => {
      void openRequest(openNote, event.payload);
    });
    if (isStopped) unlisten();
  })();

  return () => {
    isStopped = true;
    unlisten?.();
  };
}
