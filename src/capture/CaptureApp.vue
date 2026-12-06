<script setup lang="ts">
import { isTauri } from '@tauri-apps/api/core';
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { emit, listen } from '@tauri-apps/api/event';
import {
  mdiArrowTopRight,
  mdiCheck,
  mdiClose,
  mdiCrop,
  mdiDotsHorizontal,
  mdiEraser,
  mdiRedo,
  mdiUndo,
  mdiPencil,
  mdiMinus,
  mdiRectangleOutline,
} from '@mdi/js';
import { invokeCommand } from '../utils/invoke';
import type { NoteFileLocation } from '../fileOperations';
import { getSetting, setSetting } from '../utils/settingsStore';
import vuetify from '../Vuetify';

type MarkupTool = 'pen' | 'line' | 'arrow' | 'rect' | 'mosaic';
type Tool = 'select' | MarkupTool;
type Point = { x: number; y: number };
type Mark = { tool: MarkupTool; color: string; width: number; points: Point[] };
type Frame = {
  id: number;
  pngBase64: string;
  width: number;
  height: number;
  mode: string;
  monitors: Array<{ id: number; isPrimary: boolean }>;
};
type Target = { key: string; fileName: string; title: string; location: NoteFileLocation };

const TARGET_KEY = 'screenshot:last-target';
const PREVIEW_FRAME_SIZE = { width: 1600, height: 900 };
const isBrowserPreview =
  !isTauri() && new URLSearchParams(window.location.search).get('preview') === '1';
const canvasRef = ref<HTMLCanvasElement>();
const screenImage = ref<HTMLImageElement>();
const hasSelection = ref(false);
const isWorking = ref(false);
const isPreparingFrame = ref(true);
const tool = ref<Tool>('select');
const color = ref('#ff4d37');
const strokeWidth = ref(5);
const marks = ref<Mark[]>([]);
const redoMarks = ref<Mark[]>([]);
const currentMark = ref<Mark | null>(null);
const crop = ref({ x: 0, y: 0, w: 0, h: 0 });
const drawStart = ref<Point | null>(null);
const targets = ref<Target[]>([]);
const targetKey = ref('');
const target = computed(() => targets.value.find((item) => item.key === targetKey.value) ?? null);
const altText = ref('');
const newNoteName = ref('截图速记');
const newNoteDialog = ref(false);
const errorText = ref('');
const frameMeta = ref<Frame | null>(null);
const canUndo = computed(() => marks.value.length > 0);
const canRedo = computed(() => redoMarks.value.length > 0);
let stopFrame: (() => void) | undefined;
let stopShortcutError: (() => void) | undefined;
let stopCaptureLoading: (() => void) | undefined;
let didLoadTargets = false;
let loadingFrameId: number | null = null;
let lastFrameId: number | null = null;
let queuedFrame: Frame | null = null;
let drawRafId = 0;
const colorSwatches = [
  { value: '#ff4d37', label: '红' },
  { value: '#ffd166', label: '黄' },
  { value: '#67d8ff', label: '蓝' },
  { value: '#ffffff', label: '白' },
  { value: '#111827', label: '黑' },
];

const createBrowserPreviewFrame = (): Frame => {
  const preview = document.createElement('canvas');
  preview.width = PREVIEW_FRAME_SIZE.width;
  preview.height = PREVIEW_FRAME_SIZE.height;
  const context = preview.getContext('2d');
  if (!context) throw new Error('无法创建截图预览画布');
  const wallpaper = context.createLinearGradient(0, 0, preview.width, preview.height);
  wallpaper.addColorStop(0, '#d7e8e4');
  wallpaper.addColorStop(0.55, '#a4c7bc');
  wallpaper.addColorStop(1, '#547a72');
  context.fillStyle = wallpaper;
  context.fillRect(0, 0, preview.width, preview.height);
  context.fillStyle = '#f6f7f3';
  context.fillRect(250, 140, 1100, 620);
  context.fillStyle = '#274b43';
  context.font = '600 54px sans-serif';
  context.fillText('Mindrizzle · 截图预览', 330, 250);
  context.fillStyle = '#63736d';
  context.font = '32px sans-serif';
  context.fillText('在真实 capture.html 中检查选区和标注工具栏', 330, 320);
  context.fillStyle = '#d9e8e1';
  context.fillRect(330, 390, 940, 220);
  const pngBase64 = preview.toDataURL('image/png').split(',')[1];
  if (!pngBase64) throw new Error('生成截图预览失败');
  return {
    id: Date.now(),
    pngBase64,
    width: preview.width,
    height: preview.height,
    mode: 'select',
    monitors: [{ id: 0, isPrimary: true }],
  };
};

