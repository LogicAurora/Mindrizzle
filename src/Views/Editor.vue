<template>
  <v-sheet class="editor-wrapper">
    <!-- md3 给 VBtn 默认 color=primary，VToolbar 只清自己子树内的按钮；teleport 出去的得自己写 color -->
    <Teleport v-if="!noteRef.draft" to="#title-left-actions" defer>
      <v-btn
        :icon="mdiExitToApp"
        color="white"
        variant="text"
        title="返回便签集"
        @click="router.push('/set')"
      />
    </Teleport>
    <Teleport to="#toolbar-actions" defer>
      <span class="editor-save-status" :class="`editor-save-status--${saveStatus}`">
        {{ saveStatusLabel }}
      </span>
      <v-btn
        :loading="isSaving"
        :icon="mdiContentSave"
        color="white"
        variant="text"
        title="立即保存"
        @click="save"
      />
    </Teleport>
    <Teleport to="#toolbar-actions" defer>
      <v-menu location="bottom end">
        <template #activator="{ props: menuProps }">
          <v-btn
            v-bind="menuProps"
            :icon="mdiDotsVertical"
            color="white"
            variant="text"
            title="更多操作"
          />
        </template>
        <v-list density="compact" min-width="200">
          <v-list-item :prepend-icon="mdiInformationOutline" @click="openDetail">
            <v-list-item-title>编辑信息</v-list-item-title>
          </v-list-item>
          <v-list-item :prepend-icon="mdiContentSave" @click="openSaveAs">
            <v-list-item-title>另存为…</v-list-item-title>
          </v-list-item>
          <v-divider class="my-1" />
          <v-list-item :prepend-icon="mdiLanguageHtml5" @click="openExport('html')">
            <v-list-item-title>导出为 HTML</v-list-item-title>
            <v-list-item-subtitle>只读画布，可平移缩放</v-list-item-subtitle>
          </v-list-item>
          <v-list-item :prepend-icon="mdiFilePdfBox" @click="openExport('pdf')">
            <v-list-item-title>导出为 PDF</v-list-item-title>
            <v-list-item-subtitle>带分页导出预览</v-list-item-subtitle>
          </v-list-item>
          <template v-if="noteRef.draft">
            <v-divider class="my-1" />
            <v-list-item :prepend-icon="mdiDeleteOutline" @click="isClearDraftOpen = true">
              <v-list-item-title>清空默认画布</v-list-item-title>
            </v-list-item>
          </template>
        </v-list>
      </v-menu>
    </Teleport>

    <EditorTabs @select="onSelectTab" @close="onCloseTab" />
    <MdrCanvas ref="MdrCRef" />
    <CanvasStatusBar
      :interaction-state="interactionState"
      :is-edit-mode="isEditMode"
      :selected-count="selectionCount"
      :annotation-tool="annotationTool"
      :is-dropping-into-rich-text="isDroppingIntoRichText"
      :block-hint="selectedBlockHint?.text ?? null"
      :block-hint-icon="selectedBlockHint?.icon ?? null"
    />
    <CanvasSideToolbar
      :is-edit-mode="isEditMode"
      :can-delete="canOperateSelection"
      :can-copy="canOperateSelection"
      :can-paste="isEditMode && clipboardEntries.length > 0"
      :clipboard="clipboardEntries"
      :zoom="zoom"
      :is-annotation-mode="annotationMode"
      @toggle-edit="toggleEditMode"
      @delete="deleteSelected"
      @copy="copySelectedBlocks"
      @paste="pasteEntry"
      @set-zoom="setZoom"
      @toggle-annotation="toggleAnnotationMode"
    />

    <AddBlockPicker
      v-if="!hasSelection && MdrCRef?.isEditMode && !annotationMode"
      :options="addOptions"
      :model-value="addIdx"
      :visible="true"
      @update:model-value="onSelectAdd"
    />

    <v-snackbar
      :prepend-icon="mdiCheck"
      color="success"
      location="top"
      v-model="saved"
      timeout="1500"
    >
      保存成功
    </v-snackbar>
    <v-snackbar v-model="isHintOpen" location="top" timeout="2500">
      {{ hint }}
    </v-snackbar>
    <v-snackbar
      v-if="!isLeaveDialogOpen"
      v-model="saveFailed"
      color="error"
      location="top"
      timeout="4000"
    >
      保存失败：{{ saveError }}
    </v-snackbar>

    <ExportNoteDialog
      v-model="exportOpen"
      :mode="exportMode"
      :note="noteRef"
      :title="noteMeta?.title || noteRef.fileName"
      :snapshot-provider="captureExportSnapshot"
    />
    <NoteDetailDialog
      :is-open="isDetailOpen"
      :note="detailTarget"
      @update:close="isDetailOpen = $event.status"
      @saved="onDetailSaved"
    />
    <SaveAsDialog
      :is-open="isSaveAsOpen"
      :default-name="saveAsDefaultName"
      :is-saving="isSaveAsSaving"
      :error-message="saveAsError"
      @update:close="isSaveAsOpen = $event.status"
      @submit="submitSaveAs"
    />

    <v-dialog v-model="isLeaveDialogOpen" max-width="420" persistent>
      <v-card>
        <v-card-title>{{ leaveDialogTitle }}</v-card-title>
        <v-card-text>
          {{ leaveDialogText }}
          <p v-if="saveError" class="text-error text-caption mt-2">保存失败：{{ saveError }}</p>
        </v-card-text>
        <v-card-actions>
          <v-btn :disabled="isPromptBusy" @click="cancelPrompt"> 继续编辑 </v-btn>
          <v-spacer />
          <v-btn color="error" :disabled="isPromptBusy" @click="discardPrompt"> 不保存 </v-btn>
          <v-btn color="primary" :loading="isPromptBusy" @click="savePrompt">
            {{ promptSaveLabel }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isClearDraftOpen" max-width="420">
      <v-card>
        <v-card-title>清空默认画布？</v-card-title>
        <v-card-text>当前默认画布内容会被清空，此操作不可撤销。</v-card-text>
        <v-card-actions>
          <v-btn variant="text" @click="isClearDraftOpen = false">取消</v-btn>
          <v-spacer />
          <v-btn color="error" variant="text" @click="clearDraft">清空</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-sheet>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted, onUnmounted, computed, watch, inject } from 'vue';
