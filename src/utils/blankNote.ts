import { fileOperations, workspaceLocationOf, type NoteFileLocation } from '../fileOperations';
import { invalidateNoteSetEntries } from './noteSetStore';

const padTwo = (value: number): string => String(value).padStart(2, '0');

const dateLabel = (date: Date): string =>
  `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())}`;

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
  return { kind: 'workspace', fileName, workspace };
}