const canvasPoint = (event: PointerEvent): Point => {
  const canvas = canvasRef.value!;
  const rect = canvas.getBoundingClientRect();
  return {
    x: Math.max(
      0,
      Math.min(canvas.width, ((event.clientX - rect.left) * canvas.width) / rect.width),
    ),
    y: Math.max(
      0,
      Math.min(canvas.height, ((event.clientY - rect.top) * canvas.height) / rect.height),
    ),
  };
};

const drawMarkups = (context: CanvasRenderingContext2D) => {
  if (!hasSelection.value) return;
  context.save();
  context.beginPath();
  context.rect(crop.value.x, crop.value.y, crop.value.w, crop.value.h);
  context.clip();
  marks.value.forEach((mark) => drawMark(context, mark));
  if (currentMark.value) drawMark(context, currentMark.value);
  context.restore();
};

const drawStage = () => {
  const canvas = canvasRef.value;
  const image = screenImage.value;
  if (!canvas || !image) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  context.fillStyle = 'rgb(0 0 0 / 55%)';
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (hasSelection.value) {
    context.drawImage(
      image,
      crop.value.x,
      crop.value.y,
      crop.value.w,
      crop.value.h,
      crop.value.x,
      crop.value.y,
      crop.value.w,
      crop.value.h,
    );
    context.strokeStyle = String(vuetify.theme.current.value.colors.primary);
    context.lineWidth = Math.max(1, canvas.width / 1800);
    context.strokeRect(crop.value.x, crop.value.y, crop.value.w, crop.value.h);
    drawMarkups(context);
  }
};

const scheduleStageDraw = () => {
  if (drawRafId) return;
  drawRafId = requestAnimationFrame(() => {
    drawRafId = 0;
    drawStage();
  });
};

const flushStageDraw = () => {
  if (drawRafId) cancelAnimationFrame(drawRafId);
  drawRafId = 0;
  drawStage();
};

const drawArrow = (context: CanvasRenderingContext2D, start: Point, end: Point, width: number) => {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const head = Math.max(10, width * 3);
  context.beginPath();
  context.moveTo(start.x, start.y);
  context.lineTo(end.x, end.y);
  context.lineTo(
    end.x - head * Math.cos(angle - Math.PI / 6),
    end.y - head * Math.sin(angle - Math.PI / 6),
  );
  context.moveTo(end.x, end.y);
  context.lineTo(
    end.x - head * Math.cos(angle + Math.PI / 6),
    end.y - head * Math.sin(angle + Math.PI / 6),
  );
  context.stroke();
};

const drawMark = (context: CanvasRenderingContext2D, mark: Mark) => {
  const first = mark.points[0];
  const last = mark.points[mark.points.length - 1];
  if (!first || !last) return;
  context.save();
  context.strokeStyle = mark.color;
  context.fillStyle = mark.color;
  context.lineWidth = mark.width;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  if (mark.tool === 'pen') {
    context.beginPath();
    context.moveTo(first.x, first.y);
    mark.points.slice(1).forEach((point) => context.lineTo(point.x, point.y));
    context.stroke();
  } else if (mark.tool === 'rect') {
    context.strokeRect(first.x, first.y, last.x - first.x, last.y - first.y);
  } else if (mark.tool === 'arrow') {
    drawArrow(context, first, last, mark.width);
  } else if (mark.tool === 'line') {
    context.beginPath();
    context.moveTo(first.x, first.y);
    context.lineTo(last.x, last.y);
    context.stroke();
  } else {
    const pixelCanvas = document.createElement('canvas');
    const pixelContext = pixelCanvas.getContext('2d');
    if (!pixelContext) return context.restore();
    context.imageSmoothingEnabled = true;
    for (const point of mark.points) {
      const size = Math.max(12, mark.width * 3);
      const left = Math.max(0, Math.floor(point.x - size / 2));
      const top = Math.max(0, Math.floor(point.y - size / 2));
      const sampleWidth = Math.min(size, context.canvas.width - left);
      const sampleHeight = Math.min(size, context.canvas.height - top);
      pixelCanvas.width = Math.max(1, Math.ceil(sampleWidth / 8));
      pixelCanvas.height = Math.max(1, Math.ceil(sampleHeight / 8));
      pixelContext.drawImage(
        context.canvas,
        left,
        top,
        sampleWidth,
        sampleHeight,
        0,
        0,
        pixelCanvas.width,
        pixelCanvas.height,
      );
      context.save();
      context.imageSmoothingEnabled = false;
      context.drawImage(
        pixelCanvas,
        0,
        0,
        pixelCanvas.width,
        pixelCanvas.height,
        left,
        top,
        sampleWidth,
        sampleHeight,
      );
      context.restore();
    }
  }
  context.restore();
};