import {
  mdiCheck,
  mdiContentSave,
  mdiDeleteOutline,
  mdiDotsVertical,
  mdiExitToApp,
  mdiFilePdfBox,
  mdiInformationOutline,
  mdiLanguageHtml5,
} from '@mdi/js';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { error as logError } from '@tauri-apps/plugin-log';
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router';
import MdrCanvas from '../Controls/Canvas/Core/MdrCanvas.vue';
import CanvasStatusBar from '../Controls/Canvas/CanvasStatusBar.vue';
import type { CanvasInteractionState } from '../Controls/Canvas/Core/canvasInteractionState.ts';
import type { AnnotationTool } from '../Controls/Canvas/Core/annotationModel.ts';
import AddBlockPicker from '../Controls/Canvas/AddBlockPicker.vue';
import EditorTabs from '../Controls/EditorTabs.vue';
import ExportNoteDialog from '../Controls/ExportNoteDialog.vue';
import NoteDetailDialog, { type NoteDetailTarget } from '../Controls/NoteDetailDialog.vue';
import SaveAsDialog, { type SaveAsPayload } from '../Controls/SaveAsDialog.vue';
import CanvasSideToolbar from '../Controls/Canvas/CanvasToolbar.vue';
import {
  clipboardEntries,
  loadClipboardEntries,
  pushClipboardEntry,
  type ClipboardEntry,
} from '../utils/blockClipboard';
import { CANVAS_COMPONENTS } from '../Controls/Canvas/Registry/canvasComponents.ts';
import { isDeveloperMode } from '../utils/developerMode';
import { screenToContent } from '../utils/canvasCoords';
import {
  fileOperations,
  noteFileContextOf,
  noteFileLocationOf,
  type NoteFileLocation,
  type NoteMetaView,
} from '../fileOperations';
import { invokeCommand } from '../utils/invoke';
import { getErrorMessage } from '../utils/getErrorMessage.ts';
import { preloadNoteBlocks } from '../utils/editorPreload';
import { takePendingEditorBody, type EditorNoteRef } from '../utils/editorRoute';
import { invalidateNoteSetEntries, touchNoteSetUpdatedAt } from '../utils/noteSetStore';
import { setCurrentNote } from '../utils/noteContext';
import { isDebugLoadingEnabled, noteLoadControllerKey } from '../utils/routeTransition';
import type { ExportCanvasSnapshot, ExportFormat } from '../utils/noteExport/types';
import { useHotkey } from 'vuetify';
import {
  activateEditorTab,
  activeTabKey,
  editorTabKeyOf,
  editorTabs,
  ensureEditorTab,
  getTabSnapshot,
  isEditorTabUnsaved,
  removeEditorTab,
  renameEditorTab,
  setEditorTabTitle,
  setEditorTabUnsaved,
  setTabSnapshot,
  type EditorTab,
} from '../utils/editorTabs';
import { registerEditorFlush } from '../utils/editorFlush';
import { recordRecentNote, removeRecentNote } from '../utils/homeActivity';
import { clearPendingBlankNote, isPendingBlankNote } from '../utils/blankNote';
import { showAppNotice } from '../utils/appNotice';
import { loadWorkspaceState, workspaceDirectories } from '../utils/workspaceStore';
import { isEditorAutoSaveEnabled, loadEditorAutoSavePreference } from '../utils/editorAutoSave';

const noteLoadController = inject(noteLoadControllerKey);

const MdrCRef = ref<InstanceType<typeof MdrCanvas> | null>();

const isEditMode = computed(() => MdrCRef.value?.isEditMode ?? false);
const zoom = computed(() => MdrCRef.value?.zoom ?? 1);
const hasSelection = computed(() => (MdrCRef.value?.state.selectedIds.size ?? 0) > 0);
const selectionCount = computed(() => MdrCRef.value?.state.selectedIds.size ?? 0);
const interactionState = computed<CanvasInteractionState>(
  () => MdrCRef.value?.interactionState ?? 'idle',
);
const annotationTool = computed<AnnotationTool>(() => MdrCRef.value?.annotationTool ?? 'pen');
const isDroppingIntoRichText = computed(() => MdrCRef.value?.isDroppingIntoRichText ?? false);
const selectedBlockHint = computed(() => MdrCRef.value?.selectedBlockHint ?? null);
const canOperateSelection = computed(() => isEditMode.value && hasSelection.value);

const annotationMode = computed(() => MdrCRef.value?.isAnnotationMode ?? false);

const toggleAnnotationMode = () => {
  MdrCRef.value?.setAnnotationMode(!annotationMode.value);
};

