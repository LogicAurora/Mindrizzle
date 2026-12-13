<template>
  <svg class="annotation-svg" :style="{ zIndex: Z_LAYER.annotation }" aria-hidden="true">
    <g
      v-for="shape in renderedShapes"
      :key="shape.id"
      class="annotation-shape"
      :class="{ 'annotation-selected': shape.id === selectedId }"
      :style="colorStyleOf(shape)"
    >
      <template v-if="shape.segments">
        <path
          v-for="(segment, index) in shape.segments"
          :key="index"
          class="annotation-path"
          :d="segment.d"
          :style="{ strokeWidth: `${segment.width}px` }"
          :opacity="segment.opacity"
        />
      </template>
      <path
        v-else
        class="annotation-path"
        :d="shape.d"
        :style="{ strokeWidth: `${shape.width ?? props.strokeWidth}px` }"
        :opacity="shape.opacity"
      />
      <polygon v-if="shape.arrow" class="annotation-arrow" :points="shape.arrow" />
    </g>
    <g v-if="selectedBounds && tool === 'select'" class="annotation-selection">
      <rect
        :x="selectedBounds.x"
        :y="selectedBounds.y"
        :width="selectedBounds.w"
        :height="selectedBounds.h"
        :transform="selectedTransform"
        class="annotation-selection-box"
      />
      <circle
        v-for="handle in selectedHandles"
        :key="handle.key"
        :cx="handle.x"
        :cy="handle.y"
        r="4"
        :transform="selectedTransform"
        class="annotation-selection-handle"
      />
    </g>
    <g v-if="draftShape" class="annotation-shape" :style="colorStyleOf(draftShape)">
      <template v-if="draftShape.segments">
        <path
          v-for="(segment, index) in draftShape.segments"
          :key="index"
          class="annotation-path annotation-draft"
          :d="segment.d"
          :style="{ strokeWidth: `${segment.width}px` }"
          :opacity="segment.opacity"
        />
      </template>
      <path
        v-else
        class="annotation-path annotation-draft"
        :d="draftShape.d"
        :style="{ strokeWidth: `${draftShape.width ?? props.strokeWidth}px` }"
        :opacity="draftShape.opacity"
      />
      <polygon
        v-if="draftShape.arrow"
        class="annotation-arrow annotation-draft"
        :points="draftShape.arrow"
      />
    </g>
  </svg>
  <div class="annotation-text-layer" :style="{ zIndex: Z_LAYER.annotation }">
    <template v-for="item in textItems" :key="item.id">
      <div
        v-if="editingId !== item.id"
        class="annotation-text"
        :class="{ 'annotation-selected': item.id === selectedId }"
        :style="textStyleOf(item)"
      >
        {{ item.text }}
      </div>
    </template>
  </div>
  <Teleport to=".canvas-container" defer>
    <textarea
      v-if="editingItem"
      :ref="setEditorRef"
      class="annotation-text-editor"
      spellcheck="false"
      :style="editorStyle"
      :value="editingText"
      placeholder="输入文本"
      @pointerdown.stop
      @mousedown.stop
      @click.stop
      @input="onTextInput"
      @blur="commitTextEdit"
      @keydown.esc.stop.prevent="cancelTextEdit"
      @keydown.ctrl.enter.stop.prevent="commitTextEdit"
    />
  </Teleport>
  <Teleport to=".canvas-container" defer>
    <div
      v-if="active"
      class="annotation-catcher"
      data-cursor="crosshair"
      :style="{ zIndex: Z_LAYER.annotationCatcher }"
      @pointerdown="onPointerDown"
      @mousedown.stop
      @click.stop
    />
  </Teleport>
  <Teleport to=".canvas-container" defer>
    <div
      v-for="handle in tool === 'select' && selectedId ? selectedHandles : []"
      :key="`resize-${handle.key}`"
      class="annotation-resize-hit-target"
      :data-cursor="handle.cursor"
      :style="selectionHandleStyleOf(handle)"
      aria-hidden="true"
      @pointerdown.stop="startResize($event, handle)"
      @mousedown.stop
      @click.stop
    />
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';