const setFrame = async (frame: Frame) => {
  frameMeta.value = frame;
  const image = new Image();
  image.src = `data:image/png;base64,${frame.pngBase64}`;
  await image.decode();
  screenImage.value = image;
  const canvas = canvasRef.value;
  if (!canvas) return;
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  crop.value = { x: 0, y: 0, w: image.naturalWidth, h: image.naturalHeight };
  hasSelection.value = frame.mode === 'full';
  tool.value = frame.mode === 'full' ? 'pen' : 'select';
  marks.value = [];
  redoMarks.value = [];
  await nextTick();
  const monitorId =
    frame.monitors.find((monitor) => monitor.isPrimary)?.id ?? frame.monitors[0]?.id;
  if (frame.mode === 'previous' && monitorId !== undefined) {
    try {
      const saved = JSON.parse(localStorage.getItem(`capture:last-rect:${monitorId}`) ?? 'null') as
        typeof crop.value | null;
      if (
        saved &&
        saved.w >= 4 &&
        saved.h >= 4 &&
        saved.x + saved.w <= image.naturalWidth &&
        saved.y + saved.h <= image.naturalHeight
      ) {
        crop.value = saved;
        hasSelection.value = true;
        tool.value = 'pen';
      }
    } catch {
      /* 忽略损坏的本地选区 */
    }
  }
  drawStage();
  if (!isBrowserPreview) loadTargetsOnce();
};

const onPointerDown = (event: PointerEvent) => {
  if (isWorking.value) return;
  const activeTool = tool.value;
  let point = canvasPoint(event);
  drawStart.value = point;
  event.currentTarget instanceof HTMLElement &&
    event.currentTarget.setPointerCapture(event.pointerId);
  if (activeTool === 'select') {
    marks.value = [];
    redoMarks.value = [];
    currentMark.value = null;
    hasSelection.value = true;
    crop.value = { x: point.x, y: point.y, w: 0, h: 0 };
    return;
  }
  if (!hasSelection.value) {
    drawStart.value = null;
    return;
  }
  point = clampToSelection(point);
  const next: Mark = {
    tool: activeTool,
    color: color.value,
    width: strokeWidth.value,
    points: [point],
  };
  currentMark.value = next;
  if (tool.value === 'pen' || tool.value === 'mosaic') marks.value.push(next);
};

const onPointerMove = (event: PointerEvent) => {
  if (!drawStart.value) return;
  let point = canvasPoint(event);
  if (tool.value === 'select') {
    crop.value = {
      x: Math.min(drawStart.value.x, point.x),
      y: Math.min(drawStart.value.y, point.y),
      w: Math.abs(point.x - drawStart.value.x),
      h: Math.abs(point.y - drawStart.value.y),
    };
    scheduleStageDraw();
    return;
  }
  point = clampToSelection(point);
  currentMark.value?.points.push(point);
  scheduleStageDraw();
};

const onPointerUp = () => {
  if (!drawStart.value) return;
  drawStart.value = null;
  if (tool.value === 'select') {
    if (crop.value.w < 4 || crop.value.h < 4) hasSelection.value = false;
    if (hasSelection.value) {
      saveLastSelection();
      tool.value = 'pen';
    }
    flushStageDraw();
    return;
  }
  if (currentMark.value && tool.value !== 'pen' && tool.value !== 'mosaic')
    marks.value.push(currentMark.value);
  currentMark.value = null;
  redoMarks.value = [];
  flushStageDraw();
};