// 添加类型单源
const addOptions = computed(() =>
  CANVAS_COMPONENTS.filter(({ devOnly }) => !devOnly || isDeveloperMode.value).map(
    ({ key, title, description, icon, addId }) => ({
      key,
      label: title,
      description,
      icon,
      addId,
    }),
  ),
);
// 添加类型单选索引
const addIdx = ref(0);
const onSelectAdd = (index: number | null) => {
  if (index == null) return;
  addIdx.value = index;
};

// 关掉开发者模式后隐藏的块会让索引越界，回退到第一项
watch(addOptions, (options) => {
  if (addIdx.value >= options.length) addIdx.value = 0;
});

// 添加预览随当前类型/选中/编辑态同步
watch(
  [addIdx, hasSelection, () => MdrCRef.value?.isEditMode],
  () => {
    const ojc = MdrCRef.value;
    if (!ojc) return;
    ojc.setAddPreview(
      hasSelection.value || !ojc.isEditMode ? null : (addOptions.value[addIdx.value]?.key ?? null),
    );
  },
  { immediate: true },
);

// 把视口鼠标坐标换算为画布 content 坐标
const canvasPointFromMouse = (e: MouseEvent): { x: number; y: number } | null => {
  const cont = document.querySelector<HTMLElement>('.canvas-container');
  const ojc = MdrCRef.value;
  if (!cont || !ojc) return null;
  return screenToContent(
    { zoom: ojc.zoom, origin: ojc.origin, pan: ojc.pan },
    cont.getBoundingClientRect(),
    e.clientX,
    e.clientY,
  );
};

// 记录按下位置以区分简单点击与拖动框选
const CLICK_DRAG_THRESHOLD = 4;
let mouseDownX = 0;
let mouseDownY = 0;
// 已有选中时本次点击语义为取消选中，添加逻辑须跳过
let isDeselectClick = false;
// 点击已有块时选中集可能为空，所以记录按下是否落在块/浮层内，落在其上走选中而非添加
let isBlockPress = false;
const trackMouseDown = (e: MouseEvent) => {
  mouseDownX = e.clientX;
  mouseDownY = e.clientY;
  isDeselectClick = hasSelection.value;
  // 画布拖拽结束后 mouseup 可能落在文档节点上，所以先确认目标元素存在
  const target = e.target instanceof Element ? e.target : null;
  isBlockPress = !!target?.closest?.(
    '.drag-wrapper, .floating-handle, .side-settings, .handle, .block-handle-popup',
  );
};

const onMouseUp = (e: MouseEvent) => {
  // 无选中块：处于"添加块"状态，画布内左键在鼠标位置直接添加当前滚轮选中的类型（工具栏点击/只读态不触发）
  if (hasSelection.value) return;
  // 取消多选的点击已在 mouseup 前清空选中，所以此处拦截避免误入添加分支
  if (isDeselectClick || isBlockPress) return;
  if (!MdrCRef.value?.isEditMode || e.button !== 0) return;
  const target = e.target instanceof Element ? e.target : null;
  if (!target?.closest('.canvas-container')) return;
  // 仅位移小于阈值的简单点击才添加
  if (Math.hypot(e.clientX - mouseDownX, e.clientY - mouseDownY) > CLICK_DRAG_THRESHOLD) return;
  const key = addOptions.value[addIdx.value]?.key;
  if (key) MdrCRef.value?.addComponent(key, canvasPointFromMouse(e) ?? undefined);
};

const toggleEditMode = () => {
  MdrCRef.value!.isEditMode = !MdrCRef.value!.isEditMode;
};

// 中转一次，避免模板里写嵌套 ref 赋值
const setZoom = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return;
  MdrCRef.value!.zoom = value;
};

const copySelectedBlocks = () => {
  const snapshot = MdrCRef.value?.copySelection();
  if (!snapshot) return;
  pushClipboardEntry(snapshot);
};

const pasteEntry = (entry: ClipboardEntry) => {
  MdrCRef.value?.pasteBlocks(entry);
};

const route = useRoute();
const router = useRouter();

const noteRefFromRoute = (): EditorNoteRef => {
  // route.params 可能是数组，所以统一取首项
  const fileName = Array.isArray(route.params.fileName)
    ? route.params.fileName[0]
    : route.params.fileName;
  return {
    fileName: String(fileName ?? ''),
    dir: typeof route.query.dir === 'string' ? route.query.dir : undefined,
    filePath: typeof route.query.path === 'string' ? route.query.path : undefined,
    ...(route.query.draft === '1' ? { draft: true } : {}),
  };
};

const noteRef = reactive<EditorNoteRef>(noteRefFromRoute());
let noteLocation = noteFileLocationOf(noteRef);
let tabKey = '';

const applyNoteRefState = (next: EditorNoteRef): void => {
  noteRef.fileName = next.fileName;
  noteRef.dir = next.dir;
  noteRef.filePath = next.filePath;
  noteRef.draft = next.draft;
  noteLocation = noteFileLocationOf(noteRef);
  tabKey = ensureEditorTab(noteRef);
  activateEditorTab(tabKey);
  // 组件数据 store 拿不到路由参数，先写进上下文再创建目标笔记的块实例
  setCurrentNote({ ...noteRef });
};

applyNoteRefState(noteRefFromRoute());
const editorSessionId = crypto.randomUUID();