import {
  smoothPressureStrokeWasm,
  transformAnnotationPointsWasm,
} from '../../../utils/canvasGeometryWasm.ts';
import { generateBlockUuid } from '../../../utils/blockUuid.ts';
import type { Point } from '../../../utils/canvasCoords.ts';
import {
  arrowHeadOf,
  boundsOfAnnotation,
  connectorPathOf,
  DEFAULT_TEXT_FONT_SIZE,
  DEFAULT_TEXT_WIDTH,
  hitAnnotationId,
  MAX_TEXT_FONT_SIZE,
  MIN_TEXT_FONT_SIZE,
  previewConnectorPath,
  type AnnotationBounds,
  type AnnotationBlock,
  type AnnotationConnector,
  type AnnotationItem,
  type AnnotationStroke,
  type AnnotationText,
  type AnnotationTool,
} from './annotationModel.ts';
import { Z_LAYER } from './zIndex.ts';

const props = defineProps<{
  items: AnnotationItem[];
  blocks: AnnotationBlock[];
  tool: AnnotationTool;
  active: boolean;
  zoom: number;
  color: string;
  selectedId: string | null;
  strokeWidth: number;
  speedEnabled: boolean;
  toContent: (clientX: number, clientY: number) => Point | null;
  toViewport: (x: number, y: number) => Point;
}>();

const emit = defineEmits<{
  create: [item: AnnotationItem];
  update: [item: AnnotationItem];
  erase: [id: string];
  select: [id: string | null];
}>();

interface RenderedShape {
  id: string;
  d: string;
  arrow: string | null;
  color?: string;
  width?: number;
  opacity?: number;
  segments?: { d: string; width: number; opacity: number }[];
}

interface SelectionHandle {
  key: 'nw' | 'ne' | 'se' | 'sw';
  x: number;
  y: number;
  corner: 'nw' | 'ne' | 'se' | 'sw';
  cursor: 'nwse-resize' | 'nesw-resize';
}

type SelectionCorner = SelectionHandle['corner'];

interface SelectionSession {
  id: string;
  mode: 'move' | 'resize';
  start: Point;
  original: AnnotationItem;
  corner?: SelectionCorner;
}

interface ResizeInput {
  bounds: AnnotationBounds;
  scaleX: number;
  scaleY: number;
  corner: SelectionCorner;
}

const ERASE_TOLERANCE = 10;
const SELECTION_HANDLE_TOLERANCE = 8;
const MIN_POINT_STEP = 2;
const SPEED_REFERENCE_PX_MS = 0.35;
const MIN_SPEED_WEIGHT = 0.12;
const SPEED_WEIGHT_SMOOTHING = 0.15;

const draft = ref<AnnotationItem | null>(null);
const draftRevision = ref(0);
const previewPoint = ref<Point | null>(null);
const textDraft = ref<AnnotationText | null>(null);
const editingId = ref<string | null>(null);
const editingText = ref('');
const editorEl = ref<HTMLTextAreaElement | null>(null);
let isDrawing = false;
let lastPenPoint: Point | null = null;
let lastPenTime = 0;
let lastSpeedWeight = 0.5;
let selectionSession: SelectionSession | null = null;
let resizeFrameId = 0;
let pendingResizePoint: Point | null = null;

const blockMap = computed(() => new Map(props.blocks.map(({ uuid, rect }) => [uuid, rect])));

const selectedBounds = computed(() => {
  if (!props.selectedId) return null;
  const item = props.items.find((current) => current.id === props.selectedId);
  return item ? boundsOfAnnotation(item, blockMap.value) : null;
});

const selectedTransform = computed(() => {
  const bounds = selectedBounds.value;
  if (!bounds || !bounds.rotation) return undefined;
  return `rotate(${(bounds.rotation * 180) / Math.PI} ${bounds.cx} ${bounds.cy})`;
});

