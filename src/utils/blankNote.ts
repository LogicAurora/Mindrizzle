import { fileOperations, workspaceLocationOf, type NoteFileLocation } from '../fileOperations';
import { invalidateNoteSetEntries } from './noteSetStore';

const padTwo = (value: number): string => String(value).padStart(2, '0');

const dateLabel = (date: Date): string =>
  `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())}`;

const pendingBlankNotes = new Set<string>();

const pendingKeyOf = (location: NoteFileLocation): string | null => {
  if (location.kind !== 'workspace') return null;
  const dir = location.workspace.kind === 'custom' ? location.workspace.dir : '';
  return `${dir}\u0000${location.fileName}`;
};

export function isPendingBlankNote(location: NoteFileLocation): boolean {
  const key = pendingKeyOf(location);
  return key !== null && pendingBlankNotes.has(key);
}

export function clearPendingBlankNote(location: NoteFileLocation): void {
  const key = pendingKeyOf(location);
  if (key) pendingBlankNotes.delete(key);
}

export async function createBlankNoteLocation(dir?: string): Promise<NoteFileLocation> {
  const workspace = workspaceLocationOf(dir);
  const fileName = await fileOperations.createNote({
    fileName: '',
    workspace,
    meta: {
      title: `未命名笔记 ${dateLabel(new Date())}`,
      description: '',
      tag: [],
    },
  });
  invalidateNoteSetEntries();
  const location: NoteFileLocation = { kind: 'workspace', fileName, workspace };
  const key = pendingKeyOf(location);
  if (key) pendingBlankNotes.add(key);
  return location;
}