const exportOpen = ref(false);
const exportMode = ref<ExportFormat>('html');
const openExport = (mode: ExportFormat) => {
  exportMode.value = mode;
  exportOpen.value = true;
};
const captureExportSnapshot = async (): Promise<ExportCanvasSnapshot> => {
  const canvas = MdrCRef.value;
  if (!canvas) throw new Error('画布尚未就绪');
  return canvas.buildExportSnapshot();
};

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const AUTOSAVE_DELAY = 1200;
const AUTO_SAVE_EVENTS = ['input', 'change', 'keyup', 'pointerup', 'compositionend'] as const;
const SAVE_STATUS_LABELS: Record<SaveStatus, string> = {
  idle: '',
  saving: '#',
  saved: '+',
  error: '!',
};

const canAutoSave = computed(() => Boolean(noteRef.draft) || isEditorAutoSaveEnabled.value);
const saveStatus = ref<SaveStatus>('idle');
const hasPendingChanges = ref(false);
const isSaving = computed(() => saveStatus.value === 'saving');
const saveStatusLabel = computed(() => {
  const isUnsaved =
    !canAutoSave.value &&
    hasPendingChanges.value &&
    saveStatus.value !== 'saving' &&
    saveStatus.value !== 'error';
  return isUnsaved ? '*' : SAVE_STATUS_LABELS[saveStatus.value];
});
type PromptMode = 'leave' | 'close';
type ClosePromptChoice = 'cancel' | 'discard' | 'save';

const promptMode = ref<PromptMode>('leave');
const closePromptTab = ref<EditorTab | null>(null);
const isPromptSaving = ref(false);
const leaveDialogTitle = computed(() => {
  if (promptMode.value === 'close') return '笔记尚未保存';
  return canAutoSave.value ? '自动保存失败' : '笔记尚未保存';
});
const leaveDialogText = computed(() => {
  if (promptMode.value === 'close') {
    return `「${closePromptTab.value?.title ?? ''}」有未保存的修改，要保存后关闭吗？`;
  }
  return canAutoSave.value
    ? `「${noteRef.fileName}」有未保存的修改，保存失败。`
    : `「${noteRef.fileName}」有未保存的修改，要保存后离开吗？`;
});
const promptSaveLabel = computed(() => {
  if (promptMode.value === 'close') return '保存并关闭';
  return canAutoSave.value ? '重试保存并离开' : '保存并离开';
});
const isPromptBusy = computed(() => isSaving.value || isPromptSaving.value);
const saved = ref(false);
const saveFailed = ref(false);
const saveError = ref('');
const isLeaveDialogOpen = ref(false);
const isHintOpen = ref(false);
const hint = ref('');
const isClearDraftOpen = ref(false);
const isDetailOpen = ref(false);
const isSaveAsOpen = ref(false);
const isSaveAsSaving = ref(false);
const saveAsError = ref('');
const noteMeta = ref<NoteMetaView | null>(null);
const detailTarget = computed<NoteDetailTarget | null>(() => ({
  ...noteRef,
  name: noteMeta.value?.title ?? noteRef.fileName,
  description: noteMeta.value?.description ?? '',
  tag: noteMeta.value?.tag ?? [],
}));

let lastSavedContent: string | null = null;
let isLoaded = false;
let autoSaveTimer: number | undefined;
let saveChain: Promise<boolean> = Promise.resolve(true);
let resolveNavigationDecision: ((shouldLeave: boolean) => void) | null = null;
let resolveClosePrompt: ((choice: ClosePromptChoice) => void) | null = null;
let skipNextLeaveGuard = false;
let loadGeneration = 0;
let hasUserEdited = false;
let initialLoadPromise: Promise<void> | null = null;

const serializeContent = (): string => MdrCRef.value?.save() ?? '';

const isDirty = (): boolean =>
  isLoaded && lastSavedContent !== null && serializeContent() !== lastSavedContent;

const showHint = (message: string): void => {
  hint.value = message;
  isHintOpen.value = true;
};

const cancelAutoSave = (): void => {
  if (autoSaveTimer === undefined) return;
  window.clearTimeout(autoSaveTimer);
  autoSaveTimer = undefined;
};

async function discardPendingBlankNote(location: NoteFileLocation): Promise<boolean> {
  if (!isPendingBlankNote(location)) return false;
  clearPendingBlankNote(location);
  try {
    await fileOperations.deleteNote(location);
    invalidateNoteSetEntries();
    removeRecentNote(noteFileContextOf(location));
    showAppNotice('空白笔记没有写入内容，未保存文件');
    return true;
  } catch (error) {
    if (isTauri()) void logError(`删除空白笔记失败：${getErrorMessage(error)}`);
    return false;
  }
}

const persistContent = (recordActivity: boolean): Promise<boolean> => {
  saveChain = saveChain.then(async () => {
    if (!isLoaded) return true;
    const content = serializeContent();
    if (content === lastSavedContent) {
      setTabSnapshot(tabKey, { body: content, savedBody: content });
      setEditorTabUnsaved(tabKey, false);
      saveStatus.value = 'saved';
      hasPendingChanges.value = false;
      return true;
    }
    const key = tabKey;
    const location = noteLocation;
    saveStatus.value = 'saving';
    saveError.value = '';
    try {
      await fileOperations.setNoteBody(location, content, { recordActivity });
      clearPendingBlankNote(location);
      setTabSnapshot(key, { body: content, savedBody: content });
      setEditorTabUnsaved(key, false);
      if (key === tabKey) {
        lastSavedContent = content;
        saveStatus.value = 'saved';
        hasPendingChanges.value = false;
        if (!noteRef.draft) touchNoteSetUpdatedAt(noteRef.fileName, noteRef.dir);
      }
      return true;
    } catch (error) {
      if (key === tabKey) {
        setEditorTabUnsaved(key, true);
        saveStatus.value = 'error';
        saveError.value = getErrorMessage(error);
        saveFailed.value = !isLeaveDialogOpen.value;
      }
      if (isTauri()) await logError(`保存笔记失败：${getErrorMessage(error)}`);
      return false;
    }
  });
  return saveChain;
};

