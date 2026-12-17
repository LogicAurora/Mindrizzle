type EditorFlushHandler = () => Promise<boolean>;

let activeFlushHandler: EditorFlushHandler | null = null;

export function registerEditorFlush(handler: EditorFlushHandler): () => void {
  activeFlushHandler = handler;
  return () => {
    if (activeFlushHandler === handler) activeFlushHandler = null;
  };
}

export async function flushActiveEditor(): Promise<boolean> {
  if (!activeFlushHandler) return true;
  try {
    return await activeFlushHandler();
  } catch {
    return false;
  }
}