const selectedHandles = computed<SelectionHandle[]>(() => {
  const bounds = selectedBounds.value;
  if (!bounds) return [];
  return [
    { key: 'nw', x: bounds.x, y: bounds.y, corner: 'nw', cursor: 'nwse-resize' },
    { key: 'ne', x: bounds.x + bounds.w, y: bounds.y, corner: 'ne', cursor: 'nesw-resize' },
    {
      key: 'se',
      x: bounds.x + bounds.w,
      y: bounds.y + bounds.h,
      corner: 'se',
      cursor: 'nwse-resize',
    },
    { key: 'sw', x: bounds.x, y: bounds.y + bounds.h, corner: 'sw', cursor: 'nesw-resize' },
  ];
});

const selectionHandleStyleOf = (handle: SelectionHandle) => {
  const bounds = selectedBounds.value;
  if (!bounds) return {};
  const angle = bounds.rotation;
  const offsetX = handle.x - bounds.cx;
  const offsetY = handle.y - bounds.cy;
  const point = props.toViewport(
    bounds.cx + offsetX * Math.cos(angle) - offsetY * Math.sin(angle),
    bounds.cy + offsetX * Math.sin(angle) + offsetY * Math.cos(angle),
  );
  const size = SELECTION_HANDLE_TOLERANCE * 2;
  return {
    left: `${point.x}px`,
    top: `${point.y}px`,
    width: `${size}px`,
    height: `${size}px`,
    zIndex: Z_LAYER.annotationSelectionHandles,
  };
};

const colorStyleOf = (shape: RenderedShape): Record<string, string> | undefined =>
  shape.color ? { '--annotation-color': shape.color } : undefined;

const smoothedPressureOf = (pressure: number[] | undefined, segmentIndex: number): number => {
  if (!pressure) return 0.5;
  const start = Math.max(0, segmentIndex - 2);
  const end = Math.min(pressure.length - 1, segmentIndex + 3);
  let total = 0;
  let count = 0;
  for (let index = start; index <= end; index++) {
    total += pressure[index];
    count++;
  }
  return count > 0 ? total / count : 0.5;
};

const strokeShapeOf = (item: AnnotationStroke): RenderedShape | null => {
  const width = item.width ?? props.strokeWidth;
  const opacity = item.opacity ?? 1;
  if (item.points.length === 1) {
    const point = item.points[0];
    return {
      id: item.id,
      d: `M ${point.x} ${point.y} l 0.01 0.01`,
      arrow: null,
      color: item.color,
      width,
      opacity,
    };
  }
  if (item.points.length < 2) return null;
  if (!item.pressure || item.pressure.length !== item.points.length) {
    const d = item.points
      .map((point) => `${Math.round(point.x)} ${Math.round(point.y)}`)
      .join(' L ');
    return { id: item.id, d: `M ${d}`, arrow: null, color: item.color, width, opacity };
  }
  const segments = item.points.slice(1).map((point, index) => {
    const previous = item.points[index];
    const pressure = smoothedPressureOf(item.pressure, index);
    return {
      d: `M ${previous.x} ${previous.y} L ${point.x} ${point.y}`,
      width: Math.max(0.5, width * (0.2 + pressure * 2.8)),
      opacity,
    };
  });
  return { id: item.id, d: '', arrow: null, color: item.color, width, opacity, segments };
};

const connectorShapeOf = (item: AnnotationConnector): RenderedShape | null => {
  const from = blockMap.value.get(item.fromUuid);
  const to = blockMap.value.get(item.toUuid);
  if (!from || !to) return null;
  const path = connectorPathOf(from, to, item);
  return {
    id: item.id,
    d: path.d,
    arrow: item.shape === 'arrow' ? arrowHeadOf(path) : null,
    color: item.color,
  };
};

const toRenderedShape = (item: AnnotationItem): RenderedShape | null => {
  if (item.kind === 'stroke') return strokeShapeOf(item);
  if (item.kind === 'connector') return connectorShapeOf(item);
  return null;
};

const renderedShapes = computed(() =>
  props.items.map(toRenderedShape).filter((shape): shape is RenderedShape => !!shape),
);

