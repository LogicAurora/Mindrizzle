// 网页端没有 Tauri IPC，笔记文件层退化为 IndexedDB：正文与元信息按结构化克隆存取，不做 tar/压缩
import { buildMdrfBlob, parseMdrfArchive } from './mdrfArchive';
import type {
  ComponentDataFile,
  ComponentDataScope,
  ComponentDataWriteRequest,
  FileOperations,
  NoteMeta,
  RenameNoteRequest,
} from './types';

const DB_NAME = 'mindrizzle-local';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const QUOTA_ERROR_NAME = 'QuotaExceededError';
const FILE_INDEX_KEY = 'mindrizzle:file-index';
const NOTE_KEY_PREFIX = 'mindrizzle:note:';
const COMPONENT_DATA_KEY_PREFIX = 'mindrizzle:component-data:';
const TEST_NOTE_PREFIX = '性能测试_';
const MDRF_EXTENSION = '.mdrf';
const MDRF_EXTENSION_AT_END = /\.mdrf$/i;
const IMPORT_NAME_FORBIDDEN_CHARS = /[\\/:*?"<>|]/g;
const IMPORT_NAME_FALLBACK = '导入的笔记';
const IMPORT_NAME_MAX_ATTEMPTS = 1000;
const FILE_NAME_MAX_LEN = 50;
const COMPONENT_UUID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const COMPONENT_PATH_MAX_LEN = 512;
const COMPONENT_PATH_FORBIDDEN_CHARS = /[\\:*?"<>|\u0000-\u001f]/;
const FILE_NAME_FORBIDDEN_CHARS = /[\\/:*?"<>|]/;
const DRAFT_NOTE_KEY = '__default_draft__';
const DRAFT_TITLE = '默认画布';
// 与后端 resolve_mdrf_file_name 对齐：首字符不得空格，尾字符不得空格或点
const FILE_NAME_EDGE_CHARS = /^ |[ .]$/;
const FILE_NAME_RESERVED = [
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
];

interface NoteRecord {
  meta: NoteMeta;
  content: string;
  updatedAt: number;
}

const noteKeyOf = (fileName: string): string => `${NOTE_KEY_PREFIX}${fileName}`;

let databasePromise: Promise<IDBDatabase> | null = null;
let isPersistenceRequested = false;

// 浏览器默认把站点数据当可驱逐的 best-effort 存储，申请持久化才只在手动清理时删除；被拒只是保持可驱逐，不影响读写
const requestPersistentStorage = (): void => {
  if (isPersistenceRequested) return;
  isPersistenceRequested = true;
  if (typeof navigator.storage?.persist !== 'function') return;
  navigator.storage
    .persisted()
    .then((isPersisted) => (isPersisted ? true : navigator.storage.persist()))
    .catch(() => undefined);
};

const openDatabase = (): Promise<IDBDatabase> => {
  if (databasePromise) return databasePromise;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    // 版本升级时必须同步建表，否则后续事务取不到 objectStore
    request.onupgradeneeded = () => {
      if (request.result.objectStoreNames.contains(STORE_NAME)) return;
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => {
      requestPersistentStorage();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 打开失败'));
  });
  // 打开失败不缓存，下次调用还能重试
  databasePromise = opening.catch((error: unknown) => {
    databasePromise = null;
    throw error;
  });
  return databasePromise;
};

const resolveTransactionError = (transaction: IDBTransaction): Error => {
  if (transaction.error?.name === QUOTA_ERROR_NAME) return new Error('浏览器站点存储空间不足');
  return transaction.error ?? new Error('IndexedDB 事务失败');
};

const runRead = async <T>(key: string): Promise<T | null> => {
  const database = await openDatabase();
  const value = await new Promise<T | undefined>((resolve, reject) => {
    const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 读取失败'));
  });
  return value ?? null;
};

const runWrite = async (action: (store: IDBObjectStore) => void): Promise<void> => {
  const database = await openDatabase();
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    action(transaction.objectStore(STORE_NAME));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(resolveTransactionError(transaction));
    transaction.onabort = () => reject(resolveTransactionError(transaction));
  });
};

const runReadKeys = async (): Promise<IDBValidKey[]> => {
  const database = await openDatabase();
  return new Promise<IDBValidKey[]>((resolve, reject) => {
    const request = database
      .transaction(STORE_NAME, 'readonly')
      .objectStore(STORE_NAME)
      .getAllKeys();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 读取失败'));
  });
};

const readFileIndex = async (): Promise<string[]> =>
  (await runRead<string[]>(FILE_INDEX_KEY)) ?? [];

const writeFileIndex = (fileNames: string[]): Promise<void> =>
  runWrite((store) => store.put(fileNames, FILE_INDEX_KEY));

const readNote = (fileName: string): Promise<NoteRecord | null> =>
  runRead<NoteRecord>(noteKeyOf(fileName));

const writeNote = (fileName: string, note: NoteRecord): Promise<void> =>
  runWrite((store) => store.put(note, noteKeyOf(fileName)));

const padNumber = (value: number): string => String(value).padStart(2, '0');

const buildDefaultFileName = (): string => {
  const now = new Date();
  const date = [now.getFullYear(), padNumber(now.getMonth() + 1), padNumber(now.getDate())].join(
    '-',
  );
  const time = [
    padNumber(now.getHours()),
    padNumber(now.getMinutes()),
    padNumber(now.getSeconds()),
  ].join('-');
  return `我的笔记_${date}_${time}`;
};

const resolveFileName = (fileName: string): string => {
  const resolved = fileName === '' ? buildDefaultFileName() : fileName;
  if (resolved.length > FILE_NAME_MAX_LEN || FILE_NAME_EDGE_CHARS.test(resolved)) {
    throw new Error('文件名过长或首尾含非法字符');
  }
  if (FILE_NAME_FORBIDDEN_CHARS.test(resolved)) {
    throw new Error('文件名不能包含 \\ / : * ? " < > | 等字符');
  }
  if (FILE_NAME_RESERVED.includes(resolved.toUpperCase())) {
    throw new Error('文件名不能是系统保留设备名');
  }
  return resolved;
};

const requireNote = async (fileName: string): Promise<{ resolved: string; note: NoteRecord }> => {
  const resolved = resolveFileName(fileName);
  const note = await readNote(resolved);
  if (!note) throw new Error('文件不存在或者是个目录');
  return { resolved, note };
};

const fileKeyOf = (location: { kind: string; fileName?: string }): string =>
  location.kind === 'draft' ? DRAFT_NOTE_KEY : (location.fileName ?? '');

const emptyDraftRecord = (): NoteRecord => ({
  meta: { title: DRAFT_TITLE, description: '', tag: [] },
  content: '',
  updatedAt: Date.now(),
});

const ensureDraftRecord = async (): Promise<NoteRecord> => {
  const existing = await readNote(DRAFT_NOTE_KEY);
  if (existing) return existing;
  const record = emptyDraftRecord();
  await writeNote(DRAFT_NOTE_KEY, record);
  return record;
};

const readLocationNote = async (location: { kind: string; fileName?: string }) => {
  const key = fileKeyOf(location);
  if (location.kind === 'draft') return ensureDraftRecord();
  const { note } = await requireNote(key);
  return note;
};

const fetchFileList = (): Promise<string[]> => readFileIndex();

// 后端只比对磁盘占用，故此处同样只看索引里是否已存在
const isFileNameValid = async (fileName: string): Promise<boolean> =>
  !(await readFileIndex()).includes(fileName);

const getFileMeta = async (fileName: string): Promise<NoteMeta & { updatedAt: number }> => {
  const { note } = await requireNote(fileName);
  // 旧存档无 updatedAt，故容忍缺失
  return { ...note.meta, updatedAt: note.updatedAt ?? 0 };
};

const getFileBody = async (fileName: string): Promise<{ content: string }> => ({
  content: (await requireNote(fileName)).note.content,
});

const setFileBody = async (fileName: string, content: string): Promise<void> => {
  const { resolved, note } = await requireNote(fileName);
  await writeNote(resolved, { ...note, content, updatedAt: Date.now() });
};

const setFileMeta = async (fileName: string, meta: NoteMeta): Promise<void> => {
  const { resolved, note } = await requireNote(fileName);
  await writeNote(resolved, { ...note, meta, updatedAt: Date.now() });
};

const createFile = async (meta: NoteMeta, fileName: string): Promise<string> => {
  const resolved = resolveFileName(fileName);
  if (await readNote(resolved)) throw new Error('同名文件已存在');
  await writeNote(resolved, { meta, content: '', updatedAt: Date.now() });
  await writeFileIndex([...(await readFileIndex()), resolved]);
  return resolved;
};

// 调试页清空测试存档用；这个库只存放本模块写入的键
export const clearLocalNotes = (): Promise<void> => runWrite((store) => store.clear());

// 列表性能测试样本：整批样本与索引共用一个事务，样本数大时也不至于反复提交
export const createTestNotes = async (count: number): Promise<string[]> => {
  const existing = new Set(await readFileIndex());
  const fileNames = Array.from({ length: count }, (_, index) => `${TEST_NOTE_PREFIX}${index}`);
  const updatedAt = Date.now();
  await runWrite((store) => {
    fileNames.forEach((fileName) => {
      if (existing.has(fileName)) return;
      store.put(
        {
          meta: {
            title: fileName,
            description: '便签集列表性能测试样本',
            tag: ['测试'],
          },
          content: '',
          updatedAt,
        },
        noteKeyOf(fileName),
      );
    });
    const merged = [...existing, ...fileNames.filter((name) => !existing.has(name))];
    store.put(merged, FILE_INDEX_KEY);
  });
  return fileNames;
};

export const clearTestNotes = async (): Promise<number> => {
  const fileNames = await readFileIndex();
  const testNames = fileNames.filter((name) => name.startsWith(TEST_NOTE_PREFIX));
  const remaining = fileNames.filter((name) => !name.startsWith(TEST_NOTE_PREFIX));
  await runWrite((store) => {
    testNames.forEach((name) => store.delete(noteKeyOf(name)));
    store.put(remaining, FILE_INDEX_KEY);
  });
  return testNames.length;
};

// 笔记 + 组件一条键，值是该组件所有文件的 base64 映射；路径层级直接存在键名字符串里
interface ComponentScope {
  key: string;
  uuid: string;
}

const resolveComponentScope = (request: ComponentDataScope): ComponentScope => {
  const fileName = resolveFileName(fileKeyOf(request.location));
  const uuid = request.uuid;
  if (!COMPONENT_UUID_PATTERN.test(uuid)) throw new Error('组件 UUID 非法');
  return { key: `${COMPONENT_DATA_KEY_PREFIX}${fileName}:${uuid}`, uuid };
};

// 浏览器端没有真实路径，入口校验仍与后端保持一致，避免两端行为漂移
const resolveComponentFile = (request: ComponentDataFile): ComponentScope & { path: string } => {
  const scope = resolveComponentScope(request);
  const path = request.path;
  const hasBadSegment =
    path === '' ||
    path.length > COMPONENT_PATH_MAX_LEN ||
    COMPONENT_PATH_FORBIDDEN_CHARS.test(path) ||
    path.split('/').some((segment) => segment === '' || segment === '.' || segment === '..');
  if (hasBadSegment) throw new Error('组件数据路径为空或含非法片段');
  return { ...scope, path };
};

const readComponentFiles = async (key: string): Promise<Record<string, string>> =>
  (await runRead<Record<string, string>>(key)) ?? {};

const writeComponentFiles = (key: string, files: Record<string, string>): Promise<void> =>
  runWrite((store) => store.put(files, key));

const listComponentFiles = async (request: ComponentDataScope): Promise<string[]> => {
  const { key } = resolveComponentScope(request);
  return Object.keys(await readComponentFiles(key)).sort();
};

const readComponentFile = async (request: ComponentDataFile): Promise<string> => {
  const { key, path } = resolveComponentFile(request);
  const content = (await readComponentFiles(key))[path];
  if (content === undefined) throw new Error('组件数据文件不存在');
  return content;
};

const writeComponentFile = async (request: ComponentDataWriteRequest): Promise<void> => {
  const { key, path } = resolveComponentFile(request);
  const files = await readComponentFiles(key);
  files[path] = request.contentBase64;
  await writeComponentFiles(key, files);
};

const deleteComponentFile = async (request: ComponentDataFile): Promise<void> => {
  const { key, path } = resolveComponentFile(request);
  const files = await readComponentFiles(key);
  if (!(path in files)) return;
  delete files[path];
  if (Object.keys(files).length) await writeComponentFiles(key, files);
  else await runWrite((store) => store.delete(key));
};

const componentFileExists = async (request: ComponentDataFile): Promise<boolean> => {
  const { key, path } = resolveComponentFile(request);
  return path in (await readComponentFiles(key));
};

const readComponentData = async (
  fileName: string,
): Promise<Record<string, Record<string, string>>> => {
  const prefix = `${COMPONENT_DATA_KEY_PREFIX}${fileName}:`;
  const keys = await runReadKeys();
  const scopes: Record<string, Record<string, string>> = {};
  for (const key of keys) {
    if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
    const files = await readComponentFiles(key);
    scopes[key.slice(prefix.length)] = files;
  }
  return scopes;
};

const triggerDownload = (blob: Blob, fileName: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // 立刻 revoke 会让部分浏览器的下载被取消，所以推到下一轮事件循环
  setTimeout(() => URL.revokeObjectURL(url), 0);
};

export const exportLocalNoteMdrf = async (fileName: string): Promise<string> => {
  const { resolved, note } = await requireNote(fileName);
  const blob = await buildMdrfBlob({
    meta: note.meta,
    content: note.content,
    componentData: await readComponentData(resolved),
  });
  const downloadName = `${resolved}${MDRF_EXTENSION}`;
  triggerDownload(blob, downloadName);
  return downloadName;
};

const sanitizeImportName = (raw: string): string => {
  const cleaned = raw
    .replace(IMPORT_NAME_FORBIDDEN_CHARS, '_')
    .replace(/^ +/, '')
    .replace(/[ .]+$/, '')
    .slice(0, FILE_NAME_MAX_LEN);
  return cleaned || IMPORT_NAME_FALLBACK;
};

// 导入不覆盖已有笔记（含未入工作区的外部副本），同名时追加序号
const allocateImportName = async (preferred: string): Promise<string> => {
  const base = sanitizeImportName(preferred);
  if (!(await readNote(base))) return base;
  for (let attempt = 2; attempt < IMPORT_NAME_MAX_ATTEMPTS; attempt++) {
    const suffix = `_${attempt}`;
    const candidate = `${base.slice(0, FILE_NAME_MAX_LEN - suffix.length)}${suffix}`;
    if (!(await readNote(candidate))) return candidate;
  }
  throw new Error('同名笔记过多，导入失败');
};

export const importLocalNoteMdrf = async (file: File): Promise<string> => {
  const archive = await parseMdrfArchive(await file.arrayBuffer());
  const fallbackName = file.name.replace(MDRF_EXTENSION_AT_END, '');
  const fileName = await allocateImportName(archive.meta.title || fallbackName);
  const note: NoteRecord = {
    meta: { ...archive.meta, title: archive.meta.title || fileName },
    content: archive.content,
    updatedAt: Date.now(),
  };
  await runWrite((store) => store.put(note, noteKeyOf(fileName)));
  const scopes = Object.entries(archive.componentData);
  await Promise.all(
    scopes.map(([uuid, files]) =>
      runWrite((store) => store.put(files, `${COMPONENT_DATA_KEY_PREFIX}${fileName}:${uuid}`)),
    ),
  );
  return fileName;
};

// 外部笔记先不进工作区索引，用户点「移动到工作区」时才收录
export const moveLocalNoteToWorkspace = async (fileName: string): Promise<void> => {
  const { resolved } = await requireNote(fileName);
  const fileNames = await readFileIndex();
  if (fileNames.includes(resolved)) return;
  await writeFileIndex([...fileNames, resolved]);
};

// 组件数据的键里嵌着笔记名，改名/复制必须连同这些键一起搬走
const componentKeyPrefixOf = (fileName: string): string =>
  `${COMPONENT_DATA_KEY_PREFIX}${fileName}:`;

const staleComponentKeysOf = async (fileName: string): Promise<IDBValidKey[]> => {
  const prefix = componentKeyPrefixOf(fileName);
  const keys = await runReadKeys();
  return keys.filter((key) => typeof key === 'string' && key.startsWith(prefix));
};

const transferNote = async (source: string, target: string, isMove: boolean): Promise<void> => {
  const { note } = await requireNote(source);
  if (await readNote(target)) throw new Error('同名文件已存在');
  const componentData = await readComponentData(source);
  const fileNames = await readFileIndex();
  const staleKeys = await staleComponentKeysOf(source);
  await runWrite((store) => {
    store.put(note, noteKeyOf(target));
    Object.entries(componentData).forEach(([uuid, files]) =>
      store.put(files, `${componentKeyPrefixOf(target)}${uuid}`),
    );
    if (!isMove) return;
    store.delete(noteKeyOf(source));
    staleKeys.forEach((key) => store.delete(key));
  });
  if (!fileNames.includes(source)) return;
  await writeFileIndex(
    isMove ? fileNames.map((name) => (name === source ? target : name)) : [...fileNames, target],
  );
};

const deleteLocalNoteFile = async (fileName: string): Promise<void> => {
  const { resolved } = await requireNote(fileName);
  const staleKeys = await staleComponentKeysOf(resolved);
  await runWrite((store) => {
    store.delete(noteKeyOf(resolved));
    staleKeys.forEach((key) => store.delete(key));
  });
  await writeFileIndex((await readFileIndex()).filter((name) => name !== resolved));
};

export const browserFileOperations: FileOperations = {
  fetchFileNames: () => fetchFileList(),
  isFileNameAvailable: (fileName) => isFileNameValid(fileName),
  getNoteMeta: async (location) => {
    const note = await readLocationNote(location);
    return { ...note.meta, updatedAt: note.updatedAt ?? 0 };
  },
  getNoteBody: async (location) => ({ content: (await readLocationNote(location)).content }),
  setNoteBody: async (location, content) => {
    const key = fileKeyOf(location);
    const note = await readLocationNote(location);
    await writeNote(key, { ...note, content, updatedAt: Date.now() });
  },
  setNoteMeta: async (location, meta) => {
    const key = fileKeyOf(location);
    const note = await readLocationNote(location);
    await writeNote(key, { ...note, meta, updatedAt: Date.now() });
  },
  createNote: ({ fileName, meta }) => createFile(meta, fileName),
  moveNote: async () => {
    throw new Error('网页端只有默认工作区，无法跨工作区移动');
  },
  moveExternalNote: async () => {
    throw new Error('网页端不支持移动本地文件');
  },
  deleteNote: (location) => {
    if (location.kind === 'draft') return Promise.reject(new Error('默认画布不可删除'));
    return deleteLocalNoteFile(location.fileName);
  },
  copyNote: async ({ location, newFileName }) => {
    const target = resolveFileName(newFileName);
    await transferNote(resolveFileName(fileKeyOf(location)), target, false);
    return target;
  },
  saveNoteAs: async ({ location, fileName, meta }) => {
    const sourceKey = fileKeyOf(location);
    if (location.kind === 'draft') await ensureDraftRecord();
    const target = resolveFileName(fileName);
    if (await readNote(target)) throw new Error('同名文件已存在');
    const { note } = await requireNote(sourceKey);
    const componentData = await readComponentData(sourceKey);
    await runWrite((store) => {
      store.put({ ...note, meta, updatedAt: Date.now() }, noteKeyOf(target));
      Object.entries(componentData).forEach(([uuid, files]) =>
        store.put(files, `${componentKeyPrefixOf(target)}${uuid}`),
      );
    });
    const fileNames = await readFileIndex();
    if (!fileNames.includes(target)) await writeFileIndex([...fileNames, target]);
    return target;
  },
  resetDefaultDraft: async () => {
    const staleKeys = await staleComponentKeysOf(DRAFT_NOTE_KEY);
    await runWrite((store) => {
      store.put(emptyDraftRecord(), noteKeyOf(DRAFT_NOTE_KEY));
      staleKeys.forEach((key) => store.delete(key));
    });
  },
  renameNote: async ({ location, newFileName, meta }: RenameNoteRequest) => {
    const source = resolveFileName(fileKeyOf(location));
    const target = resolveFileName(newFileName);
    if (target === source) return target;
    await transferNote(source, target, true);
    if (meta) await setFileMeta(target, meta);
    return target;
  },
  listComponentDataFiles: listComponentFiles,
  readComponentDataFile: readComponentFile,
  writeComponentDataFile: writeComponentFile,
  deleteComponentDataFile: deleteComponentFile,
  componentDataFileExists: componentFileExists,
  exportComponentDataFile: async () => {
    throw new Error('网页端不支持将组件数据直接导出到本地路径');
  },
};