const clampToSelection = (point: Point): Point => ({
  x: Math.max(crop.value.x, Math.min(crop.value.x + crop.value.w, point.x)),
  y: Math.max(crop.value.y, Math.min(crop.value.y + crop.value.h, point.y)),
});

const saveLastSelection = () => {
  const monitorId =
    frameMeta.value?.monitors.find((monitor) => monitor.isPrimary)?.id ??
    frameMeta.value?.monitors[0]?.id;
  if (monitorId !== undefined) {
    localStorage.setItem(`capture:last-rect:${monitorId}`, JSON.stringify(crop.value));
  }
};

const selectFullScreen = () => {
  const image = screenImage.value;
  if (!image) return;
  crop.value = { x: 0, y: 0, w: image.naturalWidth, h: image.naturalHeight };
  hasSelection.value = true;
  tool.value = 'pen';
  marks.value = [];
  redoMarks.value = [];
  currentMark.value = null;
  flushStageDraw();
};

const undo = () => {
  const mark = marks.value.pop();
  if (mark) redoMarks.value.push(mark);
  flushStageDraw();
};

const redo = () => {
  const mark = redoMarks.value.pop();
  if (mark) marks.value.push(mark);
  flushStageDraw();
};

const loadTargets = async () => {
  const [{ fileOperations }, workspaceStore] = await Promise.all([
    import('../fileOperations'),
    import('../utils/workspaceStore'),
  ]);
  const { loadWorkspaceState, workspaceDirectories, externalNotes } = workspaceStore;
  await loadWorkspaceState();
  const workspaces = [
    { kind: 'default' as const, label: '默认工作区' },
    ...workspaceDirectories.value.map((item) => ({
      kind: 'custom' as const,
      dir: item.dir,
      label: item.name,
    })),
  ];
  const workspaceTargets = await Promise.all(
    workspaces.map(async ({ label, ...workspace }) => {
      const names = await fileOperations.fetchFileNames(workspace).catch(() => []);
      return Promise.all(
        names.map(async (fileName) => {
          const location: NoteFileLocation = { kind: 'workspace', fileName, workspace };
          const meta = await fileOperations.getNoteMeta(location).catch(() => null);
          return {
            key: JSON.stringify(location),
            fileName,
            title: `${meta?.title || fileName} · ${label}`,
            location,
          };
        }),
      );
    }),
  );
  const externalTargets = externalNotes.value
    .filter((note) => note.path)
    .map((note) => {
      const location: NoteFileLocation = {
        kind: 'externalFile',
        fileName: note.fileName,
        filePath: note.path!,
      };
      return {
        key: JSON.stringify(location),
        fileName: note.fileName,
        title: `${note.name} · 外部`,
        location,
      };
    });
  targets.value = [...workspaceTargets.flat(), ...externalTargets];
  const lastTarget = await getSetting<string>(TARGET_KEY).catch(() => undefined);
  targetKey.value = targets.value.some((item) => item.key === lastTarget)
    ? lastTarget!
    : (targets.value[0]?.key ?? '');
};

const loadTargetsOnce = () => {
  if (didLoadTargets) return;
  didLoadTargets = true;
  void loadTargets().catch((error) => {
    didLoadTargets = false;
    errorText.value = String(error);
  });
};

const displayFrame = async (frame: Frame) => {
  if (frame.id === lastFrameId || frame.id === loadingFrameId) return;
  if (loadingFrameId !== null) {
    queuedFrame = frame;
    return;
  }
  loadingFrameId = frame.id;
  try {
    await setFrame(frame);
    lastFrameId = frame.id;
  } catch (error) {
    errorText.value = String(error);
  } finally {
    isPreparingFrame.value = false;
    loadingFrameId = null;
    const pending = queuedFrame;
    queuedFrame = null;
    if (pending) void displayFrame(pending);
  }
};

const createNote = async () => {
  const fileName = newNoteName.value.trim();
  if (!fileName) return;
  isWorking.value = true;
  errorText.value = '';
  try {
    const { fileOperations } = await import('../fileOperations');
    const workspace = { kind: 'default' as const };
    if (!(await fileOperations.isFileNameAvailable(fileName, workspace)))
      throw new Error('同名笔记已存在');
    const createdName = await fileOperations.createNote({
      fileName,
      workspace,
      meta: { title: fileName, description: '', tag: [] },
    });
    await loadTargets();
    targetKey.value = targets.value.find((item) => item.fileName === createdName)?.key ?? '';
    await setSetting(TARGET_KEY, targetKey.value);
    newNoteDialog.value = false;
  } catch (error) {
    errorText.value = String(error);
  } finally {
    isWorking.value = false;
  }
};

