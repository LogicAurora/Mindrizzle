<template>
  <v-sheet class="editor-wrapper">
    <!-- md3 给 VBtn 默认 color=primary，VToolbar 只清自己子树内的按钮；teleport 出去的得自己写 color -->
    <Teleport to="#toolbar-actions" defer>
      <v-btn
        :loading="isSaving"
        :icon="mdiContentSave"
        color="white"
        variant="text"
        @click="save"
      />
    </Teleport>
    <Teleport to="#title-left-actions" defer>
      <v-btn :icon="mdiExitToApp" color="white" variant="text" @click="$router.push('/set')" />
    </Teleport>
    <Teleport to="#toolbar-actions" defer>
      <v-menu location="bottom end">
        <template #activator="{ props: exportProps }">
          <v-btn
            v-bind="exportProps"
            :icon="mdiExportVariant"
            color="white"
            variant="text"
            title="导出笔记"
          />
        </template>
        <v-list density="compact" min-width="180">
          <v-list-item :prepend-icon="mdiLanguageHtml5" @click="openExport('html')">
            <v-list-item-title>导出为 HTML</v-list-item-title>
            <v-list-item-subtitle>只读画布，可平移缩放</v-list-item-subtitle>
          </v-list-item>
          <v-list-item :prepend-icon="mdiFilePdfBox" @click="openExport('pdf')">
            <v-list-item-title>导出为 PDF</v-list-item-title>
            <v-list-item-subtitle>带分页导出预览</v-list-item-subtitle>
          </v-list-item>
        </v-list>
      </v-menu>
    </Teleport>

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
      :title="noteRef.fileName"
      :snapshot-provider="captureExportSnapshot"
    />

    <v-dialog v-model="isLeaveDialogOpen" max-width="420" persistent>
      <v-card>
        <v-card-title>笔记尚未保存</v-card-title>
        <v-card-text>
          「{{ noteRef.fileName }}」有未保存的修改，要保存后离开吗？
          <p v-if="saveError" class="text-error text-caption mt-2">保存失败：{{ saveError }}</p>
        </v-card-text>
        <v-card-actions>
          <v-btn :disabled="isSaving" @click="resolveNavigation(false)"> 继续编辑 </v-btn>
          <v-spacer />
          <v-btn color="error" :disabled="isSaving" @click="resolveNavigation(true)">
            不保存
          </v-btn>
          <v-btn color="primary" :loading="isSaving" @click="saveAndLeave"> 保存并离开 </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-sheet>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch, inject } from 'vue';
import {
  mdiCheck,
  mdiContentSave,
  mdiExitToApp,
  mdiExportVariant,
  mdiFilePdfBox,
  mdiLanguageHtml5,
} from '@mdi/js';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { error as logError } from '@tauri-apps/plugin-log';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router';
import MdrCanvas from '../Controls/Canvas/Core/MdrCanvas.vue';
import CanvasStatusBar from '../Controls/Canvas/CanvasStatusBar.vue';
import type { CanvasInteractionState } from '../Controls/Canvas/Core/canvasInteractionState.ts';
import type { AnnotationTool } from '../Controls/Canvas/Core/annotationModel.ts';
import AddBlockPicker from '../Controls/Canvas/AddBlockPicker.vue';
import ExportNoteDialog from '../Controls/ExportNoteDialog.vue';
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
import { fileOperations, noteFileLocationOf } from '../fileOperations';
import { invokeCommand } from '../utils/invoke';
import { getErrorMessage } from '../utils/getErrorMessage.ts';
import { preloadNoteBlocks } from '../utils/editorPreload';
import { takePendingEditorBody } from '../utils/editorRoute';
import { touchNoteSetUpdatedAt } from '../utils/noteSetStore';
import { setCurrentNote } from '../utils/noteContext';
import { isDebugLoadingEnabled, noteLoadControllerKey } from '../utils/routeTransition';
import type { ExportCanvasSnapshot, ExportFormat } from '../utils/noteExport/types';
import { useHotkey } from 'vuetify';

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
// route.params 可能是数组，所以统一取首项
const fileName = Array.isArray(route.params.fileName)
  ? route.params.fileName[0]
  : route.params.fileName;