// 载入后等自动高度测量落定再刷新基线，避免仅打开就显示未保存
const scheduleCleanBaselineRefresh = (generation: number, key: string): void => {
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (generation !== loadGeneration || key !== tabKey || !isLoaded || hasUserEdited) return;
      const content = serializeContent();
      lastSavedContent = content;
      setTabSnapshot(key, { body: content, savedBody: content });
      setEditorTabUnsaved(key, false);
      hasPendingChanges.value = false;
      if (saveStatus.value !== 'error') saveStatus.value = 'saved';
    });
  });
};

interface SwitchOptions {
  syncRoute: boolean;
}

const captureCurrentTab = (): void => {
  if (!isLoaded) return;
  const key = tabKey;
  const content = serializeContent();
  // 刚载入还没等到自动高度测量落定就被切走时，视为干净状态，避免误报未保存
  if (!hasUserEdited) {
    lastSavedContent = content;
    setTabSnapshot(key, { body: content, savedBody: content });
    setEditorTabUnsaved(key, false);
    return;
  }
  const savedContent = lastSavedContent ?? content;
  setTabSnapshot(key, { body: content, savedBody: savedContent });
  setEditorTabUnsaved(key, content !== savedContent);
};

const scheduleAutoSave = (): void => {
  if (!isLoaded || isLeaveDialogOpen.value) return;
  cancelAutoSave();
  autoSaveTimer = window.setTimeout(() => {
    autoSaveTimer = undefined;
    const key = tabKey;
    const dirty = isDirty();
    hasPendingChanges.value = dirty;
    setEditorTabUnsaved(key, dirty);
    if (dirty && canAutoSave.value) void persistContent(false);
  }, AUTOSAVE_DELAY);
};

const save = async (): Promise<boolean> => {
  cancelAutoSave();
  saveFailed.value = false;
  const ok = await persistContent(true);
  if (ok && isLoaded) {
    clearPendingBlankNote(noteLocation);
    saved.value = true;
  }
  return ok;
};

useHotkey('cmd+s', save, {
  inputs: true,
  preventDefault: true,
});

// 用户明确选择不保存离开时，内存快照也要退回上次落盘内容，返回标签才不会复原已放弃的改动
const discardUnsavedSnapshot = (): void => {
  const key = tabKey;
  const snapshot = getTabSnapshot(key);
  if (!snapshot) return;
  const savedBody = lastSavedContent ?? snapshot.savedBody;
  setTabSnapshot(key, { body: savedBody, savedBody });
  setEditorTabUnsaved(key, false);
};

const confirmNavigation = async (): Promise<boolean> => {
  if (skipNextLeaveGuard) {
    skipNextLeaveGuard = false;
    return true;
  }
  cancelAutoSave();
  if (!isLoaded || !isDirty()) {
    if (isLoaded) {
      setEditorTabUnsaved(tabKey, false);
      await discardPendingBlankNote(noteLocation);
    }
    return true;
  }
  if (canAutoSave.value && (await persistContent(false))) return true;
  promptMode.value = 'leave';
  closePromptTab.value = null;
  return new Promise<boolean>((resolve) => {
    resolveNavigationDecision = resolve;
    isLeaveDialogOpen.value = true;
  });
};

const resolveNavigation = (shouldLeave: boolean) => {
  const resolve = resolveNavigationDecision;
  resolveNavigationDecision = null;
  isLeaveDialogOpen.value = false;
  if (shouldLeave) discardUnsavedSnapshot();
  resolve?.(shouldLeave);
  if (!shouldLeave && canAutoSave.value) scheduleAutoSave();
};

const saveAndLeave = async () => {
  if (await save()) resolveNavigation(true);
};

onBeforeRouteLeave(confirmNavigation);

const unregisterFlush = registerEditorFlush(async () => {
  cancelAutoSave();
  if (!isLoaded || !isDirty()) {
    if (isLoaded) await discardPendingBlankNote(noteLocation);
    return true;
  }
  if (canAutoSave.value) return persistContent(false);
  promptMode.value = 'leave';
  closePromptTab.value = null;
  isLeaveDialogOpen.value = true;
  return new Promise<boolean>((resolve) => {
    resolveNavigationDecision = resolve;
  });
});

const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
  if (!isLoaded || !isDirty()) return;
  if (canAutoSave.value) {
    void persistContent(false);
    return;
  }
  event.preventDefault();
  event.returnValue = '';
};

const handleAutoSaveEvent = (event: Event): void => {
  const target = event.target;
  if (target instanceof Element && target.closest('.editor-tabs-anchor')) return;
  hasUserEdited = true;
  if (event.type !== 'pointerup') setEditorTabUnsaved(tabKey, true);
  scheduleAutoSave();
};

const handleWindowBlur = (): void => {
  const dirty = isDirty();
  setEditorTabUnsaved(tabKey, dirty);
  if (!dirty) return;
  if (canAutoSave.value) void persistContent(false);
  else hasPendingChanges.value = true;
};