const textItems = computed<AnnotationText[]>(() => {
  const list = props.items.filter((item): item is AnnotationText => item.kind === 'text');
  return textDraft.value ? [...list, textDraft.value] : list;
});

const textStyleOf = (item: AnnotationText): Record<string, string> => {
  const width = item.width ?? DEFAULT_TEXT_WIDTH;
  const fontSize = item.fontSize ?? DEFAULT_TEXT_FONT_SIZE;
  const rotation = item.rotation ?? 0;
  const style: Record<string, string> = {
    left: `${item.x}px`,
    top: `${item.y}px`,
    width: `${width}px`,
    fontSize: `${fontSize}px`,
    transformOrigin: `${width / 2}px ${fontSize * 0.7}px`,
    transform: `rotate(${(rotation * 180) / Math.PI}deg)`,
  };
  if (item.color) style['--annotation-color'] = item.color;
  return style;
};

const editingItem = computed<AnnotationText | null>(() => {
  const id = editingId.value;
  if (!id) return null;
  if (textDraft.value?.id === id) return textDraft.value;
  return (
    props.items.find((item): item is AnnotationText => item.kind === 'text' && item.id === id) ??
    null
  );
});

const editorStyle = computed<Record<string, string>>(() => {
  const item = editingItem.value;
  if (!item) return {};
  const point = props.toViewport(item.x, item.y);
  const style: Record<string, string> = {
    left: `${point.x}px`,
    top: `${point.y}px`,
    width: `${(item.width ?? DEFAULT_TEXT_WIDTH) * props.zoom}px`,
    fontSize: `${(item.fontSize ?? DEFAULT_TEXT_FONT_SIZE) * props.zoom}px`,
    zIndex: String(Z_LAYER.annotationEditor),
  };
  if (item.color) style['--annotation-color'] = item.color;
  return style;
});

const setEditorRef = (el: unknown) => {
  editorEl.value = el instanceof HTMLTextAreaElement ? el : null;
};

const syncEditorHeight = (el: HTMLTextAreaElement) => {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
};

const focusEditor = async () => {
  await nextTick();
  const el = editorEl.value;
  if (!el) return;
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
  syncEditorHeight(el);
};

const beginTextEdit = (item: AnnotationText) => {
  editingId.value = item.id;
  editingText.value = item.text;
  void focusEditor();
};

const onTextInput = (event: Event) => {
  const el = event.target as HTMLTextAreaElement;
  editingText.value = el.value;
  syncEditorHeight(el);
};

const finishTextEdit = (commit: boolean) => {
  const id = editingId.value;
  if (!id) return;
  editingId.value = null;
  const value = commit ? editingText.value.trim() : '';
  editingText.value = '';
  const draftItem = textDraft.value;
  textDraft.value = null;
  if (draftItem?.id === id) {
    if (value) emit('create', { ...draftItem, text: value });
    return;
  }
  const existing = props.items.find(
    (item): item is AnnotationText => item.kind === 'text' && item.id === id,
  );
  if (!existing) return;
  if (!value) emit('erase', id);
  else if (value !== existing.text) emit('update', { ...existing, text: value });
};

const commitTextEdit = () => finishTextEdit(true);
const cancelTextEdit = () => finishTextEdit(false);

const draftShape = computed<RenderedShape | null>(() => {
  void draftRevision.value;
  const item = draft.value;
  if (!item) return null;
  if (item.kind === 'stroke') return strokeShapeOf(item);
  if (item.kind !== 'connector') return null;
  const point = previewPoint.value;
  const from = blockMap.value.get(item.fromUuid);
  if (!point || !from) return null;
  const path = previewConnectorPath(from, point, item);
  return {
    id: item.id,
    d: path.d,
    arrow: item.shape === 'arrow' ? arrowHeadOf(path) : null,
    color: item.color,
  };
});