const dir = typeof route.query.dir === 'string' ? route.query.dir : undefined;
const filePath = typeof route.query.path === 'string' ? route.query.path : undefined;
const noteRef = { fileName: String(fileName ?? ''), dir, filePath };
const noteLocation = noteFileLocationOf(noteRef);
const editorSessionId = crypto.randomUUID();
// 组件数据 store 拿不到路由参数，进编辑页先把笔记位置写进上下文
setCurrentNote(noteRef);
const pendingEditorBody = takePendingEditorBody(noteRef);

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

const isSaving = ref(false);
const saved = ref(false);
const saveFailed = ref(false);
const saveError = ref('');
const isLeaveDialogOpen = ref(false);
let lastSavedContent: string | null = null;
let resolveNavigationDecision: ((shouldLeave: boolean) => void) | null = null;

const save = async () => {
  isSaving.value = true;
  saveError.value = '';
  saveFailed.value = false;
  try {
    const content = MdrCRef.value?.save() ?? '';
    await fileOperations.setNoteBody(noteLocation, content);
    lastSavedContent = content;
    touchNoteSetUpdatedAt(noteRef.fileName, dir);
    saved.value = true;
    return true;
  } catch (error) {
    saveError.value = getErrorMessage(error);
    saveFailed.value = !isLeaveDialogOpen.value;
    if (isTauri()) await logError(saveError.value);
    return false;
  } finally {
    isSaving.value = false;
  }
};

useHotkey('cmd+s', save, {
  inputs: true,
  preventDefault: true,
});

const hasUnsavedChanges = () =>
  lastSavedContent !== null && (MdrCRef.value?.save() ?? '') !== lastSavedContent;

const confirmNavigation = () => {
  if (!hasUnsavedChanges()) return true;
  return new Promise<boolean>((resolve) => {
    resolveNavigationDecision = resolve;
    isLeaveDialogOpen.value = true;
  });
};

const resolveNavigation = (shouldLeave: boolean) => {
  const resolve = resolveNavigationDecision;
  resolveNavigationDecision = null;
  isLeaveDialogOpen.value = false;
  resolve?.(shouldLeave);
};

const saveAndLeave = async () => {
  if (await save()) resolveNavigation(true);
};

onBeforeRouteLeave(confirmNavigation);
onBeforeRouteUpdate(confirmNavigation);

const load = async () => {
  const raw = pendingEditorBody
    ? await pendingEditorBody
    : await fileOperations.getNoteBody(noteLocation, isDebugLoadingEnabled.value);
  if ('error' in raw) throw raw.error;
  const content = raw.content ?? '';
  const canvasLoad = MdrCRef.value?.load(content);
  void preloadNoteBlocks(content);
  await canvasLoad;
  lastSavedContent = MdrCRef.value?.save() ?? '';
};

const deleteSelected = () => {
  MdrCRef.value?.deleteSelected();
};

const initializeEditor = async () => {
  let unlisten: (() => void) | undefined;
  noteLoadController?.setName(String(fileName ?? ''));
  try {
    if (isTauri() && !pendingEditorBody) {
      unlisten = await listen<number>('file-load-progress', (event) => {
        noteLoadController?.setProgress(event.payload);
      });
    }
    noteLoadController?.setProgress(2);
    await load();
    if (isTauri()) {
      await invokeCommand<void>('report_open_note', {
        location: noteLocation,
        sessionId: editorSessionId,
      });
    }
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
    useRouter().push('/set');
  },
  {
    inputs: true,
    preventDefault: true,
  },
);

onMounted(() => {
  loadClipboardEntries();
  void initializeEditor();
  // 选字可能跨出编辑器，所以挂 window 级 mouseup
  window.addEventListener('mouseup', onMouseUp);
  // 挂 window 级 mousedown 记录按下位置
  window.addEventListener('mousedown', trackMouseDown);
});

onUnmounted(() => {
  if (isTauri()) {
    void invokeCommand<void>('report_open_note', {
      location: null,
      sessionId: editorSessionId,
    }).catch((error) => logError(getErrorMessage(error)));
  }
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
</style>