const handleVisibilityChange = (): void => {
  if (document.visibilityState !== 'hidden') return;
  const dirty = isDirty();
  setEditorTabUnsaved(tabKey, dirty);
  if (!dirty) return;
  if (canAutoSave.value) void persistContent(false);
  else hasPendingChanges.value = true;
};

const loadMeta = async (): Promise<void> => {
  const generation = loadGeneration;
  const key = tabKey;
  const location = noteLocation;
  const fallbackName = noteRef.fileName;
  try {
    const meta = await fileOperations.getNoteMeta(location);
    if (generation !== loadGeneration || key !== tabKey) return;
    noteMeta.value = meta;
    setEditorTabTitle(key, meta.title || fallbackName);
  } catch (error) {
    // 元信息只影响标题展示，失败不阻断画布
    if (isTauri()) await logError(`读取笔记信息失败：${getErrorMessage(error)}`);
  }
};

const padTwo = (value: number): string => String(value).padStart(2, '0');

const saveAsDefaultName = computed(() => {
  const now = new Date();
  return `未命名画布 ${now.getFullYear()}-${padTwo(now.getMonth() + 1)}-${padTwo(now.getDate())}`;
});

const openSaveAs = async (): Promise<void> => {
  cancelAutoSave();
  if (!(await persistContent(false))) {
    showHint(`保存失败：${saveError.value}`);
    return;
  }
  await loadWorkspaceState();
  saveAsError.value = '';
  isSaveAsOpen.value = true;
};

const submitSaveAs = async (payload: SaveAsPayload): Promise<void> => {
  isSaveAsSaving.value = true;
  saveAsError.value = '';
  try {
    const created = await fileOperations.saveNoteAs({
      location: noteLocation,
      workspace: payload.workspace,
      fileName: payload.fileName,
      meta: payload.meta,
    });
    clearPendingBlankNote(noteLocation);
    invalidateNoteSetEntries();
    const nextDir = payload.workspace.kind === 'custom' ? payload.workspace.dir : undefined;
    const nextRef = { fileName: created, ...(nextDir ? { dir: nextDir } : {}) };
    const savedContent = serializeContent();
    renameEditorTab(tabKey, nextRef, payload.meta.title || created);
    setTabSnapshot(editorTabKeyOf(nextRef), { body: savedContent, savedBody: savedContent });
    applyNoteRefState(nextRef);
    noteMeta.value = {
      title: payload.meta.title,
      description: payload.meta.description,
      tag: payload.meta.tag,
      updatedAt: Date.now(),
    };
    lastSavedContent = savedContent;
    setEditorTabUnsaved(editorTabKeyOf(nextRef), false);
    hasPendingChanges.value = false;
    saveStatus.value = 'saved';
    void reportOpenNote(noteLocation);
    isSaveAsOpen.value = false;
    const workspaceName =
      payload.workspace.kind === 'custom'
        ? (workspaceDirectories.value.find((entry) => entry.dir === nextDir)?.name ?? nextDir ?? '')
        : '默认工作区';
    showHint(`已另存到 ${workspaceName}/${created}`);
    recordRecentNote(nextRef);
    void router.replace(routeOfNote(nextRef));
  } catch (error) {
    saveAsError.value = getErrorMessage(error);
  } finally {
    isSaveAsSaving.value = false;
  }
};

const clearDraft = async (): Promise<void> => {
  isClearDraftOpen.value = false;
  cancelAutoSave();
  await saveChain;
  try {
    await fileOperations.resetDefaultDraft();
    invalidateNoteSetEntries();
    await MdrCRef.value?.load('');
    const content = serializeContent();
    lastSavedContent = content;
    setTabSnapshot(tabKey, { body: content, savedBody: content });
    setEditorTabUnsaved(tabKey, false);
    hasPendingChanges.value = false;
    saveStatus.value = 'saved';
    showHint('已清空默认画布');
  } catch (error) {
    showHint(`清空失败：${getErrorMessage(error)}`);
  }
};

const openDetail = async (): Promise<void> => {
  if (!noteMeta.value) await loadMeta();
  isDetailOpen.value = true;
};

const onDetailSaved = (payload: { note: NoteDetailTarget }): void => {
  clearPendingBlankNote(noteLocation);
  noteMeta.value = {
    title: payload.note.name,
    description: payload.note.description,
    tag: payload.note.tag,
    updatedAt: Date.now(),
  };
  setEditorTabTitle(tabKey, payload.note.name);
  invalidateNoteSetEntries();
  showHint('笔记信息已保存');
};

const routeOfNote = (note: EditorNoteRef) => ({
  name: 'editor',
  params: { fileName: note.fileName },
  query: {
    ...(note.dir ? { dir: note.dir } : {}),
    ...(note.filePath ? { path: note.filePath } : {}),
    ...(note.draft ? { draft: '1' } : {}),
  },
});

const reportOpenNote = async (location: NoteFileLocation | null): Promise<void> => {
  if (!isTauri()) return;
  try {
    await invokeCommand<void>('report_open_note', {
      location,
      sessionId: editorSessionId,
    });
  } catch (error) {
    await logError(getErrorMessage(error));
  }
};

