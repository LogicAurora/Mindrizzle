export type WorkspaceLocation = { kind: 'default' } | { kind: 'custom'; dir: string };

export type NoteFileLocation =
  | { kind: 'workspace'; fileName: string; workspace: WorkspaceLocation }
  | { kind: 'externalFile'; fileName: string; filePath: string }
  | { kind: 'draft' };

// 草稿固定落在应用配置目录的 default.mdrf，前端用固定名参与路由与组件数据 URL
export const DEFAULT_DRAFT_FILE_NAME = 'default';

export interface NoteFileContext {
  fileName: string;
  dir?: string;
  filePath?: string;
  draft?: boolean;
}

export const workspaceLocationOf = (dir?: string): WorkspaceLocation =>
  dir ? { kind: 'custom', dir } : { kind: 'default' };

export const noteFileLocationOf = ({
  fileName,
  dir,
  filePath,
  draft,
}: NoteFileContext): NoteFileLocation => {
  if (filePath) return { kind: 'externalFile', fileName, filePath };
  if (draft) return { kind: 'draft' };
  return { kind: 'workspace', fileName, workspace: workspaceLocationOf(dir) };
};

export const noteFileContextOf = (location: NoteFileLocation): NoteFileContext => {
  if (location.kind === 'draft') {
    return { fileName: DEFAULT_DRAFT_FILE_NAME, draft: true };
  }
  if (location.kind === 'externalFile') {
    return { fileName: location.fileName, filePath: location.filePath };
  }
  return {
    fileName: location.fileName,
    ...(location.workspace.kind === 'custom' ? { dir: location.workspace.dir } : {}),
  };
};

export interface NoteMeta {
  title: string;
  description: string;
  tag: string[];
}

export interface NoteMetaView extends NoteMeta {
  updatedAt: number;
}

export interface NoteBody {
  content: string;
}

export interface CreateNoteRequest {
  fileName: string;
  meta: NoteMeta;
  workspace: WorkspaceLocation;
}

export interface MoveNoteRequest {
  location: NoteFileLocation;
  workspace: WorkspaceLocation;
}

export interface ExternalNoteMoveRequest {
  location: NoteFileLocation;
  workspace: WorkspaceLocation;
}

export interface RenameNoteRequest {
  location: NoteFileLocation;
  newFileName: string;
  meta?: NoteMeta;
}

export interface CopyNoteRequest {
  location: NoteFileLocation;
  newFileName: string;
}

export interface SaveNoteAsRequest {
  location: NoteFileLocation;
  workspace: WorkspaceLocation;
  fileName: string;
  meta: NoteMeta;
}

export interface SetNoteBodyOptions {
  recordActivity?: boolean;
}

export interface ComponentDataScope {
  location: NoteFileLocation;
  uuid: string;
}

export interface ComponentDataFile extends ComponentDataScope {
  path: string;
}

export interface ComponentDataWriteRequest extends ComponentDataFile {
  contentBase64: string;
}

export interface ComponentDataExportRequest extends ComponentDataFile {
  targetPath: string;
}

export interface FileOperations {
  fetchFileNames(workspace: WorkspaceLocation): Promise<string[]>;
  isFileNameAvailable(fileName: string, workspace: WorkspaceLocation): Promise<boolean>;
  getNoteMeta(location: NoteFileLocation): Promise<NoteMetaView>;
  getNoteBody(location: NoteFileLocation, debugProgress?: boolean | null): Promise<NoteBody>;
  setNoteBody(
    location: NoteFileLocation,
    content: string,
    options?: SetNoteBodyOptions,
  ): Promise<void>;
  setNoteMeta(location: NoteFileLocation, meta: NoteMeta): Promise<void>;
  createNote(request: CreateNoteRequest): Promise<string>;
  moveNote(request: MoveNoteRequest): Promise<string>;
  moveExternalNote(request: ExternalNoteMoveRequest): Promise<string>;
  deleteNote(location: NoteFileLocation): Promise<void>;
  copyNote(request: CopyNoteRequest): Promise<string>;
  saveNoteAs(request: SaveNoteAsRequest): Promise<string>;
  resetDefaultDraft(): Promise<void>;
  renameNote(request: RenameNoteRequest): Promise<string>;
  listComponentDataFiles(scope: ComponentDataScope): Promise<string[]>;
  readComponentDataFile(file: ComponentDataFile): Promise<string>;
  writeComponentDataFile(file: ComponentDataWriteRequest): Promise<void>;
  deleteComponentDataFile(file: ComponentDataFile): Promise<void>;
  componentDataFileExists(file: ComponentDataFile): Promise<boolean>;
  exportComponentDataFile(file: ComponentDataExportRequest): Promise<void>;
}