// 命中测试按 z 从高到低找，blocks 由画布按层级升序传入
const blockAtPoint = (point: Point): AnnotationBlock | null => {
  for (let i = props.blocks.length - 1; i >= 0; i--) {
    const { uuid, rect } = props.blocks[i];
    const isInside =
      point.x >= rect.x &&
      point.x <= rect.x + rect.w &&
      point.y >= rect.y &&
      point.y <= rect.y + rect.h;
    if (isInside) return { uuid, rect };
  }
  return null;
};

const hitInputOf = (point: Point) => ({
  items: props.items,
  point,
  tolerance: ERASE_TOLERANCE / props.zoom,
  blockMap: blockMap.value,
});

const eraseAt = (point: Point) => {
  const id = hitAnnotationId(hitInputOf(point));
  if (id) emit('erase', id);
};

const smoothStroke = (item: AnnotationStroke): AnnotationStroke => {
  if (!item.pressure || item.pressure.length !== item.points.length) return item;
  const input = new Float64Array(item.points.length * 3);
  item.points.forEach((point, index) => {
    input[index * 3] = point.x;
    input[index * 3 + 1] = point.y;
    input[index * 3 + 2] = item.pressure?.[index] ?? 0.5;
  });
  const output = smoothPressureStrokeWasm(input, 0.18);
  const points: Point[] = [];
  const pressure: number[] = [];
  for (let index = 0; index < output.length / 3; index++) {
    points.push({ x: output[index * 3], y: output[index * 3 + 1] });
    pressure.push(output[index * 3 + 2]);
  }
  return { ...item, points, pressure };
};

const transformStroke = (
  item: AnnotationStroke,
  bounds: { cx: number; cy: number },
  scaleX: number,
  scaleY: number,
  rotation: number,
  translateX: number,
  translateY: number,
): AnnotationStroke => {
  const input = new Float64Array(item.points.length * 3);
  item.points.forEach((point, index) => {
    input[index * 3] = point.x;
    input[index * 3 + 1] = point.y;
    input[index * 3 + 2] = item.pressure?.[index] ?? 0.5;
  });
  const output = transformAnnotationPointsWasm(
    input,
    bounds.cx,
    bounds.cy,
    scaleX,
    scaleY,
    rotation,
    translateX,
    translateY,
  );
  const points: Point[] = [];
  for (let index = 0; index < output.length / 3; index++) {
    points.push({ x: output[index * 3], y: output[index * 3 + 1] });
  }
  return { ...item, points };
};

const speedWeightOf = (point: Point, event: PointerEvent): number => {
  if (!props.speedEnabled || !lastPenPoint || lastPenTime <= 0) return 0.5;
  const elapsed = Math.max(1, event.timeStamp - lastPenTime);
  const pointDistance = Math.hypot(point.x - lastPenPoint.x, point.y - lastPenPoint.y) * props.zoom;
  const movementDistance = Math.hypot(event.movementX, event.movementY);
  const visualDistance = Math.max(pointDistance, movementDistance);
  const speed = visualDistance / elapsed;
  const target = 1 - Math.min(1, speed / SPEED_REFERENCE_PX_MS);
  const weight = Math.max(
    MIN_SPEED_WEIGHT,
    lastSpeedWeight * SPEED_WEIGHT_SMOOTHING + target * (1 - SPEED_WEIGHT_SMOOTHING),
  );
  lastSpeedWeight = weight;
  return weight;
};

const appendPenPoint = (point: Point, event: PointerEvent) => {
  const item = draft.value;
  if (!item || item.kind !== 'stroke') return;
  const last = item.points[item.points.length - 1];
  if (Math.hypot(point.x - last.x, point.y - last.y) * props.zoom < MIN_POINT_STEP) return;
  item.points.push(point);
  if (item.pressure) item.pressure.push(speedWeightOf(point, event));
  lastPenPoint = point;
  lastPenTime = event.timeStamp;
  draftRevision.value++;
};