const loadNoteContent = async (): Promise<void> => {
  const generation = loadGeneration;
  const key = tabKey;
  const location = noteLocation;
  const pending = takePendingEditorBody({ ...noteRef });
  const snapshot = getTabSnapshot(key);
  let content = '';
  let savedBaseline: string | null = null;
  if (snapshot) {
    content = snapshot.body;
    savedBaseline = snapshot.savedBody;
  } else if (pending) {
    const raw = await pending;
    if ('error' in raw) throw raw.error;
    content = raw.content ?? '';
  } else {
    const raw = await fileOperations.getNoteBody(location, isDebugLoadingEnabled.value);
    content = raw.content ?? '';
  }
  if (generation !== loadGeneration || key !== tabKey) return;
  const canvasLoad = MdrCRef.value?.load(content);
  hasPendingChanges.value = false;
  // 快照来自本会话已加载过的标签，块 chunk 已缓存，不必再解析正文做预加载
  if (!snapshot) void preloadNoteBlocks(content);
  await canvasLoad;
  if (generation !== loadGeneration || key !== tabKey) return;
  const serialized = serializeContent();
  let dirtyAfterLoad = false;
  if (snapshot && savedBaseline !== null) {
    // 上次离开时是干净状态，重载后的自动高度归一不算新改动
    const wasClean = snapshot.body === snapshot.savedBody;
    const savedBody = wasClean ? serialized : savedBaseline;
    lastSavedContent = savedBody;
    dirtyAfterLoad = serialized !== savedBody;
    setTabSnapshot(key, { body: serialized, savedBody });
  } else {
    lastSavedContent = serialized;
    setTabSnapshot(key, { body: serialized, savedBody: serialized });
  }
  isLoaded = true;
  setEditorTabUnsaved(key, dirtyAfterLoad);
  hasPendingChanges.value = dirtyAfterLoad;
  saveStatus.value = dirtyAfterLoad ? 'idle' : 'saved';
  if (dirtyAfterLoad && canAutoSave.value) scheduleAutoSave();
  if (!dirtyAfterLoad) scheduleCleanBaselineRefresh(generation, key);
};

const performSwitch = async (nextRef: EditorNoteRef, options: SwitchOptions): Promise<void> => {
  if (editorTabKeyOf(nextRef) === tabKey) return;
  if (initialLoadPromise) await initialLoadPromise;
  if (editorTabKeyOf(nextRef) === tabKey) return;
  cancelAutoSave();
  await saveChain;
  captureCurrentTab();
  applyNoteRefState(nextRef);
  if (options.syncRoute) await router.replace(routeOfNote(nextRef));
  noteMeta.value = null;
  isLoaded = false;
  lastSavedContent = null;
  hasPendingChanges.value = false;
  saveStatus.value = 'idle';
  saveError.value = '';
  loadGeneration += 1;
  hasUserEdited = false;
  noteLoadController?.setName(noteRef.draft ? '默认画布' : noteRef.fileName);
  noteLoadController?.setProgress(2);
  try {
    await loadNoteContent();
    void loadMeta();
    void reportOpenNote(noteLocation);
  } catch (error) {
    if (isTauri()) void logError(`切换笔记失败：${getErrorMessage(error)}`);
    showHint(`打开失败：${getErrorMessage(error)}`);
  } finally {
    noteLoadController?.setProgress(100);
    noteLoadController?.finish();
  }
};

let pendingSwitch: { ref: EditorNoteRef; options: SwitchOptions } | null = null;
let switchRunning = false;
let switchChainer: Promise<void> = Promise.resolve();

const requestSwitch = (nextRef: EditorNoteRef, options: SwitchOptions): Promise<void> => {
  pendingSwitch = { ref: { ...nextRef }, options };
  if (switchRunning) return switchChainer;
  switchRunning = true;
  switchChainer = (async () => {
    while (pendingSwitch) {
      const job = pendingSwitch;
      pendingSwitch = null;
      await performSwitch(job.ref, job.options);
    }
  })().finally(() => {
    switchRunning = false;
  });
  return switchChainer;
};

const onSelectTab = (tab: EditorTab): void => {
  if (tab.key === activeTabKey.value) return;
  void requestSwitch(tab, { syncRoute: true });
};

const isTabUnsaved = (tab: EditorTab): boolean => {
  if (tab.key !== tabKey) {
    const snapshot = getTabSnapshot(tab.key);
    return snapshot ? snapshot.body !== snapshot.savedBody : isEditorTabUnsaved(tab.key);
  }
  return isLoaded && lastSavedContent !== null && serializeContent() !== lastSavedContent;
};

const saveInactiveTab = (tab: EditorTab): Promise<boolean> => {
  const snapshot = getTabSnapshot(tab.key);
  if (!snapshot) return Promise.resolve(true);
  const content = snapshot.body;
  const location = noteFileLocationOf(tab);
  saveChain = saveChain.then(async () => {
    try {
      await fileOperations.setNoteBody(location, content, { recordActivity: true });
      clearPendingBlankNote(location);
      setTabSnapshot(tab.key, { body: content, savedBody: content });
      setEditorTabUnsaved(tab.key, false);
      return true;
    } catch (error) {
      saveError.value = getErrorMessage(error);
      if (isTauri()) await logError(`保存笔记失败：${saveError.value}`);
      return false;
    }
  });
  return saveChain;
};

const finishCloseTab = async (tab: EditorTab): Promise<void> => {
  await discardPendingBlankNote(noteFileLocationOf(tab));
  if (tab.key !== tabKey) {
    removeEditorTab(tab.key);
    return;
  }
  const remaining = editorTabs.value.filter((entry) => entry.key !== tab.key);
  const nextTab = remaining[remaining.length - 1];
  if (nextTab) {
    await requestSwitch(nextTab, { syncRoute: true });
    removeEditorTab(tab.key);
    return;
  }
  skipNextLeaveGuard = true;
  try {
    const failure = await router.push('/home');
    if (!failure) removeEditorTab(tab.key);
  } finally {
    skipNextLeaveGuard = false;
  }
};