const createComposedCanvas = (image: HTMLImageElement) => {
  const composed = document.createElement('canvas');
  composed.width = image.naturalWidth;
  composed.height = image.naturalHeight;
  const context = composed.getContext('2d');
  if (!context) throw new Error('无法创建截图画布');
  context.drawImage(image, 0, 0);
  context.save();
  context.beginPath();
  context.rect(crop.value.x, crop.value.y, crop.value.w, crop.value.h);
  context.clip();
  marks.value.forEach((mark) => drawMark(context, mark));
  if (currentMark.value) drawMark(context, currentMark.value);
  context.restore();
  return composed;
};

const cropScreenshot = (composed: HTMLCanvasElement) => {
  const output = document.createElement('canvas');
  output.width = Math.max(1, Math.round(crop.value.w));
  output.height = Math.max(1, Math.round(crop.value.h));
  const outputContext = output.getContext('2d');
  if (!outputContext) throw new Error('无法创建截图导出画布');
  outputContext.drawImage(
    composed,
    Math.round(crop.value.x),
    Math.round(crop.value.y),
    output.width,
    output.height,
    0,
    0,
    output.width,
    output.height,
  );
  return output;
};

const canvasBlob = async () => {
  const image = screenImage.value;
  if (!image || !hasSelection.value) throw new Error('请先选择截图区域');
  const output = cropScreenshot(createComposedCanvas(image));
  return new Promise<Blob>((resolve, reject) => {
    output.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('PNG 编码失败'))),
      'image/png',
    );
  });
};

const blobBase64 = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

const finishSession = () => invokeCommand<void>('finish_screenshot_session');

const insertImage = async () => {
  if (isBrowserPreview) {
    errorText.value = '网页预览仅用于检查截图界面，不会写入笔记';
    return;
  }
  if (!target.value) {
    errorText.value = '请先选择目标笔记';
    return;
  }
  isWorking.value = true;
  errorText.value = '';
  try {
    const blob = await canvasBlob();
    const location = target.value.location;
    const response = await invokeCommand<{
      outcome: 'inserted' | 'blockedByEditor';
      blockUuid?: string;
    }>('commit_screenshot', {
      request: { location, bytesBase64: await blobBase64(blob), alt: altText.value },
    });
    if (response.outcome === 'blockedByEditor') {
      errorText.value = '目标笔记正在编辑，请先保存并返回后重试';
      return;
    }
    await setSetting(TARGET_KEY, targetKey.value);
    await navigator.clipboard
      ?.write([new ClipboardItem({ 'image/png': blob })])
      .catch(() => undefined);
    const targetName = target.value.title;
    await invokeCommand<void>('notify_screenshot_inserted', { noteTitle: targetName }).catch(
      () => undefined,
    );
    await emit('capture-success', `已插入「${targetName}」`);
    await finishSession();
  } catch (error) {
    errorText.value = String(error);
  } finally {
    isWorking.value = false;
  }
};

const cancel = () => {
  if (isBrowserPreview) {
    window.parent.postMessage({ type: 'capture-preview-close' }, window.location.origin);
    return;
  }
  void finishSession().catch((error) => (errorText.value = String(error)));
};

onMounted(async () => {
  if (isBrowserPreview) {
    window.addEventListener('keydown', onKeyDown);
    await displayFrame(createBrowserPreviewFrame());
    return;
  }
  stopCaptureLoading = await listen('capture-loading', () => {
    isPreparingFrame.value = true;
    errorText.value = '';
  });
  stopFrame = await listen<Frame>('capture-frame', (event) => void displayFrame(event.payload));
  stopShortcutError = await listen<string>(
    'capture-shortcut-unavailable',
    (event) => (errorText.value = event.payload),
  );
  const pendingFrame = await invokeCommand<Frame | null>('take_pending_capture_frame').catch(
    () => null,
  );
  window.addEventListener('keydown', onKeyDown);
  if (pendingFrame) await displayFrame(pendingFrame);
});