const startDraw = (point: Point, event: PointerEvent) => {
  isDrawing = true;
  if (props.tool === 'pen') {
    draft.value = {
      id: generateBlockUuid(),
      kind: 'stroke',
      points: [point],
      pressure: props.speedEnabled ? [0.5] : undefined,
      width: props.strokeWidth,
      color: props.color,
    };
    lastPenPoint = point;
    lastPenTime = event.timeStamp;
    lastSpeedWeight = 0.5;
    draftRevision.value++;
    return;
  }
  const shape = props.tool;
  if (shape === 'eraser' || shape === 'select' || shape === 'text') {
    isDrawing = false;
    return;
  }
  const from = blockAtPoint(point);
  if (!from) {
    isDrawing = false;
    return;
  }
  draft.value = {
    id: generateBlockUuid(),
    kind: 'connector',
    shape,
    fromUuid: from.uuid,
    toUuid: '',
    color: props.color,
  };
  previewPoint.value = point;
};

// useHoverState 在 zoom≠1 时会在 window 捕获阶段 stopPropagation 掉真实 pointermove，
// 元素级监听收不到移动，所以绘制会话期间改挂 window 捕获阶段（同节点捕获监听不受 stopPropagation 影响）
const watchDrawSession = () => {
  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('pointercancel', onPointerUp, true);
};

const unwatchDrawSession = () => {
  window.removeEventListener('pointermove', onPointerMove, true);
  window.removeEventListener('pointerup', onPointerUp, true);
  window.removeEventListener('pointercancel', onPointerUp, true);
};

const onPointerDown = (e: PointerEvent) => {
  if (!props.active || !e.isTrusted || e.button !== 0) return;
  const point = props.toContent(e.clientX, e.clientY);
  if (!point) return;
  e.preventDefault();
  // 正在编辑时先提交并吃掉本次按下，避免同一次点击穿透去新建文本或触发画布/块操作
  if (editingId.value) {
    finishTextEdit(true);
    return;
  }
  if (props.tool === 'select') {
    const id = hitAnnotationId(hitInputOf(point));
    emit('select', id);
    if (!id) return;
    const item = props.items.find((current) => current.id === id);
    const bounds = item ? boundsOfAnnotation(item, blockMap.value) : null;
    if (!item || !bounds) return;
    const tolerance = SELECTION_HANDLE_TOLERANCE / props.zoom;
    let mode: 'move' | 'resize' = 'move';
    let corner: SelectionCorner | undefined;
    const handle = selectedHandles.value.find(
      (candidate) => Math.hypot(point.x - candidate.x, point.y - candidate.y) <= tolerance,
    );
    if (handle) {
      mode = 'resize';
      corner = handle.corner;
    }
    selectionSession = { id, mode, start: point, original: item, corner };
    isDrawing = true;
    watchDrawSession();
    return;
  }
  if (props.tool === 'text') {
    const hitId = hitAnnotationId(hitInputOf(point));
    const hitItem = hitId ? props.items.find((item) => item.id === hitId) : null;
    if (hitItem?.kind === 'text') {
      beginTextEdit(hitItem);
      return;
    }
    const textItem: AnnotationText = {
      id: generateBlockUuid(),
      kind: 'text',
      x: point.x,
      y: point.y,
      text: '',
      color: props.color,
    };
    textDraft.value = textItem;
    beginTextEdit(textItem);
    return;
  }
  const catcher = e.currentTarget;
  // 合成事件的 pointerId 没有活跃指针，捕获会抛错；失败时依旧靠 window 监听收尾
  if (catcher instanceof HTMLElement) {
    try {
      catcher.setPointerCapture(e.pointerId);
    } catch {
      // 忽略，不影响主流程
    }
  }
  if (props.tool === 'eraser') {
    isDrawing = true;
    eraseAt(point);
  } else {
    startDraw(point, e);
  }
  if (isDrawing) watchDrawSession();
};

const startResize = (event: PointerEvent, handle: SelectionHandle) => {
  if (
    !props.active ||
    props.tool !== 'select' ||
    !event.isTrusted ||
    event.button !== 0 ||
    !props.selectedId
  )
    return;
  const point = props.toContent(event.clientX, event.clientY);
  const item = props.items.find((current) => current.id === props.selectedId);
  if (!point || !item) return;
  event.preventDefault();
  selectionSession = {
    id: item.id,
    mode: 'resize',
    start: point,
    original: item,
    corner: handle.corner,
  };
  isDrawing = true;
  watchDrawSession();
};

