import { invoke, isTauri } from '@tauri-apps/api/core';

import { browserFileOperations } from './browserStore';
import type {
  ComponentDataExportRequest,
  ComponentDataFile,
  ComponentDataScope,
  ComponentDataWriteRequest,
  CopyNoteRequest,
  CreateNoteRequest,
  ExternalNoteMoveRequest,
  FileOperations,
  MoveNoteRequest,
  NoteFileLocation,
  RenameNoteRequest,
  SaveNoteAsRequest,
} from './types';
import { rememberTags } from '../utils/tagStore';
import { recordFileActivity } from '../utils/homeActivity';

const route = <T>(native: () => Promise<T>, browser: () => Promise<T>) =>
  isTauri() ? native() : browser();

export const fileOperations: FileOperations = {
  fetchFileNames: (workspace) =>
    route(
      () => invoke<string[]>('fetch_file_list', { request: { workspace } }),
      () => browserFileOperations.fetchFileNames(workspace),
    ),
  isFileNameAvailable: (fileName, workspace) =>
    route(
      () => invoke<boolean>('is_file_name_valid', { request: { fileName, workspace } }),
      () => browserFileOperations.isFileNameAvailable(fileName, workspace),
    ),
  getNoteMeta: (location) =>
    route(
      () => invoke('get_mdr_file_meta', { request: { location } }),
      () => browserFileOperations.getNoteMeta(location),
    ),
  getNoteBody: (location, debugProgress) =>
    route(
      () => invoke('get_mdr_file_body', { request: { location, debugProgress } }),
      () => browserFileOperations.getNoteBody(location, debugProgress),
    ),
  setNoteBody: async (location, content, options) => {
    await route(
      () => invoke('set_mdr_file_body', { request: { location, content } }),
      () => browserFileOperations.setNoteBody(location, content, options),
    );
    if (options?.recordActivity !== false) recordFileActivity('modified');
  },
  setNoteMeta: async (location, meta) => {
    await route(
      () => invoke('set_mdr_file_meta', { request: { location, meta } }),
      () => browserFileOperations.setNoteMeta(location, meta),
    );
    recordFileActivity('modified');
  },
  createNote: (request: CreateNoteRequest) => {
    rememberTags(request.meta.tag ?? []);
    return route(
      () => invoke<string>('create_mdr_file', { request }),
      () => browserFileOperations.createNote(request),
    ).then((fileName) => {
      recordFileActivity('created');
      return fileName;
    });
  },
  moveNote: (request: MoveNoteRequest) =>
    route(
      () => invoke<string>('move_mdr_file', { request }),
      () => browserFileOperations.moveNote(request),
    ),
  moveExternalNote: (request: ExternalNoteMoveRequest) =>
    route(
      () => invoke<string>('move_mdr_file', { request }),
      () => browserFileOperations.moveExternalNote(request),
    ),
  deleteNote: async (location: NoteFileLocation) => {
    await route(
      () => invoke('delete_mdrf_file', { request: { location } }),
      () => browserFileOperations.deleteNote(location),
    );
    recordFileActivity('deleted');
  },
  copyNote: (request: CopyNoteRequest) =>
    route(
      () => invoke<string>('copy_mdrf_file', { request }),
      () => browserFileOperations.copyNote(request),
    ).then((fileName) => {
      recordFileActivity('created');
      return fileName;
    }),
  saveNoteAs: (request: SaveNoteAsRequest) =>
    route(
      () => invoke<string>('save_mdr_file_as', { request }),
      () => browserFileOperations.saveNoteAs(request),
    ).then((fileName) => {
      recordFileActivity('created');
      return fileName;
    }),
  resetDefaultDraft: () =>
    route(
      () => invoke<void>('reset_default_draft'),
      () => browserFileOperations.resetDefaultDraft(),
    ),
  renameNote: async (request: RenameNoteRequest) => {
    const fileName = await route(
      () => invoke<string>('rename_mdrf_file', { request }),
      () => browserFileOperations.renameNote(request),
    );
    recordFileActivity('modified');
    return fileName;
  },
  listComponentDataFiles: (scope: ComponentDataScope) =>
    route(
      () => invoke<string[]>('list_component_data_files', { request: scope }),
      () => browserFileOperations.listComponentDataFiles(scope),
    ),
  readComponentDataFile: (file: ComponentDataFile) =>
    route(
      () => invoke<string>('read_component_data_file', { request: file }),
      () => browserFileOperations.readComponentDataFile(file),
    ),
  writeComponentDataFile: (file: ComponentDataWriteRequest) =>
    route(
      () => invoke('write_component_data_file', { request: file }),
      () => browserFileOperations.writeComponentDataFile(file),
    ),
  deleteComponentDataFile: (file: ComponentDataFile) =>
    route(
      () => invoke('delete_component_data_file', { request: file }),
      () => browserFileOperations.deleteComponentDataFile(file),
    ),
  componentDataFileExists: (file: ComponentDataFile) =>
    route(
      () => invoke<boolean>('component_data_file_exists', { request: file }),
      () => browserFileOperations.componentDataFileExists(file),
    ),
  exportComponentDataFile: (file: ComponentDataExportRequest) =>
    route(
      () => invoke('export_component_data_file', { request: file }),
      () => browserFileOperations.exportComponentDataFile(file),
    ),
};

export {
  clearLocalNotes,
  clearTestNotes,
  createTestNotes,
  exportLocalNoteMdrf,
  importLocalNoteMdrf,
  moveLocalNoteToWorkspace,
} from './browserStore';

export {
  isValidNoteFileName,
  NOTE_FILE_NAME_MAX_LEN,
  NOTE_FILE_NAME_RULE_HINT,
} from './noteFileName';

export {
  DEFAULT_DRAFT_FILE_NAME,
  noteFileContextOf,
  noteFileLocationOf,
  workspaceLocationOf,
} from './types';

export type {
  ComponentDataExportRequest,
  ComponentDataFile,
  ComponentDataScope,
  ComponentDataWriteRequest,
  CopyNoteRequest,
  CreateNoteRequest,
  ExternalNoteMoveRequest,
  NoteBody,
  NoteFileLocation,
  NoteFileContext,
  NoteMeta,
  NoteMetaView,
  RenameNoteRequest,
  SaveNoteAsRequest,
  SetNoteBodyOptions,
  WorkspaceLocation,
} from './types';