const settleClosePrompt = (choice: ClosePromptChoice): void => {
  const resolve = resolveClosePrompt;
  resolveClosePrompt = null;
  isLeaveDialogOpen.value = false;
  closePromptTab.value = null;
  saveError.value = '';
  resolve?.(choice);
};

const saveAndClosePrompt = async (): Promise<void> => {
  const tab = closePromptTab.value;
  if (!tab) return;
  isPromptSaving.value = true;
  saveError.value = '';
  try {
    const ok = tab.key === tabKey ? await save() : await saveInactiveTab(tab);
    if (ok) settleClosePrompt('save');
  } finally {
    isPromptSaving.value = false;
  }
};

const cancelPrompt = (): void => {
  if (promptMode.value === 'close') {
    settleClosePrompt('cancel');
    if (canAutoSave.value) scheduleAutoSave();
  } else {
    resolveNavigation(false);
  }
};

const discardPrompt = (): void => {
  if (promptMode.value === 'close') settleClosePrompt('discard');
  else resolveNavigation(true);
};

const savePrompt = async (): Promise<void> => {
  if (promptMode.value === 'close') await saveAndClosePrompt();
  else await saveAndLeave();
};

const onCloseTab = async (tab: EditorTab): Promise<void> => {
  if (tab.key === tabKey) cancelAutoSave();
  if (!isTabUnsaved(tab)) {
    await finishCloseTab(tab);
    return;
  }
  promptMode.value = 'close';
  closePromptTab.value = tab;
  saveError.value = '';
  const choice = await new Promise<ClosePromptChoice>((resolve) => {
    resolveClosePrompt = resolve;
    isLeaveDialogOpen.value = true;
  });
  if (choice === 'cancel') return;
  if (choice === 'discard' && tab.key === tabKey) discardUnsavedSnapshot();
  await finishCloseTab(tab);
};

watch(
  () => route.fullPath,
  () => {
    if (route.name !== 'editor') return;
    const nextRef = noteRefFromRoute();
    if (editorTabKeyOf(nextRef) === tabKey) {
      noteLoadController?.finish();
      return;
    }
    void requestSwitch(nextRef, { syncRoute: false });
  },
);

const deleteSelected = () => {
  MdrCRef.value?.deleteSelected();
};

const initializeEditor = async () => {
  let unlisten: (() => void) | undefined;
  noteLoadController?.setName(noteRef.draft ? '默认画布' : noteRef.fileName);
  try {
    if (isTauri()) {
      unlisten = await listen<number>('file-load-progress', (event) => {
        noteLoadController?.setProgress(event.payload);
      });
    }
    noteLoadController?.setProgress(2);
    await loadEditorAutoSavePreference().catch((error: unknown) => {
      if (isTauri()) void logError(`读取自动保存偏好失败：${getErrorMessage(error)}`);
    });
    await loadNoteContent();
    await loadMeta();
    await reportOpenNote(noteLocation);
    noteLoadController?.setProgress(100);
  } catch (error) {
    if (isTauri()) logError(getErrorMessage(error));
  } finally {
    unlisten?.();
    noteLoadController?.finish();
  }
};

useHotkey(
  'escape',
  () => {
    void router.push('/home');
  },
  {
    inputs: true,
    preventDefault: true,
  },
);

onMounted(() => {
  loadClipboardEntries();
  initialLoadPromise = initializeEditor();
  // 选字可能跨出编辑器，所以挂 window 级 mouseup
  window.addEventListener('mouseup', onMouseUp);
  // 挂 window 级 mousedown 记录按下位置
  window.addEventListener('mousedown', trackMouseDown);
  for (const eventName of AUTO_SAVE_EVENTS) {
    window.addEventListener(eventName, handleAutoSaveEvent, true);
  }
  window.addEventListener('blur', handleWindowBlur);
  window.addEventListener('beforeunload', handleBeforeUnload);
  document.addEventListener('visibilitychange', handleVisibilityChange);
});

onUnmounted(() => {
  cancelAutoSave();
  unregisterFlush();
  void reportOpenNote(null);
  if (isLoaded) {
    const key = tabKey;
    const location = noteLocation;
    void discardPendingBlankNote(location).then((deleted) => {
      if (deleted) removeEditorTab(key);
    });
  }
  for (const eventName of AUTO_SAVE_EVENTS) {
    window.removeEventListener(eventName, handleAutoSaveEvent, true);
  }
  window.removeEventListener('blur', handleWindowBlur);
  window.removeEventListener('beforeunload', handleBeforeUnload);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  window.removeEventListener('mouseup', onMouseUp);
  window.removeEventListener('mousedown', trackMouseDown);
});
</script>

<style scoped>
.editor-wrapper {
  display: flex;
  flex-direction: column;
  height: 100%;
  /* 小窗口下 500px 最小高会顶出 v-main 滚动条，所以只保证不塌陷 */
  min-height: 0;
}

.editor-save-status {
  margin-right: 4px;
  color: rgba(255, 255, 255, 0.85);
  font-size: 12px;
  white-space: nowrap;
}

.editor-save-status--error {
  color: rgb(var(--v-theme-error));
  font-weight: 600;
}
</style>