const resizedTextOf = (original: AnnotationText, input: ResizeInput): AnnotationText => {
  const { bounds, scaleX, scaleY, corner } = input;
  const resizedText = {
    ...original,
    width: Math.max(120, (original.width ?? DEFAULT_TEXT_WIDTH) * scaleX),
    fontSize: Math.min(
      MAX_TEXT_FONT_SIZE,
      Math.max(MIN_TEXT_FONT_SIZE, (original.fontSize ?? DEFAULT_TEXT_FONT_SIZE) * scaleY),
    ),
  };
  const resizedBounds = boundsOfAnnotation(resizedText, blockMap.value);
  return {
    ...resizedText,
    x: corner.includes('w') ? bounds.x + bounds.w - resizedText.width : bounds.x,
    y: corner.includes('n') && resizedBounds ? bounds.y + bounds.h - resizedBounds.h : bounds.y,
  };
};

const resizedStrokeOf = (original: AnnotationStroke, input: ResizeInput): AnnotationStroke => {
  const { bounds, scaleX, scaleY, corner } = input;
  const anchorX = corner.includes('w') ? bounds.x + bounds.w : bounds.x;
  const anchorY = corner.includes('n') ? bounds.y + bounds.h : bounds.y;
  const translateX = (anchorX - bounds.cx) * (1 - scaleX);
  const translateY = (anchorY - bounds.cy) * (1 - scaleY);
  return transformStroke(original, bounds, scaleX, scaleY, 0, translateX, translateY);
};

const resizeSelectedAnnotation = (session: SelectionSession, dx: number, dy: number) => {
  const bounds = boundsOfAnnotation(session.original, blockMap.value);
  if (!bounds || session.mode !== 'resize') return;
  const corner = session.corner ?? 'se';
  const signX = corner.includes('e') ? 1 : -1;
  const signY = corner.includes('s') ? 1 : -1;
  const scaleX = Math.max(0.1, (bounds.w + dx * signX) / Math.max(bounds.w, 1));
  const scaleY = Math.max(0.1, (bounds.h + dy * signY) / Math.max(bounds.h, 1));
  const input = { bounds, scaleX, scaleY, corner };
  if (session.original.kind === 'text') {
    emit('update', resizedTextOf(session.original, input));
  } else if (session.original.kind === 'stroke') {
    emit('update', resizedStrokeOf(session.original, input));
  }
};

const applyPendingResize = () => {
  const clientPoint = pendingResizePoint;
  pendingResizePoint = null;
  const session = selectionSession;
  if (!clientPoint || !isDrawing || !session || session.mode !== 'resize') return;
  const point = props.toContent(clientPoint.x, clientPoint.y);
  if (point)
    resizeSelectedAnnotation(session, point.x - session.start.x, point.y - session.start.y);
};

const scheduleResize = (event: PointerEvent) => {
  pendingResizePoint = { x: event.clientX, y: event.clientY };
  if (resizeFrameId) return;
  resizeFrameId = requestAnimationFrame(() => {
    resizeFrameId = 0;
    applyPendingResize();
  });
};

const flushResize = (event: PointerEvent) => {
  pendingResizePoint = { x: event.clientX, y: event.clientY };
  if (resizeFrameId) cancelAnimationFrame(resizeFrameId);
  resizeFrameId = 0;
  applyPendingResize();
};

const cancelResize = () => {
  if (resizeFrameId) cancelAnimationFrame(resizeFrameId);
  resizeFrameId = 0;
  pendingResizePoint = null;
};