const onKeyDown = (event: KeyboardEvent) => {
  if (isPreparingFrame.value) return;
  if (event.key === 'Escape') cancel();
  if (event.key === 'Enter') {
    event.preventDefault();
    if (hasSelection.value) void insertImage();
  }
  if (/^[1-5]$/.test(event.key)) {
    tool.value = ['pen', 'line', 'arrow', 'rect', 'mosaic'][Number(event.key) - 1] as Tool;
  }
  if (hasSelection.value && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
    event.preventDefault();
    void canvasBlob().then((blob) =>
      navigator.clipboard?.write([new ClipboardItem({ 'image/png': blob })]),
    );
  }
  if (hasSelection.value && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
  }
};

onUnmounted(() => {
  stopCaptureLoading?.();
  stopFrame?.();
  stopShortcutError?.();
  if (drawRafId) cancelAnimationFrame(drawRafId);
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<template>
  <v-app class="capture-app">
    <div class="capture-stage">
      <main class="canvas-stage">
        <canvas
          ref="canvasRef"
          class="capture-canvas"
          @pointerdown="onPointerDown"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerUp"
        />
      </main>

      <div v-if="isPreparingFrame" class="capture-loading">
        <v-progress-circular indeterminate color="primary" />
        <span>正在准备截图…</span>
      </div>

      <v-card class="capture-dock" color="surface" elevation="8" rounded="xl">
        <div class="capture-dock__content">
          <v-btn-toggle v-model="tool" mandatory class="tool-toggle">
            <v-btn value="select" :icon="mdiCrop" title="框选区域" />
            <v-btn value="pen" :icon="mdiPencil" title="画笔" :disabled="!hasSelection" />
            <v-btn value="line" :icon="mdiMinus" title="直线" :disabled="!hasSelection" />
            <v-btn value="arrow" :icon="mdiArrowTopRight" title="箭头" :disabled="!hasSelection" />
            <v-btn
              value="rect"
              :icon="mdiRectangleOutline"
              title="矩形"
              :disabled="!hasSelection"
            />
            <v-btn value="mosaic" :icon="mdiEraser" title="马赛克" :disabled="!hasSelection" />
          </v-btn-toggle>
          <span class="dock-hint text-body-small text-medium-emphasis">{{
            hasSelection ? '区域已选，可直接标注' : '拖动框选区域'
          }}</span>
          <v-btn-toggle
            v-if="tool !== 'select'"
            v-model="color"
            mandatory
            class="color-swatches"
            variant="text"
            density="comfortable"
            aria-label="画笔颜色"
          >
            <v-btn
              v-for="swatch in colorSwatches"
              :key="swatch.value"
              :value="swatch.value"
              :aria-label="`颜色：${swatch.label}`"
              :title="swatch.label"
              :class="{ 'is-selected': color === swatch.value }"
              class="swatch-btn"
              icon
              size="small"
              variant="text"
            >
              <span class="swatch-dot" :style="{ '--swatch': swatch.value }" />
            </v-btn>
          </v-btn-toggle>
          <v-slider
            v-if="tool !== 'select'"
            v-model="strokeWidth"
            min="2"
            max="24"
            step="1"
            hide-details
            thumb-size="14"
            class="stroke-slider"
            aria-label="笔画粗细"
          />
          <v-btn :icon="mdiUndo" variant="text" :disabled="!canUndo" title="撤销" @click="undo" />
          <v-btn :icon="mdiRedo" variant="text" :disabled="!canRedo" title="重做" @click="redo" />
          <v-btn
            :icon="mdiClose"
            variant="text"
            title="取消截图"
            aria-label="取消截图"
            @click="cancel"
          />
          <v-btn variant="text" @click="selectFullScreen">全屏</v-btn>
          <v-menu location="top" :close-on-content-click="false">
            <template #activator="{ props }">
              <v-btn
                v-bind="props"
                :icon="mdiDotsHorizontal"
                variant="text"
                title="更多选项"
                aria-label="更多选项"
              />
            </template>
            <v-list min-width="280">
              <v-list-item>
                <v-select
                  v-model="targetKey"
                  :items="targets"
                  item-title="title"
                  item-value="key"
                  label="目标笔记"
                  density="compact"
                  hide-details
                />
              </v-list-item>
              <v-list-item>
                <v-text-field v-model="altText" label="图片说明" density="compact" hide-details />
              </v-list-item>
              <v-list-item title="新建目标笔记" @click="newNoteDialog = true" />
            </v-list>
          </v-menu>
          <v-btn
            color="primary"
            :loading="isWorking"
            :disabled="!hasSelection"
            :prepend-icon="mdiCheck"
            @click="insertImage"
            >插入</v-btn
          >
        </div>
      </v-card>

      <v-snackbar
        :model-value="Boolean(errorText)"
        color="error"
        location="top"
        :timeout="5000"
        @update:model-value="(value) => !value && (errorText = '')"
        >{{ errorText }}</v-snackbar
      >
      <v-dialog v-model="newNoteDialog" max-width="420">
        <v-card>
          <v-card-title>新建目标笔记</v-card-title>
          <v-card-text
            ><v-text-field
              v-model="newNoteName"
              label="笔记名称"
              autofocus
              @keyup.enter="createNote"
          /></v-card-text>
          <v-card-actions>
            <v-spacer />
            <v-btn variant="text" @click="newNoteDialog = false">取消</v-btn>
            <v-btn color="primary" :loading="isWorking" @click="createNote">创建</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </div>
  </v-app>
</template>

<style>
html,
body,
#app,
.capture-app {
  width: 100%;
  height: 100%;
  margin: 0;
  overflow: hidden;
  background: rgb(var(--v-theme-background));
}

.capture-stage {
  position: relative;
  display: grid;
  width: 100%;
  height: 100%;
  place-items: center;
  overflow: hidden;
  background: rgb(var(--v-theme-scrim));
}

.capture-loading {
  position: absolute;
  z-index: 4;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 12px;
  inset: 0;
  background: rgb(var(--v-theme-scrim));
  color: rgb(var(--v-theme-on-scrim));
}

.canvas-stage {
  display: grid;
  width: 100%;
  height: 100%;
  place-items: center;
}

.capture-canvas {
  z-index: 1;
  display: block;
  max-width: 100vw;
  max-height: 100vh;
  object-fit: contain;
  cursor: crosshair;
  touch-action: none;
}

.capture-dock {
  position: absolute;
  z-index: 2;
  bottom: 24px;
  left: 50%;
  max-width: calc(100vw - 32px);
  transform: translateX(-50%);
}

.capture-dock__content {
  display: flex;
  flex-wrap: wrap;
  max-width: calc(100vw - 32px);
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
}

.dock-hint {
  padding: 0 8px;
  white-space: nowrap;
}

.tool-toggle {
  flex: 0 0 auto;
}

.tool-toggle .v-btn {
  width: 36px;
  min-width: 36px;
}

.color-swatches {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 2px;
  padding: 4px;
  height: auto;
  border-radius: 999px;
  background: rgba(var(--v-theme-on-surface), 0.06);
}

/* 按钮本体：圆形、去掉 toggle 自带的激活底色 */
.color-swatches :deep(.v-btn) {
  width: 32px;
  height: 32px;
  min-width: 32px;
  border-radius: 50%;
  background: transparent !important;
}

/* 色块本体 */
.swatch-dot {
  display: block;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--swatch);
  /* 内描边保证白色 / 浅色色块在浅色背景下也可见 */
  box-shadow: inset 0 0 0 1px rgba(var(--v-theme-on-surface), 0.25);
  transition:
    transform 0.15s ease,
    box-shadow 0.15s ease;
}

.color-swatches :deep(.v-btn:hover) .swatch-dot {
  transform: scale(1.08);
}

/* 选中态：外圈环，用表面色做留白，再套一层色块同色 */
.color-swatches :deep(.v-btn.is-selected) .swatch-dot {
  box-shadow:
    0 0 0 2px rgb(var(--v-theme-surface)),
    0 0 0 4px var(--swatch),
    inset 0 0 0 1px rgba(var(--v-theme-on-surface), 0.25);
}

.stroke-slider {
  flex: 0 1 76px;
  min-width: 60px;
  margin-inline: 4px;
}

@media (max-width: 900px) {
  .capture-dock {
    bottom: 12px;
  }

  .capture-dock__content {
    justify-content: center;
  }
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    transition-duration: 1ms !important;
    animation-duration: 1ms !important;
  }
}
</style>