const onPointerMove = (e: PointerEvent) => {
  if (!isDrawing || !e.isTrusted) return;
  const session = selectionSession;
  if (session?.mode === 'resize') {
    scheduleResize(e);
    return;
  }
  const point = props.toContent(e.clientX, e.clientY);
  if (!point) return;
  if (session) {
    const dx = point.x - session.start.x;
    const dy = point.y - session.start.y;
    const original = session.original;
    if (session.mode === 'move') {
      if (original.kind === 'text') {
        emit('update', { ...original, x: original.x + dx, y: original.y + dy });
      } else if (original.kind === 'stroke') {
        emit('update', transformStroke(original, { cx: 0, cy: 0 }, 1, 1, 0, dx, dy));
      }
    }
    return;
  }
  if (props.tool === 'eraser') {
    eraseAt(point);
    return;
  }
  const item = draft.value;
  if (!item) return;
  if (item.kind === 'stroke') {
    appendPenPoint(point, e);
  } else if (item.kind === 'connector') previewPoint.value = point;
};

const onPointerUp = (e: PointerEvent) => {
  if (!isDrawing || !e.isTrusted) return;
  if (selectionSession?.mode === 'resize') flushResize(e);
  isDrawing = false;
  unwatchDrawSession();
  if (selectionSession) {
    selectionSession = null;
    lastPenPoint = null;
    return;
  }
  if (props.tool === 'pen') {
    const finalPoint = props.toContent(e.clientX, e.clientY);
    if (finalPoint) appendPenPoint(finalPoint, e);
  }
  lastPenPoint = null;
  const item = draft.value;
  draft.value = null;
  previewPoint.value = null;
  if (!item) return;
  if (item.kind === 'stroke') {
    if (item.points.length >= 2) emit('create', smoothStroke(item));
    return;
  }
  if (item.kind !== 'connector') return;
  const point = props.toContent(e.clientX, e.clientY);
  const target = point ? blockAtPoint(point) : null;
  if (target && target.uuid !== item.fromUuid) emit('create', { ...item, toUuid: target.uuid });
};

// 切工具/退出批注时输入框会失焦，但仍兜底提交一次，避免草稿丢失
watch(
  () => props.tool,
  (tool) => {
    if (editingId.value && tool !== 'text') commitTextEdit();
  },
);
watch(
  () => props.active,
  (active) => {
    if (!active) commitTextEdit();
  },
);

onUnmounted(() => {
  cancelResize();
  unwatchDrawSession();
  if (editingId.value) finishTextEdit(false);
});
</script>

<style scoped>
.annotation-svg {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

.annotation-path {
  fill: none;
  stroke: var(--annotation-color, rgb(var(--v-theme-error)));
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.annotation-arrow {
  fill: var(--annotation-color, rgb(var(--v-theme-error)));
}

.annotation-selection-box {
  fill: none;
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 1.5;
  stroke-dasharray: 5 3;
  vector-effect: non-scaling-stroke;
}

.annotation-selection-handle {
  fill: rgb(var(--v-theme-surface));
  stroke: rgb(var(--v-theme-primary));
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}

.annotation-selected .annotation-path {
  stroke-width: 3.5;
}

.annotation-selected {
  filter: drop-shadow(0 0 3px rgb(var(--v-theme-primary) / 0.9));
}

.annotation-draft {
  opacity: 0.6;
  stroke-dasharray: 6 4;
}

.annotation-catcher {
  position: absolute;
  inset: 0;
  cursor: crosshair;
}

.annotation-resize-hit-target {
  position: absolute;
  transform: translate(-50%, -50%);
  border-radius: 50%;
}

.annotation-text-layer {
  position: absolute;
  left: 0;
  top: 0;
  pointer-events: none;
}

.annotation-text {
  position: absolute;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.4;
  color: var(--annotation-color, rgb(var(--v-theme-error)));
}

.annotation-text-editor {
  position: absolute;
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  border: 1px dashed rgb(var(--v-theme-primary));
  border-radius: 2px;
  outline: none;
  background: rgb(var(--v-theme-surface));
  color: var(--annotation-color, rgb(var(--v-theme-error)));
  font-family: 'Excalifont', 'Xiaolai SC', 'Noto Sans SC', sans-serif;
  line-height: 1.4;
  resize: none;
  overflow: hidden;
  pointer-events: auto;
}
</style>
