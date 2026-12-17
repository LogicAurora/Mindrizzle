<template>
  <v-sheet
    class="canvas-container"
    color="surface"
    :ref="setCanvasContainerRef"
    :data-cursor="isPanning ? 'drag' : undefined"
    :style="containerStyle"
    @click="handleCanvasClick"
    @mousedown="onCanvasMouseDown"
    @mousemove="onCanvasMousemove"
    @focusin="handleCanvasFocusin"
  >
    <!-- background-position 平移会每帧重绘整容器，所以独立成层用 transform 合成移动 -->
    <div class="canvas-dots" :style="dotsStyle" aria-hidden="true" />
    <!-- .canvas 平移后不覆盖整容器，所以事件挂容器级；data-layout-version 仅为订阅 layout 版本号（块已 markRaw） -->
    <div
      class="canvas"
      :class="{ panning: isPanning }"
      :style="canvasStyle"
      :data-layout-version="layoutVersion"
      spellcheck="false"
      ref="canvasRef"
    >
      <!-- SVG 在非整数坐标下光栅化易断续，所以用 HTML 色条渲染 -->
      <div class="connection-layer" aria-hidden="true">
        <div
          v-for="line in linkedConnections"
          :key="line.key"
          class="connection-segment"
          :style="connectionSegmentStyle(line)"
        />
      </div>
      <!-- 虚拟化切换必须换 key：自带壳的块只有整体重建才会重新 mount 内部编辑器 -->
      <component
        v-for="item in state.items"
        :key="`${documentEpoch}-${item.uuid}-${isVirtualized(item.uuid) ? 'v' : 'a'}`"
        :is="blockHostOf(item)"
        :ref="componentRefOf(item)"
        v-bind="blockDefinitionPropsOf(item)"
        :config="item.config"
        :virtualized="isVirtualized(item.uuid)"
        :snapshot="virtualSnapshots[item.uuid] ?? ''"
        :base="blockBasePropsOf(item)"
        @resizestart="resizeCallbacksOf(item).start"
        @resizing="resizeCallbacksOf(item).resizing"
        @resizestop="resizeCallbacksOf(item).resizestop"
        @dragstart="onFloatingHandleDown(item, $event)"
      />

      <AnnotationLayer
        :items="annotations"
        :blocks="annotationBlocks"
        :tool="annotationTool"
        :active="isAnnotationMode"
        :zoom="zoom"
        :color="annotationColor"
        :selected-id="selectedAnnotationId"
        :stroke-width="annotationStrokeWidth"
        :speed-enabled="annotationSpeedEnabled"
        :to-content="annotationPointOf"
        :to-viewport="annotationViewportPointOf"
        @create="addAnnotation"
        @update="updateAnnotation"
        @erase="eraseAnnotation"
        @select="selectAnnotation"
      />

      <v-fade-transition :duration="120">
        <div v-if="selectionBox" class="selection-box" :style="selectionBoxStyle"></div>
      </v-fade-transition>

      <!-- 描边需在拖拽栏之上保持连贯，所以用独立高层 overlay 渲染（data-uuid 供拖拽期命令式跟随） -->
      <template v-for="item in outlineRingItems" :key="`outline-${item.uuid}`">
        <v-fade-transition :duration="120">
          <div
            class="selected-outline"
            :data-uuid="item.uuid"
            :style="selectedOutlineStyle(item)"
          />
        </v-fade-transition>
      </template>

      <!-- 多块贴合时各自外扩 2px 会在接触边叠成 4px 粗线，所以改为并集轮廓：外扩矩形盖白、块矩形挖黑 -->
      <!-- 并集是一整层画不出归属块，若取 outline 会盖住多选时悬停出的拖拽栏，所以降到拖拽栏下一层 -->
      <v-fade-transition :duration="120">
        <svg
          v-if="outlineBands.length"
          class="selected-outline-union"
          :style="{ zIndex: Z_LAYER.outlineUnderDrag }"
          aria-hidden="true"
        >
          <defs>
            <mask
              :id="outlineMaskId"
              maskUnits="userSpaceOnUse"
              :x="outlineBounds.x"
              :y="outlineBounds.y"
              :width="outlineBounds.w"
              :height="outlineBounds.h"
            >
              <rect
                v-for="band in outlineBands"
                :key="`outer-${band.uuid}`"
                class="outline-band-outer"
                :data-uuid="band.uuid"
                :x="band.outer.x"
                :y="band.outer.y"
                :width="band.outer.w"
                :height="band.outer.h"
                :rx="OUTLINE_RADIUS"
                fill="#fff"
              />
              <rect
                v-for="band in outlineBands"
                :key="`inner-${band.uuid}`"
                class="outline-band-inner"
                :data-uuid="band.uuid"
                :x="band.inner.x"
                :y="band.inner.y"
                :width="band.inner.w"
                :height="band.inner.h"
                :rx="ROUNDED"
                fill="#000"
              />
            </mask>
          </defs>
          <rect
            class="selected-outline-union-fill"
            :x="outlineBounds.x"
            :y="outlineBounds.y"
            :width="outlineBounds.w"
            :height="outlineBounds.h"
            :mask="`url(#${outlineMaskId})`"
          />
        </svg>
      </v-fade-transition>

      <div
        v-if="outlineBands.length && outlineOwnerItem"
        class="selected-outline"
        :data-uuid="outlineOwnerItem.uuid"
        :style="selectedOutlineStyle(outlineOwnerItem)"
      />

      <div
        v-if="richTextDropTargetId"
        class="rich-text-drop-target"
        :style="richTextDropTargetStyle"
        aria-hidden="true"
      />

      <!-- 落点线要随画布 zoom/pan 变换，所以用 content 坐标定位在 .canvas 内 -->
      <div
        v-if="richTextDrop"
        class="rich-text-drop-line"
        :style="richTextDropLineStyle"
        aria-hidden="true"
      />

      <template v-for="p in paperclipCandidates" :key="`clip-${p.a}-${p.b}`">
        <div
          class="snap-paperclip"
          v-show="nearClipKey === p.key"
          :class="{ linked: p.linked }"
          :style="{ left: `${roundToPx(p.x)}px`, top: `${roundToPx(p.y)}px` }"
          :title="p.linked ? '点击分离' : '点击粘贴'"
          @mousedown.stop
          @click.stop="toggleLink(p.a, p.b)"
        >
          <v-icon size="16" :icon="mdiPaperclip" />
        </div>
      </template>

      <div
        v-if="hasHoverPointer && addPreviewKey && !isAnnotationMode && !isPanning"
        ref="addPreviewElement"
        class="add-preview"
        :style="addPreviewStaticStyle"
      >
        <span class="add-preview-label">{{ componentLabelOf(addPreviewKey) }}</span>
      </div>
    </div>
    <!-- 提示层不随 .canvas 的 zoom/translate 变换，直接贴容器边缘，所以挂在容器层 -->
    <ViewportEdgeMarkers
      ref="edgeMarkersRef"
      :path="edgeMarkerPath"
      :viewport="edgeMarkerViewport"
    />
    <div class="canvas-floating-layer" :style="canvasFloatingLayerStyle" />
    <AnnotationToolbar
      :visible="isAnnotationMode"
      :tool="annotationTool"
      :count="annotations.length"
      :color="annotationColor"
      :selected="selectedAnnotation"
      :stroke-width="annotationStrokeWidth"
      :speed-enabled="annotationSpeedEnabled"
      @set-tool="setAnnotationTool"
      @set-color="setAnnotationColor"
      @set-stroke-width="setAnnotationStrokeWidth"
      @set-speed-enabled="setAnnotationSpeedEnabled"
      @update-selected="patchSelectedAnnotation"
      @clear-selection="clearAnnotationSelection"
      @clear="clearAnnotations"
      @exit="setAnnotationMode(false)"
    />
  </v-sheet>
</template>

<script lang="ts">
export type {
  CanvasItem,
  ComponentController,
  RichTextConfig,
  CodeBlockConfig,
  ImageBlockConfig,
  WidgetConfig,
} from '../Registry/canvasComponents.ts';
</script>

<script setup lang="ts">
import {
  reactive,
  ref,
  shallowRef,
  triggerRef,
  nextTick,
  onMounted,
  onUnmounted,
  computed,
  watch,
  markRaw,
  useId,
  type Component,
  type CSSProperties,
  provide,
} from 'vue';

import 'excalifont/style.css';
import '@proj-airi/font-xiaolai/index.css';
import { mdiPaperclip } from '@mdi/js';
import {
  CANVAS_COMPONENTS,
  DEFAULT_COMPONENT_KEY,
  componentLabelOf,
  componentMetaOf,
  constraintsOf,
  heightChangableOf,
  widthChangableOf,
  type CanvasItem,
  type ComponentController,
  type Rect,
  type WidgetConfig,
} from '../Registry/canvasComponents.ts';
import { blockDefinitionOf, embeddedBlockOf } from '../Sdk/blockRegistry.ts';
import type { AnyBlockDefinition, BlockEnv } from '../Sdk/block.types.ts';
import PluginBlockHost from '../Sdk/PluginBlockHost.vue';
import {
  handleBarStyleOf,
  sideSettingsStyleOf,
  settingsBarRectOf as settingsBarRectOfContent,
  HANDLE_GAP,
  HANDLE_HEIGHT,
  OUTLINE_PX,
  type EdgeMask,
  type HandlePlacement,
} from './blockFloatGeometry.ts';
import type {
  BlockInteractionHandlers,
  BlockSize,
  CanvasViewData,
} from './canvasComponentControllers.ts';
import type { MdrCanvasComponentShellProps } from './MdrCanvasComponentBase.types.ts';
import type { ResizeConstraints } from '../Registry/resizeConstraints.ts';
import type { CanvasInteractionState } from './canvasInteractionState.ts';
import { Z_LAYER } from './zIndex.ts';
import AnnotationLayer from './AnnotationLayer.vue';
import AnnotationToolbar from '../AnnotationToolbar.vue';
import ViewportEdgeMarkers from './ViewportEdgeMarkers.vue';
import {
  buildEdgeMarkerPath,
  buildRectEdgeMarkerPath,
  createEdgeFrame,
} from './edgeMarkerGeometry.ts';
import {
  DEFAULT_ANNOTATION_COLOR,
  normalizeAnnotations,
  type AnnotationBlock,
  type AnnotationItem,
  type AnnotationPatch,
  type AnnotationText,
  type AnnotationTool,
} from './annotationModel.ts';
import { isTauri } from '@tauri-apps/api/core';
import { error as logError } from '@tauri-apps/plugin-log';
import {
  roundToVisual,
  contentToScreen,
  screenToContent,
  contentToVisual,
  type CanvasTransform,
  type Point,
  type ViewportOrigin,
} from '../../../utils/canvasCoords.ts';
import { claimMappedUuid, generateBlockUuid } from '../../../utils/blockUuid.ts';
import { canvasAutoPan } from '../../../utils/canvasAutoPan.ts';
import { adjacentPairsWasm } from '../../../utils/canvasGeometryWasm.ts';
import type {
  ClipboardBlock,
  ClipboardEntry,
  ClipboardSnapshot,
  ClipboardSource,
} from '../../../utils/blockClipboard.ts';
import { copyComponentFiles, isValidComponentUuid } from '../../../utils/componentDataStore.ts';
import { getErrorMessage } from '../../../utils/getErrorMessage.ts';
import { getCurrentNote } from '../../../utils/noteContext.ts';
import {
  collectExportThemeVars,
  inlineBlobAssets,
  stripInteractiveLayers,
  syncFormState,
} from '../../../utils/noteExport/exportAssets.ts';
import type { ExportBounds, ExportCanvasSnapshot } from '../../../utils/noteExport/types.ts';
import {
  getVisibleBlockRect,
  isFullyVisibleInCanvas,
  invalidateCanvasScaleCache,
} from '../Components/RichEditor/extensions/blockHandleUtils.ts';

// #region 编辑模式
const isEditMode = ref(true);
// #endregion 编辑模式

// #region 画布状态与 z 层
const state = reactive({
  items: [] as CanvasItem[],
  selectedIds: new Set<string>(),
});
// 同 uuid 块（复制笔记）切文档时也必须整体重建，所以把文档代次带进块 key
const documentEpoch = ref(0);

// 块对象已 markRaw（拖拽逐帧写 layout 不再触发全表 diff），所以纯几何变更须经版本号显式刷新
const layoutVersion = ref(0);
const markLayoutDirty = () => {
  layoutVersion.value++;
};

// 叠加层 z 固定（见 zIndex.ts），所以 zCounter 达阈值时按当前顺序重排为 1..N，防普通块盖住叠加层
const zMap = reactive<Record<string, number>>({});
let zCounter = 0;
const Z_LIMIT = Z_LAYER.itemZLimit;
const itemZ = (id: string): number => zMap[id] ?? 0;
const normalizeZMap = () => {
  const ids = Object.keys(zMap).sort((a, b) => zMap[a] - zMap[b]);
  ids.forEach((id, i) => {
    zMap[id] = i + 1;
  });
  zCounter = ids.length;
};
const bringToTop = (id: string) => {
  if (zMap[id] === zCounter && zCounter > 0) return;
  zMap[id] = ++zCounter;
  if (zCounter >= Z_LIMIT) normalizeZMap();
};

// 邻块会盖住块边缘内侧的缩放手柄，所以选中块 z 取 Z_LAYER.selectedBlock 提层
const SELECTED_Z_BASE = Z_LAYER.selectedBlock;
const blockZ = (id: string): number => {
  const isSelected = isEditMode.value && state.selectedIds.has(id);
  const isDragging = customDrag.active && customDrag.draggingUuids.has(id);
  const base = isSelected ? SELECTED_Z_BASE : 0;
  return Math.max(itemZ(id), isDragging ? Z_LAYER.dragHandle : base);
};

const isActive = (id: string): boolean => isEditMode.value && state.selectedIds.has(id);

// #region 批注
const annotations = ref<AnnotationItem[]>([]);
const isAnnotationMode = ref(false);
const annotationTool = ref<AnnotationTool>('pen');
const annotationColor = ref(DEFAULT_ANNOTATION_COLOR);
const annotationStrokeWidth = ref(2);
const annotationSpeedEnabled = ref(true);
const selectedAnnotationId = ref<string | null>(null);

const selectedAnnotation = computed<AnnotationItem | null>(() => {
  const id = selectedAnnotationId.value;
  return id ? (annotations.value.find((item) => item.id === id) ?? null) : null;
});

const annotationBlocks = computed<AnnotationBlock[]>(() => {
  void layoutVersion.value;
  return [...state.items]
    .sort((first, second) => blockZ(first.uuid) - blockZ(second.uuid))
    .map((item) => ({ uuid: item.uuid, rect: { ...layoutOf(item) } }));
});

const annotationPointOf = (clientX: number, clientY: number): Point | null => {
  const rect = canvasContainerRef.value?.getBoundingClientRect();
  if (!rect) return null;
  return screenToContent(canvasTransform(), rect, clientX, clientY);
};

// 文本框编辑器 Teleport 到容器层，所以返回相对 .canvas-container 的视觉坐标
const annotationViewportPointOf = (x: number, y: number): Point => {
  const rect = canvasContainerRef.value?.getBoundingClientRect();
  if (!rect) return { x: 0, y: 0 };
  const screen = contentToScreen(canvasTransform(), rect, x, y);
  return { x: screen.x - rect.left, y: screen.y - rect.top };
};

const addAnnotation = (item: AnnotationItem) => {
  annotations.value = [
    ...annotations.value,
    { ...item, color: item.color ?? annotationColor.value },
  ];
};

const updateAnnotation = (item: AnnotationItem) => {
  annotations.value = annotations.value.map((current) => (current.id === item.id ? item : current));
};

const hasAnnotationConnectors = (): boolean =>
  annotations.value.some((item) => item.kind === 'connector');

const clearAnnotationSelection = () => {
  selectedAnnotationId.value = null;
};

const selectAnnotation = (id: string | null) => {
  selectedAnnotationId.value = id;
};

const eraseAnnotation = (id: string) => {
  annotations.value = annotations.value.filter((item) => item.id !== id);
  if (selectedAnnotationId.value === id) clearAnnotationSelection();
};

const clearAnnotations = () => {
  annotations.value = [];
  clearAnnotationSelection();
};

const setAnnotationColor = (color: string) => {
  annotationColor.value = color;
  if (selectedAnnotationId.value) patchSelectedAnnotation({ color });
};

const setAnnotationStrokeWidth = (width: number) => {
  annotationStrokeWidth.value = width;
  if (selectedAnnotationId.value) patchSelectedAnnotation({ width });
};

const setAnnotationSpeedEnabled = (enabled: boolean) => {
  annotationSpeedEnabled.value = enabled;
};

// 连接线/文本字段不通用，按类型只合并各自的字段，避免把锚点写进文本框
const mergeAnnotationPatch = (item: AnnotationItem, patch: AnnotationPatch): AnnotationItem => {
  if (item.kind === 'stroke') {
    const next: AnnotationItem = { ...item };
    if (patch.color !== undefined) next.color = patch.color;
    if (patch.width !== undefined) next.width = patch.width;
    if (patch.opacity !== undefined) next.opacity = patch.opacity;
    return next;
  }
  if (item.kind === 'text') {
    const next: AnnotationText = { ...item };
    if (patch.color !== undefined) next.color = patch.color;
    if (patch.text !== undefined) next.text = patch.text;
    if (patch.fontSize !== undefined) next.fontSize = patch.fontSize;
    if (patch.width !== undefined) next.width = patch.width;
    if (patch.rotation !== undefined) next.rotation = patch.rotation;
    return next;
  }
  return { ...item, ...patch };
};

const patchSelectedAnnotation = (patch: AnnotationPatch) => {
  const id = selectedAnnotationId.value;
  if (!id) return;
  annotations.value = annotations.value.map((item) =>
    item.id === id ? mergeAnnotationPatch(item, patch) : item,
  );
};

const setAnnotationTool = (tool: AnnotationTool) => {
  annotationTool.value = tool;
  clearAnnotationSelection();
};

const setAnnotationMode = (enabled: boolean) => {
  isAnnotationMode.value = enabled;
  if (!enabled) {
    clearAnnotationSelection();
    return;
  }
  state.selectedIds = new Set();
  hoveredUuid.value = null;
};

// 删块后连接线端点已不存在，同步移除避免留下悬空箭头
const pruneAnnotationConnectors = (removedIds: Set<string>) => {
  const kept = annotations.value.filter(
    (item) =>
      item.kind !== 'connector' || (!removedIds.has(item.fromUuid) && !removedIds.has(item.toUuid)),
  );
  if (kept.length !== annotations.value.length) annotations.value = kept;
  if (!kept.some((item) => item.id === selectedAnnotationId.value)) clearAnnotationSelection();
};

const serializeAnnotations = (offsetX: number, offsetY: number) =>
  annotations.value.map((item) => {
    if (item.kind === 'stroke') {
      return {
        ...item,
        points: item.points.map((point) => ({
          x: Math.round(point.x + offsetX),
          y: Math.round(point.y + offsetY),
        })),
      };
    }
    if (item.kind === 'text') {
      return { ...item, x: Math.round(item.x + offsetX), y: Math.round(item.y + offsetY) };
    }
    return item;
  });

// #endregion 批注

const componentRefs = ref<Record<string, ComponentController | undefined>>({});
const canvasRef = ref<HTMLElement | null>(null);
const canvasContainerRef = ref<HTMLElement | null>(null);

// Vuetify 组件 ref 是实例而非 DOM，所以经 $el 取根元素
const setCanvasContainerRef = (el: unknown) => {
  canvasContainerRef.value =
    (el as { $el?: HTMLElement } | null)?.$el ?? (el as HTMLElement | null);
};
const canvasWidth = ref(0);
// 每帧读取容器矩形会触发 reflow，所以缓存并在挂载/resize 时刷新
const viewRect = ref<{
  left: number;
  top: number;
  right: number;
  bottom: number;
} | null>(null);
const refreshViewRect = () => {
  const cr = canvasContainerRef.value?.getBoundingClientRect();
  viewRect.value = cr ? { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom } : null;
};
// #endregion 画布状态与 z 层

// 平移无界，所以点阵背景固定在视口容器上
// #region 平移与原点重定位
const pan = reactive({ x: 0, y: 0 });
const isPanning = ref(false);

provide('isMdrCanvasPanning', isPanning);

// 坐标无限增长会溢出，所以过大时把块坐标整体并入 origin 重定位（屏幕位置不变）
const origin = reactive({ x: 0, y: 0 });

// 换算需统一的 zoom/origin/pan，所以构造一次性快照
const canvasTransform = (): CanvasTransform => ({
  zoom: zoom.value,
  origin: { x: origin.x, y: origin.y },
  pan: { x: pan.x, y: pan.y },
});

// 容器尺寸取已缓存的视口矩形，避免提示层读 DOM 触发强制布局
const edgeMarkerViewport = computed(() => {
  const rect = viewRect.value;
  return {
    width: rect ? rect.right - rect.left : 0,
    height: rect ? rect.bottom - rect.top : 0,
  };
});
// 每帧重算 O(N) 的 path 会挤占合成时间，所以平移中攒够位移才刷新，平移落定补齐
const EDGE_MARKER_REFRESH_PX = 16;
const edgeFrameTick = ref(0);
const edgeMarkerAnchor = { x: 0, y: 0 };

// 提示在渲染期按当前 pan/zoom 重算，与画布 transform 同帧落到 DOM，避免落后内容一帧造成拖动发滞
const edgeMarkerPath = computed(() => {
  void layoutVersion.value;
  void edgeFrameTick.value;
  return buildEdgeMarkerPath(
    state.items.map((item) => item.layout),
    createEdgeFrame(canvasTransform(), edgeMarkerViewport.value),
  );
});

const rebaseOrigin = (offset: { x: number; y: number }) => {
  const dx = Math.round(offset.x) || 0;
  const dy = Math.round(offset.y) || 0;
  if (!dx && !dy) return;
  state.items.forEach((item) => {
    item.layout.x -= dx;
    item.layout.y -= dy;
  });
  // 批注共用块坐标系，重定位时须同步平移，否则批注会与块错位
  annotations.value = annotations.value.map((item) => {
    if (item.kind === 'stroke') {
      return {
        ...item,
        points: item.points.map((point) => ({
          x: point.x - dx,
          y: point.y - dy,
        })),
      };
    }
    if (item.kind === 'text') return { ...item, x: item.x - dx, y: item.y - dy };
    return item;
  });
  origin.x += dx;
  origin.y += dy;
};

const ORIGIN_REBASE_THRESHOLD = 1_000_000;
const maybeRebaseOrigin = () => {
  if (state.items.length === 0) return;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  state.items.forEach((it) => {
    const l = it.layout;
    if (l.x < minX) minX = l.x;
    if (l.y < minY) minY = l.y;
    if (l.x > maxX) maxX = l.x;
    if (l.y > maxY) maxY = l.y;
  });
  const maxAbs = Math.max(Math.abs(minX), Math.abs(maxX), Math.abs(minY), Math.abs(maxY));
  if (maxAbs <= ORIGIN_REBASE_THRESHOLD) return;
  rebaseOrigin({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 });
};

const panSession = reactive({
  active: false,
  startClientX: 0,
  startClientY: 0,
  startPanX: 0,
  startPanY: 0,
});
// #endregion 平移与原点重定位

// zoom 供 canvas 变换与各交互换算共用（交互坐标按 /zoom 换算）
// #region 缩放与画布变换
const zoom = ref(1);
// zoom 下几何值需对齐视觉像素，所以避免边框/浮层落在半像素
const roundToPx = (v: number) => roundToVisual(zoom.value, v);
const visualY = (v: number) => contentToVisual(canvasTransform(), 0, v).y;

// .canvas 以左上角为缩放锚点会让中心内容跑偏，所以以容器中心反解补偿 pan
let zoomAnchorPrev = 1;
// 切文档时重置 zoom 不应再按旧 pan 反解补偿，临时跳过一帧
let suppressZoomAnchor = false;
watch(zoom, (z2) => {
  const z1 = zoomAnchorPrev;
  zoomAnchorPrev = z2;
  if (z1 === z2) return;
  if (suppressZoomAnchor) {
    suppressZoomAnchor = false;
    return;
  }
  const cont = canvasContainerRef.value;
  if (!cont) return;
  const w = cont.clientWidth;
  const h = cont.clientHeight;
  pan.x = Math.round(pan.x + (w / 2 - (pan.x + origin.x)) * (1 - z2 / z1));
  pan.y = Math.round(pan.y + (h / 2 - (pan.y + origin.y)) * (1 - z2 / z1));
});

// 平移中 popup/行高亮跟着画布漂移会抖动，所以用 body 类全局隐藏（与 block-handle-dragging 同一套机制）；
// 落定后补派一次变换事件，让监听方按最终位置立即重算，而不是等用户再动一下
watch(
  isPanning,
  (active) => {
    document.body.classList.toggle('canvas-panning', active);
    if (active) {
      cancelPreviewFrame();
      hideAddPreview();
      return;
    }
    window.dispatchEvent(
      new CustomEvent('Mindrizzle:canvas-transform', { detail: { zoom: zoom.value } }),
    );
    scheduleAddPreviewFrame();
  },
  { flush: 'sync' },
);

// block-handle 弹层为 fixed 视口定位、需随画布重算，所以 pan/zoom 变化时派发事件（post flush 等变换落到 DOM）
let canvasMetricsZoom: number | null = null;
watch(
  () => [pan.x, pan.y, zoom.value],
  () => {
    const isZoomChanged = canvasMetricsZoom !== zoom.value;
    // 纯平移不改换算系数，逐帧失效会让每个监听者都重跑 getComputedStyle + 两次 BCR 读取
    if (isZoomChanged) {
      canvasMetricsZoom = zoom.value;
      invalidateCanvasScaleCache();
    }
    // pan 纯平移不影响高度，所以仅 zoom 变化需重测
    window.dispatchEvent(
      new CustomEvent('Mindrizzle:canvas-transform', {
        detail: { zoom: zoom.value },
      }),
    );
    // zoom 变化会让子组件用冻结的 prop 重写 transform，所以拖拽中须在渲染落定后补写命令式位置
    if (customDrag.active) syncDragDom();
    const isEdgeStale =
      Math.abs(pan.x - edgeMarkerAnchor.x) >= EDGE_MARKER_REFRESH_PX ||
      Math.abs(pan.y - edgeMarkerAnchor.y) >= EDGE_MARKER_REFRESH_PX;
    // panRafId 已清空说明本轮平移结束，提示要补齐最后一小段位移
    if (isZoomChanged || isEdgeStale || panRafId === 0) {
      edgeMarkerAnchor.x = pan.x;
      edgeMarkerAnchor.y = pan.y;
      edgeFrameTick.value++;
    }
    if (!isPanning.value && panRafId === 0) scheduleVirtualReconcile();
    if (!isPanning.value && panRafId === 0 && !customDrag.active && !selectionState.active)
      scheduleAddPreviewFrame();
  },
  { flush: 'post' },
);

// 保留 translate 小数，避免 zoom 放大前取整造成画布相对指针偏移
const canvasStyle = computed<CSSProperties>(() => ({
  zoom: zoom.value,
  transform: `translate(${(pan.x + origin.x) / zoom.value}px, ${(pan.y + origin.y) / zoom.value}px)`,
  transformOrigin: '0 0',
}));
// 浮层用 fixed 脱离 .canvas-container 的 overflow:clip，否则近顶部的工具栏会被容器裁掉、看起来像被 v-toolbar 盖住；
// 补上容器相对视口的偏移（除以 zoom 抵消 zoom 缩放）后坐标系仍与 .canvas 对齐
const canvasFloatingLayerStyle = computed<CSSProperties>(() => {
  const left = viewRect.value?.left ?? 0;
  const top = viewRect.value?.top ?? 0;
  return {
    ...canvasStyle.value,
    translate: `${left / zoom.value}px ${top / zoom.value}px`,
    zIndex: Z_LAYER.textSelectionToolbar,
  };
});
// #endregion 缩放与画布变换

// 点阵需随 pan 平移且附着内容网格，所以周期取 tile*zoom，按 (pan+origin+extend) 对周期取余对齐原点
// #region 点阵背景与容器样式
const DOTS_TILE = 24;
const dotsStyle = computed<CSSProperties>(() => {
  const period = DOTS_TILE * zoom.value;
  const extend = period;
  const mod = (v: number) => ((v % period) + period) % period;
  return {
    top: `${-extend}px`,
    left: `${-extend}px`,
    right: `${-extend}px`,
    bottom: `${-extend}px`,
    backgroundSize: `${period}px ${period}px`,
    transform: `translate3d(${mod(pan.x + origin.x + extend)}px, ${mod(pan.y + origin.y + extend)}px, 0)`,
  };
});

const containerStyle = computed<CSSProperties>(() => ({
  // scoped CSS 的 min-height:0 在 v-sheet 上未生效，所以 inline 强制允许收缩（否则溢出处竖向滚动条）
  minHeight: '0',
  '--canvas-zoom': zoom.value,
}));
// #endregion 点阵背景与容器样式

// 块被拖到视口边缘时按距边缘距离驱动每帧自动平移（边缘宽度与速度取设置里的画布自动平移滑块）
// #region 自动平移
const autoPan = reactive({ active: false });
const lastMouse = { x: 0, y: 0 };

const updateMousePos = (e: MouseEvent | PointerEvent) => {
  // hover 转发与 hideAllBlockHandles 的伪 pointermove 分别带布局坐标与 -9999，混进 lastMouse 会让贴边判定反向且速度拉满
  if (!e.isTrusted) return;
  const target = e.target as HTMLElement;
  const isCanvasTarget = target.closest?.('.canvas-container') === canvasContainerRef.value;
  const hasActivePointerSession =
    selectionState.active || customDrag.active || !!resizeSession || panSession.active;
  if (!isCanvasTarget && !hasActivePointerSession) return;
  lastMouse.x = e.clientX;
  lastMouse.y = e.clientY;
  // 交互中指针不会落在块间连接点，所以清空曲别针避免干扰拖拽
  if (hasActivePointerSession) {
    if (nearClipKey.value) nearClipKey.value = null;
    return;
  }
  updateNearClip(e.clientX, e.clientY);
};

// 往调小方向滚会让块达钳制后偏离鼠标，所以按被拖边过滤；该轴已钳制则整轴禁滚
const restrictResizeAutoPan = (vx: number, vy: number): { vx: number; vy: number } => {
  const rs = resizeSession;
  if (!rs) return { vx, vy };
  const item = state.items.find((it) => it.uuid === rs.uuid);
  if (!item) return { vx, vy };
  const handle = rs.handle;
  const c = constraintsOf(item);
  const minW = (c.minWidth ?? 0) + 8,
    maxW = c.maxWidth ?? null;
  const minH = (c.minHeight ?? 0) + 8,
    maxH = c.maxHeight ?? null;
  // 组件已按 min/max 钳制 lastBase，所以带 0.5 容差防浮点抖动
  const wClamped = rs.lastBase.w <= minW + 0.5 || (maxW != null && rs.lastBase.w >= maxW - 0.5);
  const hClamped = rs.lastBase.h <= minH + 0.5 || (maxH != null && rs.lastBase.h >= maxH - 0.5);
  // 对角线手柄含两方向，所以水平按 r/l、垂直按 b/t 分别处理
  if (vx) {
    if (handle.includes('r') && (vx > 0 || wClamped)) vx = 0;
    else if (handle.includes('l') && (vx < 0 || wClamped)) vx = 0;
  }
  if (vy) {
    if (handle.includes('b') && (vy > 0 || hClamped)) vy = 0;
    else if (handle.includes('t') && (vy < 0 || hClamped)) vy = 0;
  }
  return { vx, vy };
};

// 提取鼠标距视口边缘的速度，供 tick 滚动与 resize 联结传播判定复用
const autoPanVelocity = (): { vx: number; vy: number } => {
  // 每帧调用会强制 reflow，所以用缓存的容器矩形
  const r = viewRect.value;
  if (!r) return { vx: 0, vy: 0 };
  const { edge, speed } = canvasAutoPan.value;
  let vx = 0;
  let vy = 0;
  if (lastMouse.x < r.left + edge) vx = Math.min(r.left + edge - lastMouse.x, speed);
  else if (lastMouse.x > r.right - edge) vx = -Math.min(lastMouse.x - (r.right - edge), speed);
  if (lastMouse.y < r.top + edge) vy = Math.min(r.top + edge - lastMouse.y, speed);
  else if (lastMouse.y > r.bottom - edge) vy = -Math.min(lastMouse.y - (r.bottom - edge), speed);
  return { vx, vy };
};

// resize 时按被拖方向限制滚动速度
const restrictedPanVelocity = () => {
  const { vx, vy } = autoPanVelocity();
  return restrictResizeAutoPan(vx, vy);
};

// zoom≠1 时 pan 与块补偿取整无法抵消会长期漂移，所以用浮点残差累加器跨整补偿
const panCompAcc = reactive({ x: 0, y: 0 });

const autoPanTick = (frame: number) => {
  if (!autoPan.active) return;
  const targetId = richTextDropTargetId.value;
  const target = targetId ? richTextTargetForFrame(targetId, frame) : null;
  const viewport = viewRect.value;
  const pointer =
    target && viewport
      ? screenToContent(canvasTransform(), viewport, lastMouse.x, lastMouse.y)
      : null;
  // 块完全可见时块内滚动与画布平移会互相拉扯，所以只在块未完全显示时平移画布（commit 767ea68 规则）
  const shouldPrioritizeRichText =
    !!target &&
    !!pointer &&
    isTargetVisibleForFrame(target.pmEl, frame) &&
    isPointerInsideRichText(target, pointer);
  const { vx: rx, vy: ry } = restrictedPanVelocity();
  if (!shouldPrioritizeRichText && (rx !== 0 || ry !== 0)) {
    // pan 是外部像素平移，按视口像素直接累加
    const sx = Math.round(rx);
    const sy = Math.round(ry);
    pan.x += sx;
    pan.y += sy;
    // 块屏幕位置 = 块坐标*z + pan，所以需补偿被拖块坐标
    panCompAcc.x += -sx / zoom.value;
    panCompAcc.y += -sy / zoom.value;
    const compX = Math.round(panCompAcc.x);
    const compY = Math.round(panCompAcc.y);
    panCompAcc.x -= compX;
    panCompAcc.y -= compY;
    // 框选等场景无被拖块，所以仅 customDrag.active 时补偿，避免残留块被误移动
    if (customDrag.active) {
      customDragItems.forEach((dragTarget) => {
        const layout = layoutOf(dragTarget);
        layout.x += compX;
        layout.y += compY;
      });
      richTextDropTargetId.value = findRichTextDropTarget();
      // 鼠标可能停住、applyCustomDrag 不跑，所以补偿后必须在此同步 DOM
      flushDragLayout();
    }
    // resize 时被拖块坐标受组件控制，所以按基准矩形 + 相对起始 pan 位移重算，使手柄跟随鼠标
    compensateResizeAutoPan();
    // 框选时无 mousemove 驱动，所以用最近鼠标位置每帧刷新选框
    if (selectionState.active) updateSelectionAt(lastMouse.x, lastMouse.y);
  }
  if (customDrag.active) updateRichTextDrop(frame);
  requestAnimationFrame(autoPanTick);
};

const startAutoPan = () => {
  if (autoPan.active) return;
  autoPan.active = true;
  requestAnimationFrame(autoPanTick);
};

const stopAutoPan = () => {
  autoPan.active = false;
  panCompAcc.x = 0;
  panCompAcc.y = 0;
};
// #endregion 自动平移

// #region 手动平移（右键拖拽）
const RIGHT_CLICK_DRAG_THRESHOLD = 5;

let rightClickTextSelectionGesture: {
  startX: number;
  startY: number;
  isDragging: boolean;
} | null = null;

const startPan = (e: MouseEvent) => {
  // 任意位置右键都要能平移，所以不依赖 Vue 的 .right 修饰符
  if (e.button !== 2) return;
  e.preventDefault();
  panSession.active = true;
  panSession.startClientX = e.clientX;
  panSession.startClientY = e.clientY;
  panSession.startPanX = pan.x;
  panSession.startPanY = pan.y;
  isPanning.value = true;
};

// mousedown 捕获阶段读 e.buttons 不可靠，所以单独跟踪左键按下
let leftButtonDown = false;
// 编辑器内起手、块外松手时 click 派发到两者公共祖先，不能当成点空白
let pressInTextEditor = false;
const trackLeftButtonDown = (e: MouseEvent) => {
  if (e.button !== 0) return;
  leftButtonDown = true;
  pressInTextEditor =
    (e.target as HTMLElement | null)?.closest?.('.editor-mount.ProseMirror') != null;
};
const trackLeftButtonUp = () => {
  leftButtonDown = false;
};

const hasRichTextSelection = (): boolean => {
  const selection = window.getSelection();
  const anchor = selection?.anchorNode;
  const focus = selection?.focusNode;
  const anchorElement = anchor instanceof Element ? anchor : anchor?.parentElement;
  const focusElement = focus instanceof Element ? focus : focus?.parentElement;
  return (
    !!selection &&
    !selection.isCollapsed &&
    !!anchorElement?.closest('.editor-mount.ProseMirror') &&
    !!focusElement?.closest('.editor-mount.ProseMirror')
  );
};

const dispatchRichTextContextFormat = (): boolean =>
  !window.dispatchEvent(
    new Event('Mindrizzle:rich-text-context-format', {
      cancelable: true,
    }),
  );

// 容器监听会随重挂载失效且编辑器会拦截右键，所以在 window 捕获阶段统一处理
const onGlobalMouseDownCapture = (e: MouseEvent) => {
  if (e.button !== 2) return;
  if (!(e.target as HTMLElement).closest?.('.canvas-container')) return;
  if (customDrag.active || resizeSession || selectionState.active || leftButtonDown) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  rightClickTextSelectionGesture = hasRichTextSelection()
    ? { startX: e.clientX, startY: e.clientY, isDragging: false }
    : null;
  startPan(e);
  e.stopPropagation();
};

// ProseMirror 会 stopPropagation 拦截右键，所以在捕获阶段拦截
const handleCanvasMouseDownCapture = (e: MouseEvent) => {
  if (e.button !== 2) return;
  // 左键会话进行中按右键会干扰操作，所以忽略右键
  if (customDrag.active || resizeSession || selectionState.active || leftButtonDown) return;
  startPan(e);
  e.stopPropagation();
};

// 逐事件处理会堆积无效更新（触发逐编辑器重算），所以用 rAF 合并到每帧一次
let panRafId = 0;
let panTargetX = 0;
let panTargetY = 0;
const updatePan = (e: MouseEvent) => {
  if (!panSession.active) return;
  if (rightClickTextSelectionGesture) {
    const deltaX = e.clientX - rightClickTextSelectionGesture.startX;
    const deltaY = e.clientY - rightClickTextSelectionGesture.startY;
    if (
      !rightClickTextSelectionGesture.isDragging &&
      Math.hypot(deltaX, deltaY) <= RIGHT_CLICK_DRAG_THRESHOLD
    ) {
      return;
    }
    rightClickTextSelectionGesture.isDragging = true;
  }
  // .canvas 的 translate 不受 scale 影响，所以 pan 按视口像素直接累加
  panTargetX = panSession.startPanX + (e.clientX - panSession.startClientX);
  panTargetY = panSession.startPanY + (e.clientY - panSession.startClientY);
  if (panRafId) return;
  panRafId = requestAnimationFrame(applyPan);
};
// 每帧只追赶目标位移的一部分：掉帧时画布不会一帧瞬移一大段，松手后也自然收尾
const PAN_FOLLOW_RATIO = 0.6;
// 亚像素残差直接吸齐，否则插值会一直停在整数目标差 1px 的地方
const PAN_SETTLE_DISTANCE = 1;

const applyPan = () => {
  panRafId = 0;
  const deltaX = panTargetX - pan.x;
  const deltaY = panTargetY - pan.y;
  // 亚像素平移会致界面模糊，所以落定值取整
  if (Math.abs(deltaX) <= PAN_SETTLE_DISTANCE && Math.abs(deltaY) <= PAN_SETTLE_DISTANCE) {
    pan.x = Math.round(panTargetX);
    pan.y = Math.round(panTargetY);
    scheduleVirtualReconcile();
    return;
  }
  pan.x = Math.round(pan.x + deltaX * PAN_FOLLOW_RATIO);
  pan.y = Math.round(pan.y + deltaY * PAN_FOLLOW_RATIO);
  panRafId = requestAnimationFrame(applyPan);
};

// 新会话从当前视觉位置起算，所以先把没走完的插值一次对齐
const settlePan = () => {
  if (!panRafId) return;
  cancelAnimationFrame(panRafId);
  panRafId = 0;
  pan.x = Math.round(panTargetX);
  pan.y = Math.round(panTargetY);
};

const stopPan = () => {
  if (!panSession.active) return;
  panSession.active = false;
  isPanning.value = false;
  maybeRebaseOrigin();
  scheduleVirtualReconcile();
};

const onRightClickTextSelectionMouseUp = (event: MouseEvent) => {
  const gesture = rightClickTextSelectionGesture;
  if (event.button !== 2 || !gesture) return;
  rightClickTextSelectionGesture = null;
  const deltaX = event.clientX - gesture.startX;
  const deltaY = event.clientY - gesture.startY;
  if (Math.hypot(deltaX, deltaY) > RIGHT_CLICK_DRAG_THRESHOLD) gesture.isDragging = true;
  if (gesture.isDragging) return;
  if (dispatchRichTextContextFormat()) stopPan();
};

// 右键拖拽会弹原生菜单，所以窗口级禁用
const preventContextMenu = (e: Event) => e.preventDefault();

// block-handle 拖段落时需画布自平移，所以监听 useBlockDrag 派发的事件
const onCanvasPanEvent = (e: Event) => {
  const detail = (e as CustomEvent<{ dx?: number; dy?: number }>).detail;
  if (!detail) return;
  const dx = Number(detail.dx) || 0;
  const dy = Number(detail.dy) || 0;
  if (dx === 0 && dy === 0) return;
  pan.x += Math.round(dx);
  pan.y += Math.round(dy);
};
// #endregion 手动平移（右键拖拽）

// #region 框选状态
const selectionBox = ref<{ x: number; y: number; w: number; h: number } | null>(null);
const selectionState = reactive({
  active: false,
  startX: 0,
  startY: 0,
  currentX: 0,
  currentY: 0,
  extend: false,
  justFinishedSelection: false,
});

const selectionBoxStyle = computed(() => {
  if (!selectionBox.value) return {};
  const { x, y, w, h } = selectionBox.value;
  return {
    left: `${roundToPx(x)}px`,
    top: `${roundToPx(y)}px`,
    width: `${roundToPx(w)}px`,
    height: `${roundToPx(h)}px`,
  };
});
// #endregion 框选状态

const componentRefHandlers = new WeakMap<CanvasItem, (el: unknown) => void>();

const componentRefOf = (item: CanvasItem) => {
  const cached = componentRefHandlers.get(item);
  if (cached) return cached;
  const handler = (el: unknown) => setComponentRef(item.uuid, el);
  componentRefHandlers.set(item, handler);
  return handler;
};

// 块组件只收通用壳层属性，块类型相关映射由组件内部自行处理
const blockBasePropsOf = (item: CanvasItem): MdrCanvasComponentShellProps => {
  const layout = layoutOf(item);
  const c = constraintsOf(item);
  return {
    uuid: item.uuid,
    x: layout.x,
    y: layout.y,
    width: layout.w,
    height: layout.h,
    minWidth: (c.minWidth ?? 0) + 8,
    minHeight: (c.minHeight ?? 0) + 8,
    maxWidth: c.maxWidth,
    maxHeight: c.maxHeight,
    active: isActive(item.uuid),
    dragging: customDrag.draggingUuids.has(item.uuid),
    showHandle: floatingHandleItem.value?.uuid === item.uuid,
    showSettings: sideSettingsItem.value?.uuid === item.uuid,
    handles: resizeHandlesOf(item),
    zIndex: blockZ(item.uuid),
    zoom: zoom.value,
    placement: placementOf(item),
    popupOpen: popupBlockUuid.value === item.uuid,
    cornerStyle: cornerStyleOf(item.uuid),
    masks: masksOf(item.uuid),
    readOnly: !isEditMode.value,
    draggable: isEditMode.value,
    handlers: interactionHandlersOf(item),
  };
};

const writeItemConfig = (item: CanvasItem, patch: Partial<WidgetConfig>) => {
  item.config = { ...item.config, ...patch } as WidgetConfig;
};

// config 已非响应式，而手柄集合、子组件 props 与联结判定都依赖它，所以结构性变更须显式刷新
const updateItemConfig = (item: CanvasItem, patch: Partial<WidgetConfig>) => {
  writeItemConfig(item, patch);
  markLayoutDirty();
};

const setComponentRef = (id: string, el: any) => {
  if (el) componentRefs.value[id] = el;
  else delete componentRefs.value[id];
};

// 壳层由宿主统一提供，插件块只声明内容与设置；历史块自带壳，按原样挂载
const EMPTY_COMPONENT_PROPS = {};
const definitionPropsCache = new WeakMap<CanvasItem, { definition: AnyBlockDefinition }>();

const blockHostOf = (item: CanvasItem): Component => {
  const definition = blockDefinitionOf(item.component);
  return definition?.kind === 'raw'
    ? (definition.rawComponent ?? PluginBlockHost)
    : PluginBlockHost;
};

// 每次渲染新建对象会让宿主 props 逐帧变化，所以按块缓存
const blockDefinitionPropsOf = (item: CanvasItem) => {
  const definition = blockDefinitionOf(item.component);
  if (!definition || definition.kind === 'raw') return EMPTY_COMPONENT_PROPS;
  const cached = definitionPropsCache.get(item);
  if (cached && cached.definition === definition) return cached;
  const props = { definition };
  definitionPropsCache.set(item, props);
  return props;
};

const blockEnvOf = (): BlockEnv => ({
  isReadOnly: !isEditMode.value,
});

const layoutOf = (item: CanvasItem): Rect => item.layout;
// #endregion 组件数据读写

const EDGE_TOL = 1;
type ItemIndexPair = [number, number];

const adjacentPairIndexesOf = (items: CanvasItem[]): Uint32Array => {
  if (items.length < 2) return new Uint32Array();
  const rectangles = new Float64Array(items.length * 4);
  items.forEach((item, index) => {
    const offset = index * 4;
    const rect = layoutOf(item);
    rectangles[offset] = rect.x;
    rectangles[offset + 1] = rect.y;
    rectangles[offset + 2] = rect.w;
    rectangles[offset + 3] = rect.h;
  });
  return adjacentPairsWasm(rectangles, EDGE_TOL);
};

// 接触段要融合、露出段保留边框，所以为每块生成接触段同色遮罩（块内相对坐标）
// #region 贴合遮罩与圆角
const addVerticalMasks = (
  map: Record<string, EdgeMask[]>,
  first: CanvasItem,
  second: CanvasItem,
) => {
  const firstRect = layoutOf(first);
  const secondRect = layoutOf(second);
  const start = Math.max(firstRect.y, secondRect.y);
  const end = Math.min(firstRect.y + firstRect.h, secondRect.y + secondRect.h);
  if (end <= start) return;
  if (Math.abs(secondRect.x + secondRect.w - firstRect.x) <= EDGE_TOL) {
    map[first.uuid].push({ side: 'l', start: start - firstRect.y, len: end - start });
    map[second.uuid].push({ side: 'r', start: start - secondRect.y, len: end - start });
  }
  if (Math.abs(firstRect.x + firstRect.w - secondRect.x) <= EDGE_TOL) {
    map[first.uuid].push({ side: 'r', start: start - firstRect.y, len: end - start });
    map[second.uuid].push({ side: 'l', start: start - secondRect.y, len: end - start });
  }
};

const addHorizontalMasks = (
  map: Record<string, EdgeMask[]>,
  first: CanvasItem,
  second: CanvasItem,
) => {
  const firstRect = layoutOf(first);
  const secondRect = layoutOf(second);
  const start = Math.max(firstRect.x, secondRect.x);
  const end = Math.min(firstRect.x + firstRect.w, secondRect.x + secondRect.w);
  if (end <= start) return;
  if (Math.abs(secondRect.y + secondRect.h - firstRect.y) <= EDGE_TOL) {
    map[first.uuid].push({ side: 't', start: start - firstRect.x, len: end - start });
    map[second.uuid].push({ side: 'b', start: start - secondRect.x, len: end - start });
  }
  if (Math.abs(firstRect.y + firstRect.h - secondRect.y) <= EDGE_TOL) {
    map[first.uuid].push({ side: 'b', start: start - firstRect.x, len: end - start });
    map[second.uuid].push({ side: 't', start: start - secondRect.x, len: end - start });
  }
};

const computeEdgeMasks = (pairs: Uint32Array): Record<string, EdgeMask[]> => {
  const map: Record<string, EdgeMask[]> = {};
  const items = state.items;
  items.forEach((item) => (map[item.uuid] = []));
  for (let index = 0; index < pairs.length; index += 2) {
    const first = items[pairs[index]];
    const second = items[pairs[index + 1]];
    addVerticalMasks(map, first, second);
    addHorizontalMasks(map, first, second);
  }
  return map;
};
const edgeMasksMap = shallowRef<Record<string, EdgeMask[]>>({});
const masksOf = (id: string): EdgeMask[] => edgeMasksMap.value[id] ?? [];

// 保留圆角会在接触边两端露弧形缺口，所以接触角归零圆角
const ROUNDED = 4;
const computeCornerHits = (): Record<
  string,
  { tl: boolean; tr: boolean; bl: boolean; br: boolean }
> => {
  const map: Record<string, { tl: boolean; tr: boolean; bl: boolean; br: boolean }> = {};
  const items = state.items;
  items.forEach((it) => {
    map[it.uuid] = { tl: false, tr: false, bl: false, br: false };
  });
  items.forEach((it) => {
    const { w, h } = layoutOf(it);
    (edgeMasksMap.value[it.uuid] ?? []).forEach((m) => {
      const endHit = m.start + m.len;
      if (m.side === 'l') {
        if (m.start <= EDGE_TOL) map[it.uuid].tl = true;
        if (endHit >= h - EDGE_TOL) map[it.uuid].bl = true;
      } else if (m.side === 'r') {
        if (m.start <= EDGE_TOL) map[it.uuid].tr = true;
        if (endHit >= h - EDGE_TOL) map[it.uuid].br = true;
      } else if (m.side === 't') {
        if (m.start <= EDGE_TOL) map[it.uuid].tl = true;
        if (endHit >= w - EDGE_TOL) map[it.uuid].tr = true;
      } else {
        if (m.start <= EDGE_TOL) map[it.uuid].bl = true;
        if (endHit >= w - EDGE_TOL) map[it.uuid].br = true;
      }
    });
  });
  return map;
};
const cornerHitsMap = shallowRef<
  Record<string, { tl: boolean; tr: boolean; bl: boolean; br: boolean }>
>({});
const cornerStyleOf = (id: string): CSSProperties => {
  const c = cornerHitsMap.value[id];
  if (!c) return {};
  const r = (hit: boolean) => (hit ? 0 : ROUNDED);
  const radius = `${r(c.tl)}px ${r(c.tr)}px ${r(c.br)}px ${r(c.bl)}px`;
  if (radius === `${ROUNDED}px ${ROUNDED}px ${ROUNDED}px ${ROUNDED}px`) return {};
  return { borderRadius: radius };
};

// 邻接关系只在增删块、布局落定或交互收尾时刷新，避免拖动期间重复计算
const recomputeMasks = () => {
  const pairs = adjacentPairIndexesOf(state.items);
  edgeMasksMap.value = computeEdgeMasks(pairs);
  cornerHitsMap.value = computeCornerHits();
  setPaperclipCandidates(computePaperclipCandidates(pairs));
};

// autoHeight 逐字符改高、O(N²) 刷新会卡输入，所以高频路径合并到每帧一次
let geometryRafId = 0;
const scheduleGeometryRefresh = () => {
  if (geometryRafId) return;
  geometryRafId = requestAnimationFrame(() => {
    geometryRafId = 0;
    recomputeMasks();
  });
};
// #endregion 贴合遮罩与圆角

// 块贴近视口顶部时上方放不下手柄，所以按块视觉位置决定放上/下方
// #region 手柄与描边样式
const handlePlacementOf = (item: CanvasItem): HandlePlacement =>
  visualY(layoutOf(item).y) < Math.round(HANDLE_HEIGHT * zoom.value) ? 'bottom' : 'top';

// 拖拽中块位置持续变化会让上方空间翻转、手柄与块分离，所以拖拽期锁定放置
const placementOf = (item: CanvasItem): HandlePlacement => {
  if (customDrag.active && customDrag.sourceUuid === item.uuid) {
    return customDrag.placementLocked ? 'bottom' : 'top';
  }
  return handlePlacementOf(item);
};

// 描边环相对块边缘外扩 2px
const selectedOutlineStyle = (item: CanvasItem): CSSProperties => {
  const l = layoutOf(item);
  // 归属块描边要高于拖拽栏，其他块描边则低于拖拽栏
  const zIndex = outlineOwnerId.value === item.uuid ? Z_LAYER.outline : Z_LAYER.outlineUnderDrag;
  return {
    left: `${roundToPx(l.x) - roundToPx(OUTLINE_PX)}px`,
    top: `${roundToPx(l.y) - roundToPx(OUTLINE_PX)}px`,
    width: `${roundToPx(l.w) + roundToPx(OUTLINE_PX * 2)}px`,
    height: `${roundToPx(l.h) + roundToPx(OUTLINE_PX * 2)}px`,
    zIndex,
  };
};
// #endregion 手柄与描边样式

// #region 自定义拖拽与联结
const getSelectedUuids = (item: CanvasItem) =>
  state.selectedIds.has(item.uuid) && state.selectedIds.size > 1
    ? Array.from(state.selectedIds)
    : [item.uuid];

// 块世界坐标 = 初始 + 鼠标位移 - (pan - panStart)，无需改 VDR 内部
const customDrag = reactive({
  active: false,
  startClientX: 0,
  startClientY: 0,
  panStartX: 0,
  panStartY: 0,
  placementLocked: false,
  sourceUuid: null as string | null,
  // 被拖块会盖住落点处的编辑器，所以拖拽中让其命中穿透
  draggingUuids: new Set<string>(),
});
const richTextDropTargetId = ref<string | null>(null);
// 拖入富文本块的落点线与插入位置，随块内滚动每帧重算
interface RichTextDrop {
  id: string;
  pos: number;
  left: number;
  right: number;
  y: number;
}
const richTextDrop = ref<RichTextDrop | null>(null);
// 逐帧赋新对象会让整棵画布重渲染，所以 content 坐标全等时不写（画布 pan 不影响该坐标系下的落点）
const setRichTextDrop = (next: RichTextDrop | null) => {
  const current = richTextDrop.value;
  if (current === next) return;
  if (
    current &&
    next &&
    current.id === next.id &&
    current.pos === next.pos &&
    current.left === next.left &&
    current.right === next.right &&
    current.y === next.y
  )
    return;
  richTextDrop.value = next;
};
const richTextDropLineStyle = computed<CSSProperties>(() => {
  const drop = richTextDrop.value;
  if (!drop) return { display: 'none' };
  return {
    left: `${roundToPx(drop.left)}px`,
    width: `${Math.max(2 / zoom.value, roundToPx(drop.right - drop.left))}px`,
    transform: `translateY(${roundToPx(drop.y)}px)`,
  };
});
const richTextDropTargetStyle = computed<CSSProperties>(() => {
  const id = richTextDropTargetId.value;
  const item = id ? state.items.find((target) => target.uuid === id) : null;
  if (!item) return { display: 'none' };
  const layout = layoutOf(item);
  return {
    left: `${roundToPx(layout.x) - 4}px`,
    top: `${roundToPx(layout.y) - 4}px`,
    width: `${roundToPx(layout.w) + 8}px`,
    height: `${roundToPx(layout.h) + 8}px`,
  };
});
// #region 交互会话派生状态
// 状态条只读消费：优先级与用户感知一致，批注模式压过一切，拖块次之
const interactionState = computed<CanvasInteractionState>(() => {
  if (isAnnotationMode.value) return 'annotation';
  if (customDrag.active) return 'dragging';
  if (isResizing.value) return 'resizing';
  if (selectionState.active) return 'selecting';
  if (isPanning.value) return 'panning';
  return 'idle';
});
const isDroppingIntoRichText = computed(() => richTextDrop.value !== null);

// 单选时让块自定义状态条提示，块可获得 config，多选/只读不掺入
const selectedBlockHint = computed<{ text: string; icon: string } | null>(() => {
  if (!isEditMode.value || state.selectedIds.size !== 1) return null;
  const id = state.selectedIds.values().next().value;
  const item = id ? state.items.find((entry) => entry.uuid === id) : undefined;
  const definition = item ? blockDefinitionOf(item.component) : undefined;
  if (!item || !definition?.statusHintOf) return null;
  const text = definition.statusHintOf(item.config, blockEnvOf());
  return text ? { text, icon: definition.iconOf?.(item.config) ?? definition.icon } : null;
});
// #endregion 交互会话派生状态

let customDragGroup: Record<string, { x: number; y: number }> = {};
// 逐帧遍历 state.items 会随块数卡顿，所以会话开始时缓存被拖块引用
let customDragItems = new Map<string, CanvasItem>();

interface SnapTarget {
  left: number;
  top: number;
  right: number;
  bottom: number;
  centerX: number;
  centerY: number;
}

// 吸附候选与落点目标同样每帧要扫，缓存成纯数值/引用避免重复查表
let snapTargets: SnapTarget[] = [];
let richTextDropTargets: CanvasItem[] = [];
// 曲别针粘贴的块对（key 为两 id 排序后 join），拖动一个时另一块跟着动
const linkedPairs = ref<Set<string>>(new Set());
const pairKey = (a: string, b: string) => [a, b].sort().join('|');
const linkedNeighborMap = computed(() => {
  const neighbors = new Map<string, string[]>();
  linkedPairs.value.forEach((key) => {
    const [firstId, secondId] = key.split('|');
    const firstNeighbors = neighbors.get(firstId) ?? [];
    const secondNeighbors = neighbors.get(secondId) ?? [];
    firstNeighbors.push(secondId);
    secondNeighbors.push(firstId);
    neighbors.set(firstId, firstNeighbors);
    neighbors.set(secondId, secondNeighbors);
  });
  return neighbors;
});
interface ConnectionPoint {
  x: number;
  y: number;
}

interface LinkedConnection {
  key: string;
  start: ConnectionPoint;
  end: ConnectionPoint;
}

const roundConnectionPoint = (point: ConnectionPoint): ConnectionPoint => ({
  x: roundToVisual(zoom.value, point.x),
  y: roundToVisual(zoom.value, point.y),
});

const connectionPoints = (a: Rect, b: Rect): { start: ConnectionPoint; end: ConnectionPoint } => {
  const verticalGap = b.x - (a.x + a.w);
  const reverseVerticalGap = a.x - (b.x + b.w);
  const verticalOverlap = (Math.max(a.y, b.y) + Math.min(a.y + a.h, b.y + b.h)) / 2;
  if (Math.abs(verticalGap) <= SNAP_TOLERANCE || Math.abs(reverseVerticalGap) <= SNAP_TOLERANCE) {
    const aOnLeft = Math.abs(verticalGap) <= SNAP_TOLERANCE;
    const aX = aOnLeft ? a.x + a.w : a.x;
    const bX = aOnLeft ? b.x : b.x + b.w;
    return {
      start: { x: aX, y: verticalOverlap },
      end: { x: bX, y: verticalOverlap },
    };
  }
  const horizontalGap = b.y - (a.y + a.h);
  const reverseHorizontalGap = a.y - (b.y + b.h);
  const horizontalOverlap = (Math.max(a.x, b.x) + Math.min(a.x + a.w, b.x + b.w)) / 2;
  if (
    Math.abs(horizontalGap) <= SNAP_TOLERANCE ||
    Math.abs(reverseHorizontalGap) <= SNAP_TOLERANCE
  ) {
    const aOnTop = Math.abs(horizontalGap) <= SNAP_TOLERANCE;
    const aY = aOnTop ? a.y + a.h : a.y;
    const bY = aOnTop ? b.y : b.y + b.h;
    return {
      start: { x: horizontalOverlap, y: aY },
      end: { x: horizontalOverlap, y: bY },
    };
  }
  return {
    start: { x: a.x + a.w / 2, y: a.y + a.h / 2 },
    end: { x: b.x + b.w / 2, y: b.y + b.h / 2 },
  };
};

// 同轴相邻的线分别渲染会在接口处断点，所以合并为一条连续线
interface ConnSegment {
  horizontal: boolean;
  axis: number;
  from: number;
  to: number;
}

const mergeConnSegments = (segments: ConnSegment[]): LinkedConnection[] => {
  const groups = new Map<string, ConnSegment[]>();
  segments.forEach((seg) => {
    const groupKey = `${seg.horizontal ? 'h' : 'v'}:${seg.axis}`;
    const group = groups.get(groupKey);
    if (group) group.push(seg);
    else groups.set(groupKey, [seg]);
  });
  const merged: LinkedConnection[] = [];
  groups.forEach((group) => {
    group.sort((a, b) => a.from - b.from);
    let current = { ...group[0] };
    for (let i = 1; i < group.length; i++) {
      const next = group[i];
      // 贴合/微缝都算连续，所以间隔小于容差视为同一共享边缘
      if (next.from - current.to <= SNAP_TOLERANCE) current.to = Math.max(current.to, next.to);
      else {
        merged.push(toConnection(current));
        current = { ...next };
      }
    }
    merged.push(toConnection(current));
  });
  return merged;
};

const toConnection = (seg: ConnSegment): LinkedConnection => {
  const key = `${seg.horizontal ? 'h' : 'v'}:${seg.axis}:${seg.from}-${seg.to}`;
  if (seg.horizontal) {
    return {
      key,
      start: { x: seg.from, y: seg.axis },
      end: { x: seg.to, y: seg.axis },
    };
  }
  return {
    key,
    start: { x: seg.axis, y: seg.from },
    end: { x: seg.axis, y: seg.to },
  };
};

// layout 已非响应式，所以显式订阅版本号，使块移动后联结线重算
const linkedConnections = computed<LinkedConnection[]>(() => {
  void layoutVersion.value;
  const itemMap = new Map(state.items.map((item) => [item.uuid, item]));
  const segments: ConnSegment[] = [];
  linkedPairs.value.forEach((key) => {
    const [startId, endId] = key.split('|');
    const startItem = itemMap.get(startId);
    const endItem = itemMap.get(endId);
    if (!startItem || !endItem) return;
    const startRect = layoutOf(startItem);
    const endRect = layoutOf(endItem);
    if (!isAdjacent(startRect, endRect)) return;
    const points = connectionPoints(startRect, endRect);
    const start = roundConnectionPoint(points.start);
    const end = roundConnectionPoint(points.end);
    if (start.y === end.y) {
      segments.push({
        horizontal: true,
        axis: start.y,
        from: Math.min(start.x, end.x),
        to: Math.max(start.x, end.x),
      });
    } else {
      segments.push({
        horizontal: false,
        axis: start.x,
        from: Math.min(start.y, end.y),
        to: Math.max(start.y, end.y),
      });
    }
  });
  return mergeConnSegments(segments);
});

// 半像素栅格化会发虚，所以色条起点与长度取整
const connectionSegmentStyle = (line: LinkedConnection): CSSProperties => {
  const horizontal = line.start.y === line.end.y;
  if (horizontal) {
    return {
      left: `${roundToPx(Math.min(line.start.x, line.end.x))}px`,
      top: `${roundToPx(line.start.y - 1)}px`,
      width: `${roundToPx(Math.abs(line.end.x - line.start.x))}px`,
      height: `${roundToPx(2)}px`,
    };
  }
  return {
    left: `${roundToPx(line.start.x - 1)}px`,
    top: `${roundToPx(Math.min(line.start.y, line.end.y))}px`,
    width: `${roundToPx(2)}px`,
    height: `${roundToPx(Math.abs(line.end.y - line.start.y))}px`,
  };
};

const collectLinkedUuids = (rootId: string): Set<string> => {
  const out = new Set<string>();
  const queue = [rootId];
  while (queue.length) {
    const id = queue.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    linkedNeighborMap.value.get(id)?.forEach((neighborId) => {
      if (!out.has(neighborId)) queue.push(neighborId);
    });
  }
  return out;
};
const toggleLink = (a: string, b: string) => {
  const key = pairKey(a, b);
  const next = new Set(linkedPairs.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  linkedPairs.value = next;
};

// 只加 body 类要等下次 state-change 才收起，所以向所有编辑器派发块外指针事件立即清 hover
const hideAllBlockHandles = () => {
  const emptyPoint = {
    bubbles: true,
    clientX: -9999,
    clientY: -9999,
    pointerId: 1,
  };
  document.querySelectorAll<HTMLElement>('.ProseMirror').forEach((dom) => {
    dom.dispatchEvent(new PointerEvent('pointermove', emptyPoint));
    dom.dispatchEvent(new PointerEvent('pointerout', emptyPoint));
  });
};

// 拖拽期 layout 不触发渲染，所以块本体与跟随浮层（描边环/拖拽栏/设置栏）必须命令式搬位置
interface DragDomEntry {
  wrapper: HTMLElement | null;
  outline: HTMLElement | null;
}
let dragDom = new Map<string, DragDomEntry>();
let dragHandleEl: HTMLElement | null = null;
let dragSettingsEl: HTMLElement | null = null;
interface UnionOutlineDom {
  mask: SVGMaskElement | null;
  fill: SVGRectElement | null;
  outers: Map<string, SVGRectElement>;
  inners: Map<string, SVGRectElement>;
}
let unionOutlineDom: UnionOutlineDom | null = null;
// 联结线等由 layout 推导的浮层只走响应式路径，所以存在链接时退回逐帧重渲染
let dragNeedsRender = false;

const applyElStyle = (el: HTMLElement, style: CSSProperties) => {
  Object.assign(el.style, style);
};

// 圆整规则要与 ResizeBox.boxStyle 一致，否则松手瞬间会跳位
const translateOf = (layout: Rect) =>
  `translate(${roundToPx(layout.x)}px, ${roundToPx(layout.y)}px)`;

const indexByUuid = (root: HTMLElement, selector: string) => {
  const map = new Map<string, HTMLElement>();
  root.querySelectorAll<HTMLElement>(selector).forEach((el) => {
    const uuid = el.dataset.uuid;
    if (uuid) map.set(uuid, el);
  });
  return map;
};

const indexBands = (root: Element, selector: string) => {
  const map = new Map<string, SVGRectElement>();
  root.querySelectorAll<SVGRectElement>(selector).forEach((el) => {
    const uuid = el.dataset.uuid;
    if (uuid) map.set(uuid, el);
  });
  return map;
};

const cacheUnionOutlineDom = (canvas: HTMLElement) => {
  const svg = canvas.querySelector<SVGSVGElement>('.selected-outline-union');
  if (!svg) return null;
  return {
    mask: svg.querySelector('mask'),
    fill: svg.querySelector<SVGRectElement>('.selected-outline-union-fill'),
    outers: indexBands(svg, '.outline-band-outer'),
    inners: indexBands(svg, '.outline-band-inner'),
  };
};

const cacheDragDom = () => {
  const canvas = canvasRef.value;
  dragDom = new Map();
  dragHandleEl = null;
  dragSettingsEl = null;
  unionOutlineDom = null;
  if (!canvas) return;
  const wrappers = indexByUuid(canvas, '.drag-wrapper');
  const outlines = indexByUuid(canvas, '.selected-outline');
  const sourceId = customDrag.sourceUuid;
  customDragItems.forEach((_, id) => {
    dragDom.set(id, {
      wrapper: wrappers.get(id) ?? null,
      outline: outlines.get(id) ?? null,
    });
  });
  dragHandleEl = sourceId ? (indexByUuid(canvas, '.floating-handle').get(sourceId) ?? null) : null;
  dragSettingsEl = sourceId ? (indexByUuid(canvas, '.side-settings').get(sourceId) ?? null) : null;
  unionOutlineDom = cacheUnionOutlineDom(canvas);
};

const setRectAttrs = (el: Element | null, rect: Rect) => {
  if (!el) return;
  el.setAttribute('x', String(rect.x));
  el.setAttribute('y', String(rect.y));
  el.setAttribute('width', String(rect.w));
  el.setAttribute('height', String(rect.h));
};

// 多选轮廓的遮罩同属 layout 派生，拖拽期需与块同步平移，否则轮廓会被旧的遮罩边界裁掉
const syncUnionOutlineDom = () => {
  if (!unionOutlineDom) return;
  const bands: OutlineBand[] = [];
  unionOutlineDom.outers.forEach((el, uuid) => {
    const item = customDragItems.get(uuid);
    if (!item) return;
    const band = outlineBandOf(item);
    setRectAttrs(el, band.outer);
    setRectAttrs(unionOutlineDom?.inners.get(uuid) ?? null, band.inner);
    bands.push(band);
  });
  if (!bands.length) return;
  setRectAttrs(unionOutlineDom.mask, outlineBoundsOf(bands));
  setRectAttrs(unionOutlineDom.fill, outlineBoundsOf(bands));
};

const syncDragDom = () => {
  customDragItems.forEach((item, id) => {
    const dom = dragDom.get(id);
    if (!dom) return;
    if (dom.wrapper) dom.wrapper.style.transform = translateOf(layoutOf(item));
    if (dom.outline) applyElStyle(dom.outline, selectedOutlineStyle(item));
  });
  const source = customDrag.sourceUuid ? customDragItems.get(customDrag.sourceUuid) : null;
  if (!source) return;
  // zoom 变化会让子组件用冻结的 prop 重写 transform，所以拖拽中按最新 layout 补写浮层位置
  const geometry = {
    layout: layoutOf(source),
    placement: placementOf(source),
    round: roundToPx,
  };
  if (dragHandleEl) applyElStyle(dragHandleEl, handleBarStyleOf(geometry));
  if (dragSettingsEl) applyElStyle(dragSettingsEl, sideSettingsStyleOf(geometry));
  syncUnionOutlineDom();
};

const clearDragDom = () => {
  dragDom = new Map();
  dragHandleEl = null;
  dragSettingsEl = null;
  unionOutlineDom = null;
};

// 拖拽中不递增版本号（靠命令式写 DOM），所以 layout 变更后必须显式同步一次
const flushDragLayout = () => {
  if (dragNeedsRender) markLayoutDirty();
  syncDragDom();
};

const startCustomDrag = (item: CanvasItem, e: PointerEvent) => {
  if (e.button !== 0 || !e.isPrimary) return;
  if (!isEditMode.value) return;
  selectForDrag(item.uuid, e);
  customDrag.active = true;
  customDrag.sourceUuid = item.uuid;
  customDrag.startClientX = e.clientX;
  customDrag.startClientY = e.clientY;
  // 落点解析由 rAF 驱动、按下未移动也会读坐标，所以以按下点初始化
  customDragLastX = e.clientX;
  customDragLastY = e.clientY;
  // 起手未移动时 lastMouse 还是上一会话的旧值，贴边判定会按旧位置立刻滚动，所以一并对齐按下点
  lastMouse.x = e.clientX;
  lastMouse.y = e.clientY;
  customDrag.panStartX = pan.x;
  customDrag.panStartY = pan.y;
  customDrag.placementLocked = handlePlacementOf(item) === 'bottom';
  customDragGroup = {};
  customDragItems = new Map();
  getSelectedUuids(item).forEach((id) => {
    const target = state.items.find((it) => it.uuid === id);
    if (target) {
      customDragGroup[id] = { x: layoutOf(target).x, y: layoutOf(target).y };
      customDragItems.set(id, target);
    }
  });
  // 粘贴的块需随被拖块一起移动，所以把链接可达的块加入拖拽组
  collectLinkedUuids(item.uuid).forEach((id) => {
    if (customDragGroup[id]) return;
    const target = state.items.find((it) => it.uuid === id);
    if (target) {
      customDragGroup[id] = { x: layoutOf(target).x, y: layoutOf(target).y };
      customDragItems.set(id, target);
    }
  });
  // 拖拽期间块位置只在 content 坐标里变，所以静止块与可落点目标一次快照即可
  snapTargets = [];
  richTextDropTargets = [];
  state.items.forEach((other) => {
    const otherLayout = layoutOf(other);
    if (!customDragGroup[other.uuid]) {
      snapTargets.push({
        left: otherLayout.x,
        top: otherLayout.y,
        right: otherLayout.x + otherLayout.w,
        bottom: otherLayout.y + otherLayout.h,
        centerX: otherLayout.x + otherLayout.w / 2,
        centerY: otherLayout.y + otherLayout.h / 2,
      });
    }
    if (other.uuid !== item.uuid && componentMetaOf(other.component)?.acceptsDrop) {
      richTextDropTargets.push(other);
    }
  });
  // 编辑器 hover 自解析在 zoom≠1 时会 stopPropagation，所以用捕获阶段监听
  window.addEventListener('pointermove', onCustomDragMove, true);
  window.addEventListener('pointerup', onCustomDragUp);
  // 拖拽期间 layout 不触发重渲染，所以块本体与跟随浮层靠命令式写 DOM，链接线/批注连接线等派生浮层退回逐帧重渲染
  dragNeedsRender = linkedPairs.value.size > 0 || hasAnnotationConnectors();
  cacheDragDom();
  window.addEventListener('mousemove', onCustomDragMove, true);
  window.addEventListener('mouseup', onCustomDragUp);
  customDrag.draggingUuids = new Set(Object.keys(customDragGroup));
  e.preventDefault();
  document.body.classList.add('block-handle-dragging');
  // 只加 body 类要等下次 state-change 才收起，所以立即向所有编辑器派发块外指针事件
  hideAllBlockHandles();
  // 拖拽中块可能超出视口出现滚动条，所以临时锁 html/body 滚动
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
  startAutoPan();
};

let customDragRafId = 0;
let customDragLastX = 0;
let customDragLastY = 0;

const onCustomDragMove = (e: MouseEvent) => {
  if (!customDrag.active) return;
  // hideAllBlockHandles 会派发 -9999 伪事件，所以不能当作指针位置
  if (!e.isTrusted) return;
  customDragLastX = e.clientX;
  customDragLastY = e.clientY;
  if (customDragRafId) return;
  customDragRafId = requestAnimationFrame(applyCustomDrag);
};

const findRichTextDropTarget = (): string | null => {
  const sourceId = customDrag.sourceUuid;
  const source = sourceId ? customDragItems.get(sourceId) : null;
  const viewport = viewRect.value;
  if (!source || !componentNodeOf(source) || !viewport) return null;
  const sourceLayout = layoutOf(source);
  const sourceTopLeft = contentToScreen(
    canvasTransform(),
    viewport,
    sourceLayout.x,
    sourceLayout.y,
  );
  const sourceBottomRight = contentToScreen(
    canvasTransform(),
    viewport,
    sourceLayout.x + sourceLayout.w,
    sourceLayout.y + sourceLayout.h,
  );
  for (const target of richTextDropTargets) {
    const targetLayout = layoutOf(target);
    const targetTopLeft = contentToScreen(
      canvasTransform(),
      viewport,
      targetLayout.x,
      targetLayout.y,
    );
    const targetBottomRight = contentToScreen(
      canvasTransform(),
      viewport,
      targetLayout.x + targetLayout.w,
      targetLayout.y + targetLayout.h,
    );
    const overlapWidth =
      Math.min(sourceBottomRight.x, targetBottomRight.x) -
      Math.max(sourceTopLeft.x, targetTopLeft.x);
    const overlapHeight =
      Math.min(sourceBottomRight.y, targetBottomRight.y) -
      Math.max(sourceTopLeft.y, targetTopLeft.y);
    if (overlapWidth > 0 && overlapHeight > 0) return target.uuid;
  }
  return null;
};

// 块内滚动后落点会变，所以由 rAF 每帧重算；各浏览器 BCR 是否含 zoom 不一致，所以以目标块 DOM 矩形为参照反推 content 坐标
interface RichTextTarget {
  id: string;
  resolveDropAtElement: (el: HTMLElement | null, preferBefore: boolean) => number | null;
  scrollContent?: (deltaY: number) => void;
  pmEl: HTMLElement;
  blockRect: DOMRect;
  blockLayout: Rect;
  domScale: number;
  pmRect: DOMRect;
  scrollRect: DOMRect;
}

const richTextTargetOf = (id: string): RichTextTarget | null => {
  const item = state.items.find((it) => it.uuid === id);
  const wrapper = document.querySelector<HTMLElement>(`.drag-wrapper[data-uuid="${id}"]`);
  const scroll = wrapper?.querySelector<HTMLElement>('.editor-scroll') ?? null;
  const pm = wrapper?.querySelector<HTMLElement>('.ProseMirror') ?? null;
  const { resolveDropAtElement, scrollContent } = componentRefs.value[id] ?? {};
  if (!item || !wrapper || !scroll || !pm || !resolveDropAtElement) return null;
  const blockLayout = layoutOf(item);
  const blockRect = wrapper.getBoundingClientRect();
  return {
    id,
    resolveDropAtElement,
    scrollContent,
    pmEl: pm,
    blockRect,
    blockLayout,
    // 浏览器 BCR 是否含 zoom 不一致，所以用实测比例反推
    domScale: blockLayout.w > 0 && blockRect.width > 0 ? blockRect.width / blockLayout.w : 1,
    pmRect: pm.getBoundingClientRect(),
    scrollRect: scroll.getBoundingClientRect(),
  };
};

// autoPanTick 与 updateRichTextDrop 在同一 rAF 帧内会各自重测目标块（querySelector + 多次 BCR），所以按帧号缓存；帧号 0 表示帧外调用、须直测实时值
let rtTargetFrame = 0;
let rtTargetId: string | null = null;
let rtTargetValue: RichTextTarget | null = null;
const richTextTargetForFrame = (id: string, frame: number): RichTextTarget | null => {
  if (frame > 0 && frame === rtTargetFrame && id === rtTargetId) return rtTargetValue;
  rtTargetFrame = frame;
  rtTargetId = id;
  rtTargetValue = richTextTargetOf(id);
  return rtTargetValue;
};

let rtVisibleFrame = 0;
let rtVisibleEl: HTMLElement | null = null;
let rtVisibleValue = false;
const isTargetVisibleForFrame = (el: HTMLElement | null, frame: number): boolean => {
  if (frame > 0 && frame === rtVisibleFrame && el === rtVisibleEl) return rtVisibleValue;
  rtVisibleFrame = frame;
  rtVisibleEl = el;
  rtVisibleValue = isFullyVisibleInCanvas(el);
  return rtVisibleValue;
};

const domRectToContent = (target: RichTextTarget, rect: DOMRect) => ({
  left: target.blockLayout.x + (rect.left - target.blockRect.left) / target.domScale,
  right: target.blockLayout.x + (rect.right - target.blockRect.left) / target.domScale,
  top: target.blockLayout.y + (rect.top - target.blockRect.top) / target.domScale,
  bottom: target.blockLayout.y + (rect.bottom - target.blockRect.top) / target.domScale,
});

// 离块太远会一直滚，所以仅贴边带内按距离比例滚动（步进按视觉像素折算，各缩放手感一致）
const RT_SCROLL_EDGE = 40;
const RT_SCROLL_MAX = 12;
const isPointerInsideRichText = (target: RichTextTarget, point: Point): boolean => {
  const rect = domRectToContent(target, target.pmRect);
  return (
    point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom
  );
};

const autoScrollRichText = (target: RichTextTarget, point: Point, frame: number) => {
  if (!isTargetVisibleForFrame(target.pmEl, frame) || !isPointerInsideRichText(target, point))
    return;
  const { x, y } = point;
  const area = domRectToContent(target, target.scrollRect);
  if (x < area.left || x > area.right) return;
  const visualToContent = 1 / zoom.value;
  const edge = RT_SCROLL_EDGE * visualToContent;
  const above = area.top + edge - y;
  const below = y - (area.bottom - edge);
  const distance = Math.max(above, below);
  if (distance <= 0 || distance > edge) return;
  const step = Math.ceil((RT_SCROLL_MAX * visualToContent * distance) / edge);
  target.scrollContent?.(above > 0 ? -step : step);
};

// 命中元素上溯到 ProseMirror 的直系子级块元素
const blockElementAt = (el: HTMLElement | null, pmEl: HTMLElement) => {
  if (!el || !pmEl.contains(el)) return null;
  let block: HTMLElement = el;
  while (block.parentElement && block.parentElement !== pmEl) block = block.parentElement;
  return block.parentElement === pmEl ? block : null;
};

// gutter/空隙处命不中块，所以按鼠标纵向取最近顶层块作参照
const nearestBlockElement = (target: RichTextTarget, cy: number): HTMLElement | null => {
  let best: HTMLElement | null = null;
  let bestDistance = Infinity;
  for (const child of Array.from(target.pmEl.children)) {
    const el = child as HTMLElement;
    const domRect = getVisibleBlockRect(el);
    if (!domRect) continue;
    const rect = domRectToContent(target, domRect);
    if (cy >= rect.top && cy <= rect.bottom) return el;
    const distance = cy < rect.top ? rect.top - cy : cy - rect.bottom;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = el;
    }
  }
  return best;
};

// posAtCoords/coordsAtPos 混用 BCR 与鼠标坐标系、zoom 下必偏移，所以改用 elementFromPoint + posAtDOM
const resolveRichTextDrop = (target: RichTextTarget, point: Point, viewport: ViewportOrigin) => {
  const pm = domRectToContent(target, target.pmRect);
  const area = domRectToContent(target, target.scrollRect);
  const cx = clampVal(point.x, pm.left, pm.right);
  const cy = clampVal(point.y, Math.max(pm.top, area.top), Math.min(pm.bottom, area.bottom));
  const screen = contentToScreen(canvasTransform(), viewport, cx, cy);
  // gutter 处 pointer-events:none 无元素，所以再贴文本区左缘探一次
  const insideX = contentToScreen(canvasTransform(), viewport, pm.left, cy).x + 2;
  const at = (x: number) => document.elementFromPoint(x, screen.y) as HTMLElement | null;
  const hitEl = [at(screen.x), at(insideX)].find((el) => el && target.pmEl.contains(el)) ?? null;
  const blockEl = blockElementAt(hitEl, target.pmEl) ?? nearestBlockElement(target, cy);
  if (!blockEl) return null;
  const blockDomRect = getVisibleBlockRect(blockEl);
  if (!blockDomRect) return null;
  const block = domRectToContent(target, blockDomRect);
  const preferBefore = cy < (block.top + block.bottom) / 2;
  const pos = target.resolveDropAtElement(blockEl, preferBefore);
  if (pos == null) return null;
  return {
    id: target.id,
    pos,
    left: pm.left,
    right: pm.right,
    y: preferBefore ? block.top : block.bottom,
  };
};

// 帧内块内可能已滚动，所以松手时按实时坐标重算落点
const resolveDropForTarget = (targetId: string, event?: MouseEvent) => {
  const viewport = viewRect.value;
  const target = viewport ? richTextTargetOf(targetId) : null;
  if (!viewport || !target) return null;
  const point = screenToContent(
    canvasTransform(),
    viewport,
    event?.clientX ?? customDragLastX,
    event?.clientY ?? customDragLastY,
  );
  return resolveRichTextDrop(target, point, viewport);
};

const updateRichTextDrop = (frame = 0) => {
  const viewport = viewRect.value;
  const targetId = richTextDropTargetId.value;
  const target = viewport && targetId ? richTextTargetForFrame(targetId, frame) : null;
  if (!viewport || !target) {
    setRichTextDrop(null);
    return;
  }
  const point = screenToContent(canvasTransform(), viewport, customDragLastX, customDragLastY);
  // 两者同时进行会让落点乱跳，所以块未完全显示时不滚块内内容
  const canScrollInside =
    isPointerInsideRichText(target, point) && isTargetVisibleForFrame(target.pmEl, frame);
  if (canScrollInside) autoScrollRichText(target, point, frame);
  setRichTextDrop(resolveRichTextDrop(target, point, viewport));
};

const applyCustomDrag = (frame: number) => {
  customDragRafId = 0;
  if (!customDrag.active) return;
  // 画布按 zoom 渲染，所以鼠标位移需除以 zoom
  const dx = (customDragLastX - customDrag.startClientX) / zoom.value;
  const dy = (customDragLastY - customDrag.startClientY) / zoom.value;
  const panDx = (pan.x - customDrag.panStartX) / zoom.value;
  const panDy = (pan.y - customDrag.panStartY) / zoom.value;
  customDragItems.forEach((target, id) => {
    const origin = customDragGroup[id];
    const layout = layoutOf(target);
    // 块屏幕位置需落在整数像素，所以取整
    layout.x = Math.round(origin.x + dx - panDx);
    layout.y = Math.round(origin.y + dy - panDy);
  });
  applyGroupSnap();
  richTextDropTargetId.value = findRichTextDropTarget();
  updateRichTextDrop(frame);
  flushDragLayout();
};

// 自定义拖拽绕过 VDR 的 snap，所以手动做边缘/中线对齐吸附
const SNAP_TOLERANCE = 10;
const PAPERCLIP_PROXIMITY = 32;

// 逐块吸附会让组内块各自贴边而破坏相对位置，所以按组包围盒求一次偏移整组平移
const applyGroupSnap = () => {
  if (!customDragItems.size) return;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  customDragItems.forEach((item) => {
    const box = layoutOf(item);
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.w);
    bottom = Math.max(bottom, box.y + box.h);
  });
  const offset = snapOffsetForBox({
    left,
    top,
    right,
    bottom,
    centerX: (left + right) / 2,
    centerY: (top + bottom) / 2,
  });
  if (!offset.x && !offset.y) return;
  customDragItems.forEach((item) => {
    const box = layoutOf(item);
    box.x += offset.x;
    box.y += offset.y;
  });
};

// 单轴候选：左贴左、左贴右、右贴左、右贴右、中心贴中心，取容差内最近的一条
const snapAxisOffset = (box: SnapTarget, target: SnapTarget, axis: 'x' | 'y'): number => {
  const isXAxis = axis === 'x';
  const boxStart = isXAxis ? box.left : box.top;
  const boxEnd = isXAxis ? box.right : box.bottom;
  const boxCenter = isXAxis ? box.centerX : box.centerY;
  const targetStart = isXAxis ? target.left : target.top;
  const targetEnd = isXAxis ? target.right : target.bottom;
  const targetCenter = isXAxis ? target.centerX : target.centerY;
  const deltas = [
    targetStart - boxStart,
    targetStart - boxEnd,
    targetEnd - boxStart,
    targetEnd - boxEnd,
    targetCenter - boxCenter,
  ];
  let nearest = 0;
  let nearestAbs = Infinity;
  for (const delta of deltas) {
    const abs = Math.abs(delta);
    if (abs <= SNAP_TOLERANCE && abs < nearestAbs) {
      nearestAbs = abs;
      nearest = delta;
    }
  }
  return nearest;
};

const snapOffsetForBox = (box: SnapTarget): { x: number; y: number } => {
  for (const target of snapTargets) {
    const isOverlapping =
      box.left < target.right &&
      box.right > target.left &&
      box.top < target.bottom &&
      box.bottom > target.top;
    if (isOverlapping) return { x: 0, y: 0 };
  }
  let offsetX = 0;
  let offsetY = 0;
  let nearestXAbs = Infinity;
  let nearestYAbs = Infinity;
  for (const target of snapTargets) {
    const deltaX = snapAxisOffset(box, target, 'x');
    const deltaY = snapAxisOffset(box, target, 'y');
    if (deltaX && Math.abs(deltaX) < nearestXAbs) {
      nearestXAbs = Math.abs(deltaX);
      offsetX = deltaX;
    }
    if (deltaY && Math.abs(deltaY) < nearestYAbs) {
      nearestYAbs = Math.abs(deltaY);
      offsetY = deltaY;
    }
  }
  return { x: Math.round(offsetX), y: Math.round(offsetY) };
};

const isAdjacent = (a: Rect, b: Rect): boolean => {
  const hasVerticalOverlap = a.y < b.y + b.h && b.y < a.y + a.h;
  const hasHorizontalOverlap = a.x < b.x + b.w && b.x < a.x + a.w;
  const touchesVerticalEdge =
    Math.abs(a.x + a.w - b.x) <= SNAP_TOLERANCE || Math.abs(b.x + b.w - a.x) <= SNAP_TOLERANCE;
  const touchesHorizontalEdge =
    Math.abs(a.y + a.h - b.y) <= SNAP_TOLERANCE || Math.abs(b.y + b.h - a.y) <= SNAP_TOLERANCE;
  return (
    (touchesVerticalEdge && hasVerticalOverlap) || (touchesHorizontalEdge && hasHorizontalOverlap)
  );
};

// 尺寸传播受 min/max 钳制或推挤后可能把联结块推离贴合位，此时链接线已画不出来，所以同步剔除失效链接
const pruneDetachedLinks = () => {
  if (linkedPairs.value.size === 0) return;
  const itemMap = new Map(state.items.map((item) => [item.uuid, item]));
  const kept = new Set<string>();
  linkedPairs.value.forEach((key) => {
    const [firstId, secondId] = key.split('|');
    const first = itemMap.get(firstId);
    const second = itemMap.get(secondId);
    if (first && second && isAdjacent(layoutOf(first), layoutOf(second))) kept.add(key);
  });
  if (kept.size !== linkedPairs.value.size) linkedPairs.value = kept;
};

// 曲别针取连接线两端点的中点定位
const connectionPoint = (a: Rect, b: Rect): { x: number; y: number } => {
  const { start, end } = connectionPoints(a, b);
  return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
};

// 层级已在 zIndex.ts 固定，所以曲别针无需运行时降 z

// 每次渲染返回新数组会让 ResizeBox 判定 props 变更而重渲染，所以复用常量数组
const HANDLES_NO_TOP_MIDDLE = ['tl', 'tr', 'ml', 'mr', 'bl', 'bm', 'br'];
const HANDLES_ALL = ['tl', 'tm', 'tr', 'ml', 'mr', 'bl', 'bm', 'br'];

// 手柄已 Teleport 脱离 .drag-wrapper（CSS 隐藏规则失效），所以按 popup 显隐过滤 tm 手柄；可变形由 base 按 changable 收窄
const resizeHandlesOf = (item: CanvasItem): string[] => {
  if (popupBlockUuid.value === item.uuid) return HANDLES_NO_TOP_MIDDLE;
  return HANDLES_ALL;
};

// 内联箭头回调逐次渲染都是新引用、会迫使 ResizeBox 重渲染，所以按块缓存稳定回调
interface ResizeCallbacks {
  start: (handle: string) => void;
  resizing: (x: number, y: number, w: number, h: number) => void;
  resizestop: (x: number, y: number, w: number, h: number) => void;
}
const resizeCallbackCache = new WeakMap<CanvasItem, ResizeCallbacks>();
const resizeCallbacksOf = (item: CanvasItem): ResizeCallbacks => {
  const cached = resizeCallbackCache.get(item);
  if (cached) return cached;
  const callbacks: ResizeCallbacks = {
    start: (handle) => onResizeStart(item, handle),
    resizing: (x, y, w, h) => onResizing(item, x, y, w, h),
    resizestop: (x, y, w, h) => onResizeStop(item, x, y, w, h),
  };
  resizeCallbackCache.set(item, callbacks);
  return callbacks;
};

// #region 块组件控制器
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;

// 组件申请移动时沿用联结语义：联动可达块一起走
const moveBlockBy = (item: CanvasItem, dx: number, dy: number) => {
  if (!isEditMode.value) return;
  const deltaX = Math.round(dx);
  const deltaY = Math.round(dy);
  if (!deltaX && !deltaY) return;
  const targets = Array.from(collectLinkedUuids(item.uuid));
  const itemMap = new Map(state.items.map((it) => [it.uuid, it]));
  targets.forEach((id) => {
    const target = itemMap.get(id);
    if (!target) return;
    const layout = layoutOf(target);
    layout.x += deltaX;
    layout.y += deltaY;
  });
  markLayoutDirty();
  recomputeMasks();
};

// 组件自身发起的尺寸调整不受 changable 拦截；手柄与联结的锁定另有 applyResizeLayout / propagateLinkedEdges 把关
const resizeBlockTo = (item: CanvasItem, size: Partial<BlockSize>) => {
  if (!isEditMode.value) return;
  const c = constraintsOf(item);
  const layout = layoutOf(item);
  const width = clampVal(Math.round(size.width ?? layout.w), (c.minWidth ?? 0) + 8, c.maxWidth);
  const height = clampVal(Math.round(size.height ?? layout.h), (c.minHeight ?? 0) + 8, c.maxHeight);
  applyBlockSize(item, width, height);
};

const panCanvasBy = (dx: number, dy: number) => {
  pan.x += Math.round(dx);
  pan.y += Math.round(dy);
};

const zoomCanvasTo = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return;
  zoom.value = clampVal(value, ZOOM_MIN, ZOOM_MAX);
};

const canvasViewOf = (item: CanvasItem): CanvasViewData => ({
  zoom: zoom.value,
  pan: { x: pan.x, y: pan.y },
  origin: { x: origin.x, y: origin.y },
  viewport: viewRect.value ? { ...viewRect.value } : null,
  block: { ...layoutOf(item) },
  isPanning: isPanning.value,
});

// 回调逐次渲染换引用会让块组件重渲染，所以按块缓存
const interactionHandlerCache = new WeakMap<CanvasItem, BlockInteractionHandlers>();
const interactionHandlersOf = (item: CanvasItem): BlockInteractionHandlers => {
  const cached = interactionHandlerCache.get(item);
  if (cached) return cached;
  const handlers: BlockInteractionHandlers = {
    moveBy: (dx, dy) => moveBlockBy(item, dx, dy),
    resizeTo: (size) => resizeBlockTo(item, size),
    panCanvas: panCanvasBy,
    zoomCanvas: zoomCanvasTo,
    getCanvasView: () => canvasViewOf(item),
    writeConfig: (patch) => writeItemConfig(item, patch),
    updateConfig: (patch) => updateItemConfig(item, patch),
  };
  interactionHandlerCache.set(item, handlers);
  return handlers;
};
// #endregion 块组件控制器

// 候选需两两判定相邻（O(N²)），所以与遮罩一致改为显式缓存，只在布局落定时刷新
interface PaperclipCandidate {
  key: string;
  a: string;
  b: string;
  x: number;
  y: number;
  linked: boolean;
}

interface PaperclipSearch {
  point: { x: number; y: number };
  scale: number;
  bestKey: string | null;
  bestOrder: number;
  bestDistanceSquared: number;
}

// popup 上侧开启会盖住曲别针，所以此时清空
const paperclipCandidateOf = (first: CanvasItem, second: CanvasItem): PaperclipCandidate | null => {
  const key = pairKey(first.uuid, second.uuid);
  const linked = linkedPairs.value.has(key);
  const rectA = layoutOf(first);
  const rectB = layoutOf(second);
  if (!linked && !isAdjacent(rectA, rectB)) return null;
  const pt = connectionPoint(rectA, rectB);
  return { key, a: first.uuid, b: second.uuid, x: pt.x, y: pt.y, linked };
};

const paperclipPairIndexesOf = (
  items: CanvasItem[],
  adjacentPairs: Uint32Array,
): ItemIndexPair[] => {
  const uniquePairs = new Map<string, ItemIndexPair>();
  const addPair = (first: number, second: number) => {
    const pair: ItemIndexPair = first < second ? [first, second] : [second, first];
    if (pair[0] !== pair[1]) uniquePairs.set(`${pair[0]}:${pair[1]}`, pair);
  };
  for (let index = 0; index < adjacentPairs.length; index += 2)
    addPair(adjacentPairs[index], adjacentPairs[index + 1]);
  const itemIndexes = new Map(items.map((item, index) => [item.uuid, index]));
  for (const key of linkedPairs.value) {
    const [firstUuid, secondUuid] = key.split('|');
    const first = itemIndexes.get(firstUuid);
    const second = itemIndexes.get(secondUuid);
    if (first !== undefined && second !== undefined) addPair(first, second);
  }
  return [...uniquePairs.values()].sort(
    (first, second) => first[0] - second[0] || first[1] - second[1],
  );
};

const computePaperclipCandidates = (adjacentPairs: Uint32Array): PaperclipCandidate[] => {
  if (popupTopOpen.value) return [];
  const candidates: PaperclipCandidate[] = [];
  for (const [firstIndex, secondIndex] of paperclipPairIndexesOf(state.items, adjacentPairs)) {
    const candidate = paperclipCandidateOf(state.items[firstIndex], state.items[secondIndex]);
    if (candidate) candidates.push(candidate);
  }
  return candidates;
};

const paperclipCandidates = shallowRef<PaperclipCandidate[]>([]);
// 64 content px 覆盖最小缩放 0.5 下的 32px 命中半径，指针查询最多检查 3×3 个网格
const PAPERCLIP_CELL_SIZE = 64;
const PAPERCLIP_PROXIMITY_SQUARED = PAPERCLIP_PROXIMITY * PAPERCLIP_PROXIMITY;
const PAPERCLIP_CELL_RADIUS = Math.ceil(PAPERCLIP_PROXIMITY / ZOOM_MIN / PAPERCLIP_CELL_SIZE);
const paperclipCells = new Map<number, Map<number, PaperclipCandidate[]>>();
const paperclipCandidateOrder = new Map<string, number>();

const setPaperclipCandidates = (candidates: PaperclipCandidate[]) => {
  paperclipCandidates.value = candidates;
  paperclipCells.clear();
  paperclipCandidateOrder.clear();
  candidates.forEach((candidate, order) => {
    paperclipCandidateOrder.set(candidate.key, order);
    const cellX = Math.floor(candidate.x / PAPERCLIP_CELL_SIZE);
    const cellY = Math.floor(candidate.y / PAPERCLIP_CELL_SIZE);
    let column = paperclipCells.get(cellX);
    if (!column) {
      column = new Map();
      paperclipCells.set(cellX, column);
    }
    const cell = column.get(cellY);
    if (cell) cell.push(candidate);
    else column.set(cellY, [candidate]);
  });
};

const searchPaperclipCell = (cellX: number, cellY: number, search: PaperclipSearch) => {
  const candidates = paperclipCells.get(cellX)?.get(cellY);
  if (!candidates) return;
  for (const candidate of candidates) {
    const deltaX = (candidate.x - search.point.x) * search.scale;
    const deltaY = (candidate.y - search.point.y) * search.scale;
    const distanceSquared = deltaX * deltaX + deltaY * deltaY;
    const order = paperclipCandidateOrder.get(candidate.key);
    if (order === undefined) continue;
    const isCloser = distanceSquared < search.bestDistanceSquared;
    const isEarlierTie = distanceSquared === search.bestDistanceSquared && order < search.bestOrder;
    if (distanceSquared > PAPERCLIP_PROXIMITY_SQUARED || (!isCloser && !isEarlierTie)) continue;
    search.bestDistanceSquared = distanceSquared;
    search.bestOrder = order;
    search.bestKey = candidate.key;
  }
};

const nearestPaperclipKey = (point: { x: number; y: number }): string | null => {
  const centerX = Math.floor(point.x / PAPERCLIP_CELL_SIZE);
  const centerY = Math.floor(point.y / PAPERCLIP_CELL_SIZE);
  const search: PaperclipSearch = {
    point,
    scale: zoom.value,
    bestKey: null,
    bestOrder: Infinity,
    bestDistanceSquared: Infinity,
  };
  for (
    let cellX = centerX - PAPERCLIP_CELL_RADIUS;
    cellX <= centerX + PAPERCLIP_CELL_RADIUS;
    cellX += 1
  ) {
    for (
      let cellY = centerY - PAPERCLIP_CELL_RADIUS;
      cellY <= centerY + PAPERCLIP_CELL_RADIUS;
      cellY += 1
    ) {
      searchPaperclipCell(cellX, cellY, search);
    }
  }
  return search.bestKey;
};

// 每帧对缓存候选判距记录最近命中 key，显隐经 v-show 切换
const nearClipKey = ref<string | null>(null);
const updateNearClip = (clientX: number, clientY: number) => {
  const cr = viewRect.value;
  if (!cr) return;
  const point = screenToContent(canvasTransform(), cr, clientX, clientY);
  const next = nearestPaperclipKey(point);
  if (nearClipKey.value !== next) nearClipKey.value = next;
};

// 块拖拽走自定义路径、VDR 冲突检测不触发，所以松开时自行检测重叠并回退
const resolveDragConflict = () => {
  const draggedIds = new Set(Object.keys(customDragGroup));
  state.items.forEach((target) => {
    if (!draggedIds.has(target.uuid)) return;
    const layout = layoutOf(target);
    const conflict = state.items.some((other) => {
      if (other.uuid === target.uuid || draggedIds.has(other.uuid)) return false;
      const ol = layoutOf(other);
      return (
        layout.x < ol.x + ol.w &&
        layout.x + layout.w > ol.x &&
        layout.y < ol.y + ol.h &&
        layout.y + layout.h > ol.y
      );
    });
    if (conflict) {
      const origin = customDragGroup[target.uuid];
      layout.x = origin.x;
      layout.y = origin.y;
    }
  });
};

// 块配置 → 富文本节点由注册项声明，画布不感知具体组件类型
const componentNodeOf = (item: CanvasItem) => {
  const embed = componentMetaOf(item.component)?.embed;
  return embed ? { name: embed.nodeName, props: embed.toProps(item.config) } : null;
};

const insertDraggedComponent = (
  targetId: string,
  sourceId: string,
  pos: number | null,
): boolean => {
  const target = state.items.find((item) => item.uuid === targetId);
  const source = state.items.find((item) => item.uuid === sourceId);
  const component = source ? componentNodeOf(source) : null;
  if (!target || !component) return false;
  const commands = componentRefs.value[target.uuid]?.commands;
  // 沿用源块 uuid，附件类块的组件数据目录不必搬家
  const inserted =
    (pos != null &&
      commands?.insertVueComponentAt?.(pos, component.name, component.props, sourceId)) ||
    !!commands?.insertVueComponent?.(component.name, component.props, sourceId);
  if (!inserted) return false;
  const removedIds = new Set([sourceId]);
  state.items = state.items.filter((item) => !removedIds.has(item.uuid));
  state.selectedIds = new Set();
  delete componentRefs.value[sourceId];
  linkedPairs.value = new Set(
    [...linkedPairs.value].filter((key) => {
      const [first, second] = key.split('|');
      return !removedIds.has(first) && !removedIds.has(second);
    }),
  );
  pruneAnnotationConnectors(removedIds);
  return true;
};

// 松手后浏览器会补发 click，所以打标记由紧随的 click 消费，避免拖拽组被收缩为单选
let dragJustFinished = false;

const onCustomDragUp = (e?: MouseEvent) => {
  dragJustFinished = true;
  const targetId = findRichTextDropTarget();
  const sourceId = customDrag.sourceUuid;
  const drop = targetId ? resolveDropForTarget(targetId, e) : null;
  const inserted =
    targetId && sourceId ? insertDraggedComponent(targetId, sourceId, drop?.pos ?? null) : false;
  richTextDropTargetId.value = null;
  setRichTextDrop(null);
  // 清空后 draggedIds 为空集，所以冲突检测须在清空 customDragGroup 前执行
  if (!inserted) resolveDragConflict();
  // props 未变时 Vue 会跳过 patch，所以回退/取整后的最终位置必须显式落回 DOM
  flushDragLayout();
  clearDragDom();
  customDrag.active = false;
  customDrag.sourceUuid = null;
  // 残留块会被框选自动滚动误补偿，所以结束即清空拖拽组
  customDragGroup = {};
  customDragItems = new Map();
  snapTargets = [];
  richTextDropTargets = [];
  customDrag.draggingUuids = new Set();
  if (customDragRafId) {
    cancelAnimationFrame(customDragRafId);
    customDragRafId = 0;
  }
  window.removeEventListener('pointermove', onCustomDragMove, true);
  window.removeEventListener('pointerup', onCustomDragUp);
  window.removeEventListener('mousemove', onCustomDragMove, true);
  window.removeEventListener('mouseup', onCustomDragUp);
  stopAutoPan();
  document.body.classList.remove('block-handle-dragging');
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
  maybeRebaseOrigin();
  recomputeMasks();
  markLayoutDirty();
};
// #endregion 自定义拖拽与联结

// resize 会话（坐标全为 content 世界坐标）
// #region 尺寸调整与联结传播
interface ResizeSession {
  uuid: string;
  handle: string;
  starts: Map<string, Rect>;
  lastBase: Rect;
  panStartX: number;
  panStartY: number;
}
let resizeSession: ResizeSession | null = null;
// resizeSession 是普通变量不参与响应式，状态条另用标志位跟踪
const isResizing = ref(false);

// 自动滚动会让被拖块偏离鼠标，所以按基准矩形 + 相对起始 pan 位移补偿：被拖边钉屏、锚定边随画布滚
const applyPanCorrection = (
  base: Rect,
  handle: string,
  c: Required<ResizeConstraints>,
  dpX: number,
  dpY: number,
): Rect => {
  const out = { ...base };
  const minW = (c.minWidth ?? 0) + 8,
    maxW = c.maxWidth ?? null;
  const minH = (c.minHeight ?? 0) + 8,
    maxH = c.maxHeight ?? null;
  // 组件上报的 base 已按 min/max 钳制，所以带 0.5 容差防浮点抖动
  const wClamped = base.w <= minW + 0.5 || (maxW != null && base.w >= maxW - 0.5);
  const hClamped = base.h <= minH + 0.5 || (maxH != null && base.h >= maxH - 0.5);
  if (dpY && !hClamped) {
    // 拖 t 改 y+height、拖 b 改 height；补偿后按 min/max 钳制（锚定边保持 y+h 不变）
    if (handle.includes('t')) {
      const rawH = out.h + dpY;
      const nh = clampVal(rawH, minH, maxH);
      out.y = out.y - dpY + (rawH - nh);
      out.h = nh;
    } else {
      out.h = clampVal(out.h - dpY, minH, maxH);
    }
  }
  if (dpX && !wClamped) {
    if (handle.includes('l')) {
      const rawW = out.w + dpX;
      const nw = clampVal(rawW, minW, maxW);
      out.x = out.x - dpX + (rawW - nw);
      out.w = nw;
    } else {
      out.w = clampVal(out.w - dpX, minW, maxW);
    }
  }
  return out;
};

// 按被拖边对齐其他块的边/中线，仅调被拖边、保持 min/max 钳制
const snapResizeEdges = (handle: string, rect: Rect, c: Required<ResizeConstraints>): Rect => {
  const out = { ...rect };
  const minW = (c.minWidth ?? 0) + 8,
    maxW = c.maxWidth ?? null;
  const minH = (c.minHeight ?? 0) + 8,
    maxH = c.maxHeight ?? null;
  const nearest = (cur: number, targets: number[]): number => {
    let best = 0;
    let bestAbs = Infinity;
    targets.forEach((t) => {
      const d = t - cur;
      const abs = Math.abs(d);
      if (abs <= SNAP_TOLERANCE && abs < bestAbs) {
        bestAbs = abs;
        best = d;
      }
    });
    return best;
  };
  const xs: number[] = [];
  const ys: number[] = [];
  state.items.forEach((other) => {
    // 联结块的共享边每帧被 propagateLinkedEdges 跟着被拖边走，若纳入吸附会把被拖边拉回上一帧、拖不动
    if (other.uuid === resizeSession?.uuid || resizeSession?.starts.has(other.uuid)) return;
    const o = layoutOf(other);
    xs.push(o.x, o.x + o.w, o.x + o.w / 2);
    ys.push(o.y, o.y + o.h, o.y + o.h / 2);
  });
  if (handle.includes('r')) out.w = clampVal(out.w + nearest(out.x + out.w, xs), minW, maxW);
  if (handle.includes('l')) {
    const d = nearest(out.x, xs);
    if (d !== 0) {
      const nw = clampVal(out.w - d, minW, maxW);
      out.x = out.x + out.w - nw;
      out.w = nw;
    }
  }
  if (handle.includes('b')) out.h = clampVal(out.h + nearest(out.y + out.h, ys), minH, maxH);
  if (handle.includes('t')) {
    const d = nearest(out.y, ys);
    if (d !== 0) {
      const nh = clampVal(out.h - d, minH, maxH);
      out.y = out.y + out.h - nh;
      out.h = nh;
    }
  }
  return out;
};

// 联结传播每帧都做：冻结会让联结块在自动平移期间失去贴合、松手才补跳
const applyResizeLayout = (item: CanvasItem) => {
  const rs = resizeSession;
  if (!rs) return;
  const final = applyPanCorrection(
    rs.lastBase,
    rs.handle,
    constraintsOf(item),
    (pan.x - rs.panStartX) / zoom.value,
    (pan.y - rs.panStartY) / zoom.value,
  );
  // 高度由内容驱动的块不参与自动滚动补偿；高度要取内容刚回填的新值，否则改宽后会被会话起始高覆盖回去
  if (!heightChangableOf(item, blockEnvOf())) {
    final.y = rs.lastBase.y;
    final.h = layoutOf(item).h;
  }
  const snapped = snapResizeEdges(rs.handle, final, constraintsOf(item));
  const layout = layoutOf(item);
  layout.x = Math.round(snapped.x);
  layout.y = Math.round(snapped.y);
  layout.w = Math.round(snapped.w);
  layout.h = Math.round(snapped.h);
  syncLinkedEdges(item, snapped.x, snapped.y, snapped.w, snapped.h);
  // resize 全走纯 layout 写入，而块内尺寸必须即时重排，所以每帧显式刷新
  markLayoutDirty();
};

// autoPan 时鼠标可能停住，所以在 rAF 循环内补偿被拖块并同步联结传播
const compensateResizeAutoPan = () => {
  const rs = resizeSession;
  if (!rs) return;
  const item = state.items.find((it) => it.uuid === rs.uuid);
  if (item) applyResizeLayout(item);
};

const clampVal = (v: number, min: number, max: number | null) => {
  if (v < min) return min;
  if (max != null && v > max) return max;
  return v;
};

const syncLinkedEdges = (item: CanvasItem, x: number, y: number, w: number, h: number) => {
  const rs = resizeSession;
  if (!rs || rs.uuid !== item.uuid) return;
  propagateLinkedEdges(item, { x, y, w, h }, rs.starts);
};

// 沿链接图 BFS 传播共享边：尺寸按自身 min/max 钳制（与 VDR min=minWidth+8 一致），位置按起始 + 父块总位移重算（不逐帧累加，防错位）
const propagateLinkedEdges = (
  item: CanvasItem,
  rect: Rect,
  starts: Map<string, Rect>,
): Set<string> => {
  const positions: Record<string, Rect> = {};
  const itemMap = new Map(state.items.map((target) => [target.uuid, target]));
  const neighborMap = linkedNeighborMap.value;
  const env = blockEnvOf();
  // autoPan 改变了 layout，所以 positions 用当前布局初始化，方位判定仍基于 starts
  starts.forEach((start, id) => {
    const target = itemMap.get(id);
    positions[id] = target ? { ...layoutOf(target) } : { ...start };
  });
  positions[item.uuid] = { ...rect };
  // 分维 BFS：右/下邻居正向传播（跟右/下缘），左/上邻居反向跟当前块，保持整链贴合
  const queue = [item.uuid];
  const seenX = new Set([item.uuid]);
  const seenY = new Set([item.uuid]);
  while (queue.length) {
    const pid = queue.shift()!;
    const pRect = positions[pid];
    const pStart = starts.get(pid);
    if (!pRect || !pStart) continue;
    (neighborMap.get(pid) ?? []).forEach((nid) => {
      const nStart = starts.get(nid);
      const target = itemMap.get(nid);
      if (!nStart || !target) return;
      const c = constraintsOf(target);
      // 宽/高不可变的块只跟随平移，不参与对应轴重算
      const fixedW = widthChangableOf(target, env) ? null : (positions[nid]?.w ?? nStart.w);
      const fixedH = heightChangableOf(target, env) ? null : (positions[nid]?.h ?? nStart.h);
      const minW = fixedW ?? (c.minWidth ?? 0) + 8,
        maxW = fixedW ?? c.maxWidth ?? null;
      const minH = fixedH ?? (c.minHeight ?? 0) + 8;
      const maxH = fixedH ?? c.maxHeight ?? null;
      let enqueue = false;
      // 交叉轴也贴合时会被另一轴拉走，所以只按主方向传播
      const xTouching =
        Math.abs(pStart.x + pStart.w - nStart.x) <= SNAP_TOLERANCE ||
        Math.abs(nStart.x + nStart.w - pStart.x) <= SNAP_TOLERANCE;
      const yTouching =
        Math.abs(pStart.y + pStart.h - nStart.y) <= SNAP_TOLERANCE ||
        Math.abs(nStart.y + nStart.h - pStart.y) <= SNAP_TOLERANCE;
      if (
        !seenX.has(nid) &&
        Math.abs(pStart.x + pStart.w - nStart.x) <= SNAP_TOLERANCE &&
        !yTouching
      ) {
        // N 在 P 右：左缘跟右缘，宽度按当前右缘重算
        seenX.add(nid);
        const nNew = positions[nid] ?? { ...nStart };
        const curRight = nNew.x + nNew.w;
        nNew.x = pRect.x + pRect.w;
        nNew.w = clampVal(curRight - nNew.x, minW, maxW);
        positions[nid] = nNew;
        enqueue = true;
      } else if (
        !seenX.has(nid) &&
        Math.abs(nStart.x + nStart.w - pStart.x) <= SNAP_TOLERANCE &&
        !yTouching
      ) {
        // N 在 P 左：右缘贴合 P 左缘
        seenX.add(nid);
        const nNew = positions[nid] ?? { ...nStart };
        nNew.w = clampVal(pRect.x - nNew.x, minW, maxW);
        nNew.x = pRect.x - nNew.w;
        positions[nid] = nNew;
        enqueue = true;
      }
      if (
        !seenY.has(nid) &&
        Math.abs(pStart.y + pStart.h - nStart.y) <= SNAP_TOLERANCE &&
        !xTouching
      ) {
        // N 在 P 下：上缘跟下缘，高度按当前下缘重算
        seenY.add(nid);
        const nNew = positions[nid] ?? { ...nStart };
        const curBottom = nNew.y + nNew.h;
        nNew.y = pRect.y + pRect.h;
        nNew.h = clampVal(curBottom - nNew.y, minH, maxH);
        positions[nid] = nNew;
        enqueue = true;
      } else if (
        !seenY.has(nid) &&
        Math.abs(nStart.y + nStart.h - pStart.y) <= SNAP_TOLERANCE &&
        !xTouching
      ) {
        // N 在 P 上：下缘贴合 P 上缘
        seenY.add(nid);
        const nNew = positions[nid] ?? { ...nStart };
        nNew.h = clampVal(pRect.y - nNew.y, minH, maxH);
        nNew.y = pRect.y - nNew.h;
        positions[nid] = nNew;
        enqueue = true;
      }
      if (enqueue) queue.push(nid);
    });
  }
  // A 的坐标已由 compensateResizeAutoPan 补偿，所以传播结果直接写回内容坐标即可
  const changedIds = new Set<string>();
  Object.keys(positions).forEach((id) => {
    if (id === item.uuid) return;
    const target = itemMap.get(id);
    if (!target) return;
    const p = positions[id];
    const tl = layoutOf(target);
    if (p.x !== tl.x || p.y !== tl.y || p.w !== tl.w || p.h !== tl.h) changedIds.add(id);
    tl.x = Math.round(p.x);
    tl.y = Math.round(p.y);
    tl.w = Math.round(p.w);
    tl.h = Math.round(p.h);
  });
  return changedIds;
};

const captureLinkedStarts = (uuid: string): Map<string, Rect> => {
  const starts = new Map<string, Rect>();
  collectLinkedUuids(uuid).forEach((id) => {
    const target = state.items.find((entry) => entry.uuid === id);
    if (target) starts.set(id, { ...layoutOf(target) });
  });
  return starts;
};

const onResizeStart = (item: CanvasItem, handle: string) => {
  resizeSession = {
    uuid: item.uuid,
    handle,
    starts: captureLinkedStarts(item.uuid),
    lastBase: { ...layoutOf(item) },
    panStartX: pan.x,
    panStartY: pan.y,
  };
  isResizing.value = true;
};

// resize 到视口边缘时启动 autoPan（startAutoPan 幂等）
const onResizing = (item: CanvasItem, x: number, y: number, w: number, h: number) => {
  const rs = resizeSession;
  if (!rs || rs.uuid !== item.uuid) return;
  rs.lastBase = { x, y, w, h };
  applyResizeLayout(item);
  startAutoPan();
};

const onResizeStop = (item: CanvasItem, x: number, y: number, w: number, h: number) => {
  const rs = resizeSession;
  if (rs && rs.uuid === item.uuid) {
    rs.lastBase = { x, y, w, h };
    // 先停 autoPan 再落位，避免落位后又被补偿一帧
    stopAutoPan();
    applyResizeLayout(item);
  } else {
    const layout = layoutOf(item);
    layout.x = Math.round(x);
    layout.y = Math.round(y);
    layout.w = Math.round(w);
    layout.h = Math.round(h);
    markLayoutDirty();
  }
  resizeSession = null;
  isResizing.value = false;
  pruneDetachedLinks();
  recomputeMasks();
};
// #endregion 尺寸调整与联结传播

// #region 高度自适应
// 联结链上的位移判定必须基于变化前的相对关系，否则逐级改高后贴合判定会失效
interface LinkedShift {
  starts: Map<string, Rect>;
  itemMap: Map<string, CanvasItem>;
  moved: Set<string>;
}

type PushAxis = 'x' | 'y';

interface AxisShift {
  delta: number;
  axis: PushAxis;
}

const buildShiftContext = (): LinkedShift => ({
  starts: new Map(state.items.map((it) => [it.uuid, { ...layoutOf(it) }])),
  itemMap: new Map(state.items.map((it) => [it.uuid, it])),
  moved: new Set(),
});

const isOverlappingX = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x;
const isOverlappingY = (a: Rect, b: Rect) => a.y < b.y + b.h && a.y + a.h > b.y;

// 与位移块保持横向贴合的邻居分两类：正下方贴合、以及上缘齐的同行块（后者不跟则下方横跨块会脱开）
const touchesVertically = (from: Rect, to: Rect): boolean => {
  const belowAttached =
    isOverlappingX(from, to) && Math.abs(to.y - (from.y + from.h)) <= SNAP_TOLERANCE;
  const sameRowAttached =
    Math.abs(to.y - from.y) <= SNAP_TOLERANCE &&
    (Math.abs(to.x - (from.x + from.w)) <= SNAP_TOLERANCE ||
      Math.abs(from.x - (to.x + to.w)) <= SNAP_TOLERANCE);
  return belowAttached || sameRowAttached;
};

// 横向推挤的跟随规则与纵向镜像：正右侧贴合、以及左缘齐的同列块
const touchesHorizontally = (from: Rect, to: Rect): boolean => {
  const rightAttached =
    isOverlappingY(from, to) && Math.abs(to.x - (from.x + from.w)) <= SNAP_TOLERANCE;
  const sameColumnAttached =
    Math.abs(to.x - from.x) <= SNAP_TOLERANCE &&
    (Math.abs(to.y - (from.y + from.h)) <= SNAP_TOLERANCE ||
      Math.abs(from.y - (to.y + to.h)) <= SNAP_TOLERANCE);
  return rightAttached || sameColumnAttached;
};

const axisAlong = (rect: Rect, axis: PushAxis) => (axis === 'x' ? rect.x : rect.y);
const axisSize = (rect: Rect, axis: PushAxis) => (axis === 'x' ? rect.w : rect.h);
const setAxis = (rect: Rect, axis: PushAxis, value: number) => {
  if (axis === 'x') rect.x = value;
  else rect.y = value;
};

// 尺寸推挤时整片联结群一起搬运，链才会一直闭合
const shiftLinkedGroup = (rootId: string, step: AxisShift, shift: LinkedShift) => {
  const touches = step.axis === 'x' ? touchesHorizontally : touchesVertically;
  const queue = [rootId];
  while (queue.length) {
    const id = queue.shift()!;
    const source = shift.starts.get(id);
    if (!source) continue;
    (linkedNeighborMap.value.get(id) ?? []).forEach((neighborId) => {
      if (shift.moved.has(neighborId)) return;
      const neighborStart = shift.starts.get(neighborId);
      const neighbor = shift.itemMap.get(neighborId);
      if (!neighborStart || !neighbor) return;
      if (!touches(source, neighborStart)) return;
      setAxis(layoutOf(neighbor), step.axis, axisAlong(neighborStart, step.axis) + step.delta);
      shift.moved.add(neighborId);
      queue.push(neighborId);
    });
  }
};

// 尺寸增长后按变更前方位推挤：右侧块右推、下方块下推，变宽新产生的横向重叠不能被误判成下方块
const pushAxisOverlap = (root: CanvasItem, shift: LinkedShift, axis: PushAxis) => {
  const rootLayout = layoutOf(root);
  const rootStart = shift.starts.get(root.uuid);
  if (!rootStart) return;
  const crosses = axis === 'x' ? isOverlappingY : isOverlappingX;
  const startLimit = axisAlong(rootStart, axis) + axisSize(rootStart, axis) - EDGE_TOL;
  const targets = state.items
    .filter((other) => other.uuid !== root.uuid && crosses(rootLayout, layoutOf(other)))
    .sort((a, b) => axisAlong(layoutOf(a), axis) - axisAlong(layoutOf(b), axis));
  let cursor = axisAlong(rootLayout, axis) + axisSize(rootLayout, axis);
  targets.forEach((other) => {
    const layout = layoutOf(other);
    const start = shift.starts.get(other.uuid);
    // 只推变更前就贴在右侧/下方的块，原本重叠的块保持原位
    if (!start || axisAlong(start, axis) < startLimit) return;
    if (shift.moved.has(other.uuid)) {
      cursor = Math.max(cursor, axisAlong(layout, axis) + axisSize(layout, axis));
      return;
    }
    const pos = axisAlong(layout, axis);
    if (pos >= cursor) return;
    setAxis(layout, axis, cursor);
    shift.moved.add(other.uuid);
    shiftLinkedGroup(other.uuid, { delta: cursor - pos, axis }, shift);
    cursor = axisAlong(layout, axis) + axisSize(layout, axis);
  });
};

// 联结群整体位移后，逐块消解与未联结块的重叠：先按横向推右，再按纵向推下
const pushOverlapped = (shift: LinkedShift) => {
  const seeds = Array.from(shift.moved)
    .map((id) => shift.itemMap.get(id))
    .filter((item): item is CanvasItem => !!item)
    .sort((a, b) => layoutOf(a).y - layoutOf(b).y);
  seeds.forEach((seed) => pushAxisOverlap(seed, shift, 'x'));
  seeds.forEach((seed) => pushAxisOverlap(seed, shift, 'y'));
};

// 尺寸变更复用 resize 的共享边传播，再消解增长造成的重叠
const applyBlockSize = (item: CanvasItem, width: number, height: number) => {
  const layout = layoutOf(item);
  if (layout.w === width && layout.h === height) return;
  const shift = buildShiftContext();
  shift.moved.add(item.uuid);
  layout.w = width;
  layout.h = height;
  if (linkedPairs.value.size > 0) {
    propagateLinkedEdges(item, layout, shift.starts).forEach((id) => shift.moved.add(id));
  }
  pushOverlapped(shift);
  // 手柄会话中途的 layout 还可能被下一帧重算，等 onResizeStop 落定后再剔除失效链接
  if (!resizeSession) pruneDetachedLinks();
  scheduleGeometryRefresh();
  markLayoutDirty();
};
// #endregion 高度自适应

// #region 选中与聚焦
// Ctrl 加选/减选，否则单选
const selectOnClick = (id: string, e?: MouseEvent) => {
  if (!e?.ctrlKey) {
    state.selectedIds = new Set([id]);
    return;
  }
  const next = new Set(state.selectedIds);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  state.selectedIds = next;
};

// 已在多选集合中的块被拖拽时保留整个集合
const selectForDrag = (id: string, e: MouseEvent) => {
  if (state.selectedIds.has(id) && state.selectedIds.size > 1) return;
  selectOnClick(id, e);
};

const updateSelectionBox = () => {
  const x = Math.min(selectionState.startX, selectionState.currentX);
  const y = Math.min(selectionState.startY, selectionState.currentY);
  const w = Math.abs(selectionState.currentX - selectionState.startX);
  const h = Math.abs(selectionState.currentY - selectionState.startY);
  selectionBox.value = w > 2 || h > 2 ? { x, y, w, h } : null;
};

const isRectIntersectingItem = (
  rect: { x: number; y: number; w: number; h: number },
  item: CanvasItem,
) => {
  const itemRect = layoutOf(item);
  return (
    itemRect.x < rect.x + rect.w &&
    itemRect.x + itemRect.w > rect.x &&
    itemRect.y < rect.y + rect.h &&
    itemRect.y + itemRect.h > rect.y
  );
};

const onCanvasMouseDown = (e: MouseEvent) => {
  if (performance.now() < ignoreTouchMouseUntil) return;
  // 两个"刚结束"标记仅用于吞掉紧随的 click，新按下即新会话
  dragJustFinished = false;
  selectionState.justFinishedSelection = false;
  startSelection(e);
  startPan(e);
};

const startSelection = (e: MouseEvent, allowBlockTarget = false, targetOverride?: HTMLElement) => {
  const target = targetOverride ?? (e.target as HTMLElement);
  if (e.button !== 0) return;
  if (isAnnotationMode.value) return;
  if (
    (!allowBlockTarget && target.closest('.drag-wrapper')) ||
    target.closest('.drag-handle') ||
    target.closest('.toolbar')
  )
    return;

  const rect = canvasContainerRef.value?.getBoundingClientRect();
  if (!rect) return;

  e.preventDefault();
  selectionState.active = true;
  selectionState.extend = e.ctrlKey;
  selectionState.justFinishedSelection = false;
  // 事件挂容器级且 .canvas 带 pan/zoom，所以用 utils 统一换算
  const pt = screenToContent(canvasTransform(), rect, e.clientX, e.clientY);
  selectionState.startX = pt.x;
  selectionState.startY = pt.y;
  selectionState.currentX = selectionState.startX;
  selectionState.currentY = selectionState.startY;
  updateSelectionBox();
  // 点击空白也会激活框选会话，所以推迟到真正拖出框选框后再启动 autoPan
};

// 独立出"由坐标刷新框选"，供 autoPan 每帧调用（鼠标可能停住）
const updateSelectionAt = (clientX: number, clientY: number) => {
  if (!selectionState.active) return;
  const rect = viewRect.value ?? canvasContainerRef.value?.getBoundingClientRect();
  if (!rect) return;
  const pt = screenToContent(canvasTransform(), rect, clientX, clientY);
  selectionState.currentX = pt.x;
  selectionState.currentY = pt.y;
  updateSelectionBox();
  if (selectionBox.value) startAutoPan();
};

const updateSelection = (e: MouseEvent) => {
  if (!selectionState.active) return;
  e.preventDefault();
  updateSelectionAt(e.clientX, e.clientY);
};

const onCanvasMousemove = (e: MouseEvent) => {
  updateSelection(e);
  updateHoverOwner(e);
  updateAddPreview(e);
};

const TOUCH_LONG_PRESS_MS = 450;
const TOUCH_MOVE_THRESHOLD = 8;
// 富文本长按时允许更大的手指漂移，避免选字前误进入画布平移
const TOUCH_TEXT_SELECTION_MOVE_THRESHOLD = 16;
type TouchGestureMode = 'pending' | 'pan' | 'block-selection' | 'text-selection';
type TouchPoint = { x: number; y: number };
type CanvasTouchGesture = TouchPoint & {
  pointerId: number;
  startX: number;
  startY: number;
  target: HTMLElement;
  mode: TouchGestureMode;
  richTextSelection?: { blockUuid: string };
};

const touchPoints = new Map<number, TouchPoint>();
let touchGesture: CanvasTouchGesture | null = null;
let touchLongPressTimer = 0;
let ignoreTouchMouseUntil = 0;

const clearTouchLongPress = () => {
  if (!touchLongPressTimer) return;
  clearTimeout(touchLongPressTimer);
  touchLongPressTimer = 0;
};

const beginRichTextTouchSelection = (gesture: CanvasTouchGesture): boolean => {
  const blockUuid = gesture.target.closest<HTMLElement>('.drag-wrapper')?.dataset.uuid;
  if (!blockUuid) return false;
  const didSelectWord = componentRefs.value[blockUuid]?.beginTouchTextSelection?.(
    gesture.startX,
    gesture.startY,
  );
  if (!didSelectWord) return false;
  gesture.richTextSelection = { blockUuid };
  return true;
};

const extendRichTextTouchSelection = (gesture: CanvasTouchGesture, point: TouchPoint) => {
  const blockUuid = gesture.richTextSelection?.blockUuid;
  if (!blockUuid) return;
  componentRefs.value[blockUuid]?.extendTouchTextSelection?.(point.x, point.y);
};

const tapRichTextTouch = (gesture: CanvasTouchGesture, point: TouchPoint) => {
  const blockUuid = gesture.target.closest<HTMLElement>('.drag-wrapper')?.dataset.uuid;
  if (!blockUuid) return;
  componentRefs.value[blockUuid]?.tapTouchTextSelection?.(point.x, point.y);
};

const endRichTextTouchSelection = (
  gesture: CanvasTouchGesture,
  point: TouchPoint,
  showToolbar = true,
) => {
  const blockUuid = gesture.richTextSelection?.blockUuid;
  if (!blockUuid) return;
  componentRefs.value[blockUuid]?.endTouchTextSelection?.(point.x, point.y, showToolbar);
  gesture.richTextSelection = undefined;
};

const touchCenter = (): TouchPoint => {
  const points = [...touchPoints.values()];
  return points.reduce(
    (center, point) => ({
      x: center.x + point.x / points.length,
      y: center.y + point.y / points.length,
    }),
    { x: 0, y: 0 },
  );
};

const startTouchPan = ({ x, y }: TouchPoint) => {
  settlePan();
  panSession.active = true;
  panSession.startClientX = x;
  panSession.startClientY = y;
  panSession.startPanX = pan.x;
  panSession.startPanY = pan.y;
  isPanning.value = true;
};

const updateTouchPan = ({ x, y }: TouchPoint) => {
  if (!panSession.active) return;
  panTargetX = panSession.startPanX + x - panSession.startClientX;
  panTargetY = panSession.startPanY + y - panSession.startClientY;
  if (!panRafId) panRafId = requestAnimationFrame(applyPan);
};

const dispatchTouchMouseEvent = (
  target: HTMLElement,
  type: 'mousedown' | 'mousemove' | 'mouseup',
  { x, y }: TouchPoint,
) => {
  target.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: x,
      clientY: y,
      button: 0,
      buttons: type === 'mouseup' ? 0 : 1,
    }),
  );
};

const beginTouchLongPress = (gesture: CanvasTouchGesture) => {
  touchLongPressTimer = 0;
  if (touchGesture !== gesture || touchPoints.size !== 1) return;
  const editor = gesture.target.closest<HTMLElement>('.editor-mount.ProseMirror');
  if (editor) {
    gesture.mode = 'text-selection';
    // 选区更新可能替换行内 DOM，捕获到稳定的编辑器根节点避免拖动断流。
    editor.setPointerCapture(gesture.pointerId);
    if (beginRichTextTouchSelection(gesture)) return;
    // 长按没落在文字上（内边距/空行）时退回选中整块，触屏否则没有别的入口能选中富文本块去移动
    if (editor.hasPointerCapture(gesture.pointerId))
      editor.releasePointerCapture(gesture.pointerId);
    gesture.mode = 'block-selection';
    startSelection(
      new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        clientX: gesture.startX,
        clientY: gesture.startY,
        button: 0,
      }),
      true,
      editor,
    );
    return;
  }
  if (gesture.target.closest('.edit-layer')) {
    gesture.mode = 'text-selection';
    dispatchTouchMouseEvent(gesture.target, 'mousedown', gesture);
    return;
  }
  gesture.mode = 'block-selection';
  startSelection(
    new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      clientX: gesture.startX,
      clientY: gesture.startY,
      button: 0,
    }),
    true,
    gesture.target,
  );
};

const startMultiTouchPan = () => {
  clearTouchLongPress();
  if (touchGesture?.mode === 'text-selection') {
    endRichTextTouchSelection(touchGesture, touchGesture, false);
  }
  if (touchGesture?.mode === 'block-selection') finishSelection();
  touchGesture = null;
  startTouchPan(touchCenter());
};

const onCanvasTouchPointerDown = (event: PointerEvent) => {
  if (event.pointerType !== 'touch') return;
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (!target || target.closest('.add-block-picker, .format-mode-picker, .format-detail-picker'))
    return;
  if (target.closest('.canvas-container') !== canvasContainerRef.value) return;
  if (
    isAnnotationMode.value ||
    target.closest(
      '.block-handle-popup, .drag-handle, .handle, .toolbar, .text-selection-toolbar, .text-selection-color-picker, .text-selection-handle, .side-settings, a, [data-node-view-root], button, input, select',
    )
  )
    return;
  const editor = target.closest<HTMLElement>('.editor-mount.ProseMirror');
  if (editor) event.preventDefault();
  touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
  ignoreTouchMouseUntil = performance.now() + TOUCH_LONG_PRESS_MS * 2;
  if (touchPoints.size > 1) {
    startMultiTouchPan();
    return;
  }
  const gesture: CanvasTouchGesture = {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    startX: event.clientX,
    startY: event.clientY,
    target,
    mode: 'pending',
  };
  touchGesture = gesture;
  touchLongPressTimer = window.setTimeout(() => beginTouchLongPress(gesture), TOUCH_LONG_PRESS_MS);
};

const updateSingleTouchGesture = (
  event: PointerEvent,
  gesture: CanvasTouchGesture,
  point: TouchPoint,
) => {
  gesture.x = point.x;
  gesture.y = point.y;
  const distance = Math.hypot(point.x - gesture.startX, point.y - gesture.startY);
  const moveThreshold = gesture.target.closest('.editor-mount.ProseMirror')
    ? TOUCH_TEXT_SELECTION_MOVE_THRESHOLD
    : TOUCH_MOVE_THRESHOLD;
  if (gesture.mode === 'pending' && distance > moveThreshold) {
    clearTouchLongPress();
    gesture.mode = 'pan';
    startTouchPan({ x: gesture.startX, y: gesture.startY });
  }
  if (gesture.mode === 'pan') {
    event.preventDefault();
    updateTouchPan(point);
  } else if (gesture.mode === 'block-selection') {
    event.preventDefault();
    updateSelectionAt(point.x, point.y);
  } else if (gesture.mode === 'text-selection') {
    event.preventDefault();
    extendRichTextTouchSelection(gesture, point);
  }
};

const onCanvasTouchPointerMove = (event: PointerEvent) => {
  if (event.pointerType !== 'touch' || !touchPoints.has(event.pointerId)) return;
  const point = { x: event.clientX, y: event.clientY };
  touchPoints.set(event.pointerId, point);
  if (touchPoints.size > 1) {
    event.preventDefault();
    updateTouchPan(touchCenter());
    return;
  }
  const gesture = touchGesture;
  if (gesture?.pointerId === event.pointerId) updateSingleTouchGesture(event, gesture, point);
};

const finishTouchBlockSelection = (gesture: CanvasTouchGesture) => {
  const selectedUuid = gesture.target.closest<HTMLElement>('.drag-wrapper')?.dataset.uuid;
  const hasSelectionBox = !!selectionBox.value;
  finishSelection();
  if (selectedUuid && !hasSelectionBox) state.selectedIds = new Set([selectedUuid]);
};

const finishSingleTouchGesture = (gesture: CanvasTouchGesture, point: TouchPoint) => {
  gesture.x = point.x;
  gesture.y = point.y;
  if (gesture.mode === 'pan') updateTouchPan(point);
  if (gesture.mode === 'block-selection') updateSelectionAt(point.x, point.y);
  clearTouchLongPress();
  if (gesture.mode === 'text-selection') {
    endRichTextTouchSelection(gesture, point);
  } else if (gesture.mode === 'pending' && gesture.target.closest('.editor-mount.ProseMirror')) {
    tapRichTextTouch(gesture, point);
  }
  if (gesture.mode === 'block-selection') finishTouchBlockSelection(gesture);
  touchGesture = null;
};

const continueTouchPan = (event: PointerEvent) => {
  if (touchPoints.size > 1) {
    startTouchPan(touchCenter());
  } else if (touchPoints.size === 1 && panSession.active) {
    const remaining = touchPoints.entries().next().value;
    if (!remaining) return;
    const [pointerId, point] = remaining;
    touchGesture = {
      ...point,
      startX: point.x,
      startY: point.y,
      pointerId,
      target: event.target as HTMLElement,
      mode: 'pan',
    };
    startTouchPan(point);
  } else if (touchPoints.size === 0 && panSession.active) {
    stopPan();
  }
};

const onCanvasTouchPointerUp = (event: PointerEvent) => {
  if (event.pointerType !== 'touch' || !touchPoints.has(event.pointerId)) return;
  const point = { x: event.clientX, y: event.clientY };
  touchPoints.set(event.pointerId, point);
  touchPoints.delete(event.pointerId);
  if (touchGesture?.pointerId === event.pointerId) finishSingleTouchGesture(touchGesture, point);
  continueTouchPan(event);
};

const abortTouchGestures = () => {
  clearTouchLongPress();
  // 系统长按识别成原生手势时会在选区刚建立后补发 pointercancel/失焦；按取消清理会让选区瞬间消失，这里按松手收尾保留
  if (touchGesture?.mode === 'text-selection') {
    endRichTextTouchSelection(touchGesture, touchGesture, true);
  }
  if (touchGesture?.mode === 'block-selection') finishSelection();
  touchGesture = null;
  touchPoints.clear();
  // 手势被取消后残留的鼠标事件屏蔽会让下一次真实点击失效
  ignoreTouchMouseUntil = 0;
  if (panSession.active) stopPan();
};

// 触屏没有 hover，预览只服务可悬停的指针；按指针能力判定而非窗口宽度，窄桌面窗口同样要显示
const hoverPointerQuery = window.matchMedia('(hover: hover), (any-hover: hover)');
// 容器宽度变化会让画布换算系数失效（zoom≠1 时 popup 与行高亮全靠它）
let containerObserver: ResizeObserver | null = null;
const hasHoverPointer = ref(hoverPointerQuery.matches);
const syncHoverPointer = (event: MediaQueryListEvent) => {
  hasHoverPointer.value = event.matches;
};
hoverPointerQuery.addEventListener('change', syncHoverPointer);

// 预览坐标直接写入浮层，避免每帧响应式更新导致整张画布重新渲染
const addPreviewKey = ref<CanvasItem['component'] | null>(null);
const addPreviewElement = ref<HTMLElement | null>(null);
const edgeMarkersRef = ref<{ setPreviewPath: (d: string) => void } | null>(null);
let previewRafId = 0;
let previewClientX = 0;
let previewClientY = 0;
let previewLastFrame = 0;
const PREVIEW_FRAME_INTERVAL = 1000 / 30;

type PreviewStyleName = 'left' | 'top' | 'visibility' | 'transform' | 'transition';
let previewPositionedElement: HTMLElement | null = null;
let previewTransitionRafId = 0;

const setPreviewStyle = (element: HTMLElement, name: PreviewStyleName, value: string) => {
  if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
};

const positionPreview = (preview: HTMLElement, spot: Point) => {
  if (previewPositionedElement !== preview) {
    if (previewTransitionRafId) cancelAnimationFrame(previewTransitionRafId);
    previewPositionedElement = preview;
    setPreviewStyle(preview, 'transition', 'none');
    previewTransitionRafId = requestAnimationFrame(() => {
      previewTransitionRafId = 0;
      if (previewPositionedElement === preview) preview.style.removeProperty('transition');
    });
  }
  setPreviewStyle(
    preview,
    'transform',
    `translate(${roundToPx(spot.x)}px, ${roundToPx(spot.y)}px)`,
  );
};

const hideAddPreview = () => {
  if (addPreviewElement.value) setPreviewStyle(addPreviewElement.value, 'visibility', 'hidden');
  edgeMarkersRef.value?.setPreviewPath('');
};

const cancelPreviewFrame = () => {
  if (!previewRafId) return;
  cancelAnimationFrame(previewRafId);
  previewRafId = 0;
};

const previewAllowed = (): boolean =>
  isEditMode.value &&
  hasHoverPointer.value &&
  state.selectedIds.size === 0 &&
  !!addPreviewKey.value &&
  !isAnnotationMode.value &&
  !isPanning.value &&
  !selectionState.active &&
  !customDrag.active;

// 条件失效时不会再有指针事件触发刷新，所以切换瞬间清掉预览框与描边提示
watch(previewAllowed, (allowed) => {
  if (!allowed) hideAddPreview();
});

const addPreviewStaticStyle = computed<CSSProperties>(() => {
  const key = addPreviewKey.value;
  const meta = key ? componentMetaOf(key) : null;
  if (!meta) return {};
  return {
    width: `${roundToPx(meta.defaultSize.w)}px`,
    height: `${roundToPx(meta.defaultSize.h)}px`,
    zIndex: Z_LAYER.outline,
    '--preview-move-duration': `${PREVIEW_FRAME_INTERVAL}ms`,
  };
});

// 预览完全移出视口时框看不见，所以在容器描边上用副色提示它的方向（几何与视口外块提示同源）
const setAddPreviewMarker = (spot: Point, size: { w: number; h: number }) => {
  const frame = createEdgeFrame(canvasTransform(), edgeMarkerViewport.value);
  edgeMarkersRef.value?.setPreviewPath(
    buildRectEdgeMarkerPath({ x: spot.x, y: spot.y, w: size.w, h: size.h }, frame),
  );
};

const updatePreviewElements = (
  key: CanvasItem['component'],
  spot: Point,
  viewport: NonNullable<typeof viewRect.value>,
) => {
  const meta = componentMetaOf(key);
  if (!meta) return hideAddPreview();
  const screen = contentToScreen(canvasTransform(), viewport, spot.x, spot.y);
  const zoomScale = zoom.value;
  const isVisible =
    screen.x < viewport.right &&
    screen.x + meta.defaultSize.w * zoomScale > viewport.left &&
    screen.y < viewport.bottom &&
    screen.y + meta.defaultSize.h * zoomScale > viewport.top;
  const preview = addPreviewElement.value;
  if (preview) {
    positionPreview(preview, spot);
    setPreviewStyle(preview, 'visibility', isVisible ? 'visible' : 'hidden');
  }
  setAddPreviewMarker(spot, meta.defaultSize);
};

const applyAddPreview = (timestamp: number) => {
  previewRafId = 0;
  if (!previewAllowed()) {
    hideAddPreview();
    return;
  }
  if (previewLastFrame && timestamp - previewLastFrame < PREVIEW_FRAME_INTERVAL) {
    scheduleAddPreviewFrame();
    return;
  }
  previewLastFrame = timestamp;
  const viewport = viewRect.value;
  const key = addPreviewKey.value;
  if (!viewport || !key) return hideAddPreview();
  const point = screenToContent(canvasTransform(), viewport, previewClientX, previewClientY);
  updatePreviewElements(key, resolveAddSpot(key, point).spot, viewport);
};

const updateAddPreview = (e: MouseEvent) => {
  if (!previewAllowed()) {
    cancelPreviewFrame();
    hideAddPreview();
    return;
  }
  previewClientX = e.clientX;
  previewClientY = e.clientY;
  scheduleAddPreviewFrame();
};

const scheduleAddPreviewFrame = () => {
  if (!previewRafId) previewRafId = requestAnimationFrame(applyAddPreview);
};

// 经方法设置，避免直接暴露 ref 的类型解包问题
const setAddPreview = (key: CanvasItem['component'] | null) => {
  cancelPreviewFrame();
  addPreviewKey.value = key;
  if (!key) hideAddPreview();
};

// scrollIntoView 会滚出容器偏移导致画面位移，所以归零容器滚动，由 pan 独占控制
const resetCanvasScroll = () => {
  const c = canvasContainerRef.value;
  if (c && (c.scrollLeft !== 0 || c.scrollTop !== 0)) {
    c.scrollLeft = 0;
    c.scrollTop = 0;
  }
};

// 移入焦点会打断另一块正在输入的光标，所以焦点只由点击给出
const focusBlockContent = (id: string) => {
  nextTick(() => {
    resetCanvasScroll();
    const wrapper = document.querySelector(`.drag-wrapper[data-uuid="${id}"]`);
    const pm = wrapper?.querySelector('.ProseMirror') as HTMLElement | null;
    if (pm) {
      pm.focus({ preventScroll: true });
      return;
    }
    const ta = wrapper?.querySelector('textarea') as HTMLElement | null;
    if (ta) ta.focus({ preventScroll: true });
  });
};
// #endregion 选中与聚焦

// 记录 popup 所在块 uuid，以便只隐藏该块的 tm 手柄
// #region 弹层与命中测试
const popupBlockUuid = ref<string | null>(null);
const onBlockPopupChange = (e: Event) => {
  const detail = (e as CustomEvent).detail as {
    open?: boolean;
    uuid?: string | null;
  };
  // 旧块关闭事件会误清新块状态，所以仅当 uuid 匹配时才清除
  if (detail.open && detail.uuid) {
    popupBlockUuid.value = detail.uuid;
  } else if (!detail.open && detail.uuid && popupBlockUuid.value === detail.uuid) {
    popupBlockUuid.value = null;
  }
};

// popupBlockUuid 仅表示覆盖 tm 手柄，所以另设 popupActiveUuid 表示 popup 是否弹出
const popupActiveUuid = ref<string | null>(null);
const onBlockHandleActiveChange = (e: Event) => {
  const detail = (e as CustomEvent).detail as {
    active?: boolean;
    uuid?: string | null;
  };
  // 旧块关闭事件会误清新块状态，所以仅当 uuid 匹配时才清除
  if (detail.active && detail.uuid) {
    popupActiveUuid.value = detail.uuid;
  } else if (!detail.active && detail.uuid && popupActiveUuid.value === detail.uuid) {
    popupActiveUuid.value = null;
  }
};

const popupTopOpen = ref(false);
const onBlockPopupTopChange = (e: Event) => {
  const detail = (e as CustomEvent).detail as { open?: boolean };
  popupTopOpen.value = !!detail.open;
};

// 候选改为缓存后，需在 popup 上侧开关/链接变化时显式刷新
watch([popupTopOpen, linkedPairs], () => {
  setPaperclipCandidates(computePaperclipCandidates(adjacentPairIndexesOf(state.items)));
});

interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type ScreenRectFactory = (x: number, y: number, w: number, h: number) => ScreenRect | null;

// 逐 mousemove 读 DOM 矩形会强制同步布局，所以用公式直接换算屏幕矩形（误差 ≤0.5px）
const screenRectFactory = (): ScreenRectFactory => {
  const cr = viewRect.value;
  const t = canvasTransform();
  return (x, y, w, h) => {
    if (!cr) return null;
    const tl = contentToScreen(t, cr, x, y);
    return {
      left: tl.x,
      top: tl.y,
      right: tl.x + w * t.zoom,
      bottom: tl.y + h * t.zoom,
    };
  };
};

const insideScreenRect = (rect: ScreenRect, clientX: number, clientY: number): boolean =>
  clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;

// 命中测试不读真实 DOM 矩形，所以复用设置栏同一套几何公式
const settingsBarRectOf = (rectOf: ScreenRectFactory, item: CanvasItem): ScreenRect | null => {
  const rect = settingsBarRectOfContent(layoutOf(item), placementOf(item));
  return rectOf(rect.x, rect.y, rect.w, rect.h);
};

// 三个命中判定都只在选中块里找，所以先取选中块小集合（原实现每次 pointermove 都遍历全量块、随块数线性劣化）
const selectedBlockItems = (): CanvasItem[] =>
  state.selectedIds.size === 0 ? [] : state.items.filter((it) => state.selectedIds.has(it.uuid));

const hitSettingsBar = (clientX: number, clientY: number): string | null => {
  const rectOf = screenRectFactory();
  const hit = selectedBlockItems().find((item) => {
    if (!isActive(item.uuid)) return false;
    const rect = settingsBarRectOf(rectOf, item);
    return !!rect && insideScreenRect(rect, clientX, clientY);
  });
  return hit?.uuid ?? null;
};

const RESIZE_HANDLE_HIT_MARGIN = 2;
// 常量要与 ResizeBox 的 HANDLE_POS/HANDLE_SIZE 保持一致
const HANDLE_SIZE = 8;
const HANDLE_OUTSET = 5;
const handleContentPos = (handle: string, l: Rect): { x: number; y: number } => ({
  x: handle.includes('l')
    ? l.x - HANDLE_OUTSET
    : handle.includes('r')
      ? l.x + l.w - HANDLE_OUTSET
      : l.x + l.w / 2 - HANDLE_SIZE / 2,
  y: handle.includes('t')
    ? l.y - HANDLE_OUTSET
    : handle.includes('b')
      ? l.y + l.h - HANDLE_OUTSET
      : l.y + l.h / 2 - HANDLE_SIZE / 2,
});

const makeResizeHandleHitTest = (clientX: number, clientY: number) => {
  const rectOf = screenRectFactory();
  return (item: CanvasItem): boolean => {
    const l = layoutOf(item);
    return resizeHandlesOf(item).some((handle) => {
      const pos = handleContentPos(handle, l);
      const rect = rectOf(pos.x, pos.y, HANDLE_SIZE, HANDLE_SIZE);
      if (!rect) return false;
      return (
        clientX >= rect.left - RESIZE_HANDLE_HIT_MARGIN &&
        clientX <= rect.right + RESIZE_HANDLE_HIT_MARGIN &&
        clientY >= rect.top - RESIZE_HANDLE_HIT_MARGIN &&
        clientY <= rect.bottom + RESIZE_HANDLE_HIT_MARGIN
      );
    });
  };
};

const hitResizeHandle = (clientX: number, clientY: number): string | null => {
  const test = makeResizeHandleHitTest(clientX, clientY);
  return selectedBlockItems().find((item) => isActive(item.uuid) && test(item))?.uuid ?? null;
};

const hitHandle = (clientX: number, clientY: number): string | null => {
  for (const item of selectedBlockItems()) {
    const el = document.querySelector<HTMLElement>(`.floating-handle[data-uuid="${item.uuid}"]`);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom
    )
      return item.uuid;
    const inGapY =
      handlePlacementOf(item) === 'top'
        ? clientY >= rect.bottom && clientY <= rect.bottom + HANDLE_GAP
        : clientY <= rect.top && clientY >= rect.top - HANDLE_GAP;
    if (clientX >= rect.left && clientX <= rect.right && inGapY) return item.uuid;
  }
  return null;
};

// 鼠标移向 popup 会经过块间空隙被判为块外，所以按坐标（4px 容差）命中 popup
const POPUP_HIT_MARGIN = 4;
// 遍历全部 popup 读矩形会强制布局，所以只按 id 定向查询已激活的 popup
const popupHitUuid = (id: string | null, clientX: number, clientY: number): string | null => {
  if (!id) return null;
  const el = document.querySelector<HTMLElement>(`.block-handle-popup[data-uuid="${id}"]`);
  const r = el?.getBoundingClientRect();
  if (!r) return null;
  const inX = clientX >= r.left - POPUP_HIT_MARGIN && clientX <= r.right + POPUP_HIT_MARGIN;
  const inY = clientY >= r.top - POPUP_HIT_MARGIN && clientY <= r.bottom + POPUP_HIT_MARGIN;
  return inX && inY ? id : null;
};

const hitPopupBlock = (clientX: number, clientY: number): string | null =>
  popupHitUuid(popupActiveUuid.value, clientX, clientY) ??
  popupHitUuid(popupBlockUuid.value, clientX, clientY);

// 命中优先级：设置栏 → 缩放手柄 → popup → 拖拽栏/缝隙 → 块本体；先走 O(1) closest，空白处才几何命中
const resolvePointerHit = (e: MouseEvent): string | null => {
  const target = e.target as HTMLElement;
  const directId = target.closest<HTMLElement>(
    '.side-settings, .handle, .drag-handle, .drag-wrapper',
  )?.dataset.uuid;
  if (directId) return directId;
  return (
    hitSettingsBar(e.clientX, e.clientY) ??
    hitResizeHandle(e.clientX, e.clientY) ??
    hitPopupBlock(e.clientX, e.clientY) ??
    hitHandle(e.clientX, e.clientY)
  );
};

// 按鼠标到各选中块矩形的最小距离取最近者（仅空白命中时调用）
const nearestSelectedUuid = (clientX: number, clientY: number): string | null => {
  // 预览开启时高频触发，所以无选中块时短路
  if (state.selectedIds.size === 0) return null;
  if (!viewRect.value) return null;
  const rectOf = screenRectFactory();
  let bestId: string | null = null;
  let bestDist = Infinity;
  state.items.forEach((item) => {
    if (!state.selectedIds.has(item.uuid)) return;
    const l = layoutOf(item);
    const rect = rectOf(l.x, l.y, l.w, l.h);
    if (!rect) return;
    const dx = Math.max(rect.left - clientX, 0, clientX - rect.right);
    const dy = Math.max(rect.top - clientY, 0, clientY - rect.bottom);
    const dist = Math.hypot(dx, dy);
    if (dist < bestDist) {
      bestDist = dist;
      bestId = item.uuid;
    }
  });
  return bestId;
};

// 选中只由点击/框选决定，悬停仅切换浮层归属
const hoveredUuid = ref<string | null>(null);
const outlineOwnerId = computed(() =>
  customDrag.active ? customDrag.sourceUuid : hoveredUuid.value,
);

// 逐块 v-if 每帧为全部块求值会掉帧，所以先算出小集合再渲染
const floatingOwnerId = computed(() => {
  if (!isEditMode.value) return null;
  const id = customDrag.active ? customDrag.sourceUuid : hoveredUuid.value;
  return id && state.selectedIds.has(id) ? id : null;
});
const floatingOwnerItem = computed(
  () => state.items.find((it) => it.uuid === floatingOwnerId.value) ?? null,
);
// popup 弹出时块顶部手柄隐藏，拖拽栏一并隐藏以免争位
const floatingHandleItem = computed(() => {
  const item = floatingOwnerItem.value;
  return item && popupBlockUuid.value !== item.uuid ? item : null;
});
// 设置栏是否出现由块组件自身是否提供设置插槽决定
const sideSettingsItem = computed(() => floatingOwnerItem.value);
const selectedOutlineItems = computed(() =>
  isEditMode.value ? state.items.filter((it) => state.selectedIds.has(it.uuid)) : [],
);

// 描边环外扩 OUTLINE_PX，外圆角须同步变大才不露块自身的尖角
const OUTLINE_RADIUS = OUTLINE_PX + ROUNDED;
// 遮罩边界须比轮廓外扩一圈，避免抗锯齿边被裁
const OUTLINE_MASK_PAD = 8;

interface OutlineBand {
  uuid: string;
  outer: Rect;
  inner: Rect;
}

const outlineBandOf = (item: CanvasItem): OutlineBand => {
  const l = layoutOf(item);
  const expand = roundToPx(OUTLINE_PX);
  const x = roundToPx(l.x);
  const y = roundToPx(l.y);
  const w = roundToPx(l.w);
  const h = roundToPx(l.h);
  return {
    uuid: item.uuid,
    outer: {
      x: x - expand,
      y: y - expand,
      w: w + expand * 2,
      h: h + expand * 2,
    },
    inner: { x, y, w, h },
  };
};

const outlineBoundsOf = (bands: OutlineBand[]): Rect => {
  const minX = Math.min(...bands.map((band) => band.outer.x));
  const minY = Math.min(...bands.map((band) => band.outer.y));
  const maxX = Math.max(...bands.map((band) => band.outer.x + band.outer.w));
  const maxY = Math.max(...bands.map((band) => band.outer.y + band.outer.h));
  return {
    x: minX - OUTLINE_MASK_PAD,
    y: minY - OUTLINE_MASK_PAD,
    w: maxX - minX + OUTLINE_MASK_PAD * 2,
    h: maxY - minY + OUTLINE_MASK_PAD * 2,
  };
};

// 多选的外扩环会在贴合边互相压住叠成粗线，所以并集轮廓只在单块时退化为普通环
const outlineBands = computed<OutlineBand[]>(() => {
  void layoutVersion.value;
  const items = selectedOutlineItems.value;
  return items.length > 1 ? items.map(outlineBandOf) : [];
});
const outlineBounds = computed(() =>
  outlineBands.value.length ? outlineBoundsOf(outlineBands.value) : { x: 0, y: 0, w: 0, h: 0 },
);
const outlineRingItems = computed(() =>
  outlineBands.value.length ? [] : selectedOutlineItems.value,
);
const outlineOwnerItem = computed(
  () => selectedOutlineItems.value.find((item) => item.uuid === outlineOwnerId.value) ?? null,
);
const outlineMaskId = `md-outline-mask-${useId()}`;

const onFloatingHandleDown = (item: CanvasItem, e: PointerEvent) => {
  startCustomDrag(item, e);
};

// 归属块必须是选中块，否则取最近选中块，避免鼠标扫过未选中块时拖拽栏全消失
const applyFloatingOwner = (hitId: string | null, clientX: number, clientY: number) => {
  const owner =
    hitId && state.selectedIds.has(hitId) ? hitId : nearestSelectedUuid(clientX, clientY);
  if (owner !== hoveredUuid.value) hoveredUuid.value = owner;
};

const isHoverOwnerLocked = (e: MouseEvent): boolean =>
  !isEditMode.value ||
  e.button !== 0 ||
  !!resizeSession ||
  selectionState.active ||
  panSession.active ||
  customDrag.active ||
  !!popupActiveUuid.value ||
  e.ctrlKey ||
  e.shiftKey ||
  e.altKey ||
  e.metaKey;

// 悬停只切换浮层归属
const updateHoverOwner = (e: MouseEvent) => {
  if (isHoverOwnerLocked(e)) return;
  applyFloatingOwner(resolvePointerHit(e), e.clientX, e.clientY);
};
// #endregion 弹层与命中测试

// #region 框选收尾与点击
const finishSelection = () => {
  if (!selectionState.active) return;
  selectionState.active = false;
  stopAutoPan();
  const rect = selectionBox.value;
  if (rect) {
    const matchedIds = state.items
      .filter((item) => isRectIntersectingItem(rect, item))
      .map((item) => item.uuid);
    if (selectionState.extend) {
      const next = new Set(state.selectedIds);
      matchedIds.forEach((id) => next.add(id));
      state.selectedIds = next;
    } else {
      state.selectedIds = new Set(matchedIds);
    }
  } else if (!selectionState.extend) {
    state.selectedIds = new Set();
  }
  selectionState.justFinishedSelection = true;
  selectionBox.value = null;
};

// 浏览器已原生聚焦可编辑内容，所以仅块内非交互区域补聚焦，且焦点已在本块内时不重设
const FOCUS_SKIP_SELECTOR =
  'button, a, input, select, textarea, [contenteditable="true"], [role="button"], .v-btn, .v-menu, .v-overlay, .block-handle-positioner';

const focusBlockOnClick = (id: string, target: HTMLElement) => {
  const wrapper = document.querySelector<HTMLElement>(`.drag-wrapper[data-uuid="${id}"]`);
  if (!wrapper || wrapper.contains(document.activeElement)) return;
  if (target.closest(FOCUS_SKIP_SELECTOR)) return;
  focusBlockContent(id);
};

const handleCanvasClick = (e: MouseEvent) => {
  const pressedInTextEditor = pressInTextEditor;
  pressInTextEditor = false;
  const target = e.target as HTMLElement;
  if (selectionState.justFinishedSelection || dragJustFinished) {
    selectionState.justFinishedSelection = false;
    dragJustFinished = false;
    return;
  }
  if (target.closest('.handle, .drag-handle, .side-settings, .snap-paperclip, .toolbar')) return;
  const id = target.closest<HTMLElement>('.drag-wrapper')?.dataset.uuid;
  if (id && state.items.some((item) => item.uuid === id)) {
    if (!isEditMode.value) return;
    selectOnClick(id, e);
    bringToTop(id);
    // 点击时鼠标不再移动、悬停归属不会自行更新，所以选中后立即把归属指到该块（未被选中时回落为最近选中块）
    applyFloatingOwner(id, e.clientX, e.clientY);
    focusBlockOnClick(id, target);
    return;
  }
  // 拖选文本拖到块外松手会走到这里，清块选中会连带折叠文本选区并失焦，所以保留
  if (pressedInTextEditor) return;
  state.selectedIds = new Set();
};

// 选中由 click 统一处理，所以 focusin 只提升层级
const handleCanvasFocusin = (e: FocusEvent) => {
  const wrapper = (e.target as HTMLElement).closest<HTMLElement>('.drag-wrapper');
  const id = wrapper?.dataset.uuid;
  if (!id || !isEditMode.value) return;
  if (!state.items.some((item) => item.uuid === id)) return;
  bringToTop(id);
};
// #endregion 框选收尾与点击

// #region 数据同步与布局刷新
// 富文本正文等只在 flushConfig / saveConfig 时回写，保存与复制取用时都得先拉一次
const flushedConfigOf = (item: CanvasItem): WidgetConfig => {
  const inst = componentRefs.value[item.uuid];
  const saved = inst?.flushConfig?.() ?? inst?.saveConfig?.();
  return saved ? ({ ...item.config, ...saved } as WidgetConfig) : item.config;
};

const syncComponentData = () => {
  state.items.forEach((item) => {
    // 虚拟化实例是占位重建的，其内部状态（如富文本空 doc）不可信；config 已在 virtualizeBlock 落库
    if (isVirtualized(item.uuid)) return;
    const config = flushedConfigOf(item);
    if (config !== item.config) item.config = config;
  });
};

const ARRANGE_GAP = 16;
const ARRANGE_TOP = 16;
const ARRANGE_LEFT = 16;

const updateCanvasWidth = () => {
  const container = canvasContainerRef.value ?? canvasRef.value;
  if (container) {
    canvasWidth.value = container.clientWidth;
  }
};

const refreshLayout = () => {
  updateCanvasWidth();
};

// 块删除后其曲别针链接失效，随 items 变化自动清理
watch(
  () => state.items.map((it) => it.uuid),
  (ids, previousIds) => {
    const previousIdSet = new Set(previousIds);
    const addedItems = state.items.filter((item) => !previousIdSet.has(item.uuid));
    const idSet = new Set(ids);
    linkedPairs.value = new Set(
      Array.from(linkedPairs.value).filter((k) => k.split('|').every((id) => idSet.has(id))),
    );
    // 块删除后其滚动记录也失效，所以一并清理
    Array.from(virtualScrolls.keys()).forEach((id) => {
      if (!idSet.has(id)) virtualScrolls.delete(id);
    });
    reconcileVirtualBlocks(addedItems);
  },
);

// 编辑器嵌在块内拿不到画布选中态，所以选中集变化时派发全局事件
watch(
  () => [...state.selectedIds].sort().join(','),
  () =>
    window.dispatchEvent(
      new CustomEvent('Mindrizzle:block-selection', {
        detail: { uuids: [...state.selectedIds] },
      }),
    ),
);

const onResize = () => {
  refreshViewRect();
  refreshLayout();
  invalidateCanvasScaleCache();
  recomputeMasks();
  scheduleVirtualReconcile();
  // 容器尺寸变了，预览方向提示要按新描边重算
  scheduleAddPreviewFrame();
};

// 路由切换的滑动过渡期间容器带 transform，量到的 viewRect 偏移是错的，过渡结束必须重测
const onTransformTransitionEnd = (event: TransitionEvent) => {
  if (event.propertyName !== 'transform') return;
  const target = event.target;
  if (!(target instanceof Element) || !target.contains(canvasContainerRef.value)) return;
  refreshViewRect();
};
// #endregion 数据同步与布局刷新

// #region 自动布局与添加
// 未排的块按视口宽度从左到右排列在已排块下方
const autoArrangeDesktop = () => {
  const pending = state.items.filter((it) => !it.arranged);
  if (pending.length === 0) return;
  let cursorY = ARRANGE_TOP;
  state.items.forEach((it) => {
    if (it.arranged) cursorY = Math.max(cursorY, it.layout.y + it.layout.h);
  });
  const maxX = Math.max(canvasWidth.value / zoom.value, ARRANGE_LEFT * 2);
  let cursorX = ARRANGE_LEFT;
  let rowH = 0;
  pending
    .sort((a, b) => a.layout.y - b.layout.y)
    .forEach((it) => {
      const d = it.layout;
      if (cursorX + d.w > maxX - ARRANGE_LEFT) {
        cursorX = ARRANGE_LEFT;
        cursorY += rowH + ARRANGE_GAP;
        rowH = 0;
      }
      d.x = cursorX;
      d.y = Math.round(cursorY);
      cursorX += d.w + ARRANGE_GAP;
      rowH = Math.max(rowH, d.h);
      it.arranged = true;
    });
};

const autoArrange = () => {
  autoArrangeDesktop();
  // 排列只写 layout（非响应式），所以须显式刷新
  markLayoutDirty();
};

let freeSpotCache: { key: string; spot: Point } | null = null;

// 取各已放块底部作候选顶边、视口内从左到右找空位
const freeSpotFor = (w: number, h: number): { x: number; y: number } => {
  const cacheKey = `${w}:${h}:${state.items.length}:${layoutVersion.value}:${canvasWidth.value}:${zoom.value}:${pan.x}:${pan.y}:${origin.x}:${origin.y}`;
  if (freeSpotCache?.key === cacheKey) return freeSpotCache.spot;
  const placed = state.items.map((it) => layoutOf(it));
  // canvasWidth 是像素，所以换算 content 宽度需除 zoom（否则换行边界错位）
  const vx = Math.round(-(origin.x + pan.x) / zoom.value);
  const vy = Math.round(-(origin.y + pan.y) / zoom.value);
  const viewW = Math.max(canvasWidth.value / zoom.value, ARRANGE_LEFT * 2);
  // vx 随 panToBlock 漂移会让连续添加的块逐次左偏，所以 x 起点对齐既有块最左 x
  const leftBase = placed.length ? Math.min(...placed.map((p) => p.x)) : vx + ARRANGE_LEFT;
  // 有块时只取各块底部贴底，无块时用视口顶
  const candidateYs = placed.length
    ? placed.map((p) => p.y + p.h + ARRANGE_GAP).sort((a, b) => a - b)
    : [vy + ARRANGE_TOP];
  for (const cy of candidateYs) {
    let cursorX = leftBase;
    while (cursorX + w <= leftBase + viewW - ARRANGE_LEFT) {
      const overlap = placed.some(
        (p) => cursorX < p.x + p.w && cursorX + w > p.x && cy < p.y + p.h && cy + h > p.y,
      );
      if (!overlap) {
        const spot = { x: Math.round(cursorX), y: Math.round(cy) };
        freeSpotCache = { key: cacheKey, spot };
        return spot;
      }
      cursorX += w + ARRANGE_GAP;
    }
  }
  const maxBottom = state.items.reduce((m, it) => Math.max(m, layoutOf(it).y + layoutOf(it).h), vy);
  const spot = { x: leftBase, y: Math.round(maxBottom + ARRANGE_GAP) };
  freeSpotCache = { key: cacheKey, spot };
  return spot;
};

// 让块中心落在视口中心：按 屏幕 = 坐标*zoom + origin + pan 反解 pan
const panToBlock = (id: string) => {
  const item = state.items.find((it) => it.uuid === id);
  if (!item) return;
  const layout = layoutOf(item);
  const cont = canvasContainerRef.value;
  const vw = cont?.clientWidth ?? window.innerWidth;
  const vh = cont?.clientHeight ?? window.innerHeight;
  const cx = (layout.x + layout.w / 2) * zoom.value;
  const cy = (layout.y + layout.h / 2) * zoom.value;
  pan.x = Math.round(vw / 2 - origin.x - cx);
  pan.y = Math.round(vh / 2 - origin.y - cy);
};

// 新增块在屏幕内不动摄像机，在屏幕外才移动视角
const isRectVisibleInViewport = (rect: Rect): boolean => {
  const cont = canvasContainerRef.value;
  if (!cont) return true;
  const cr = cont.getBoundingClientRect();
  const tl = contentToScreen(canvasTransform(), cr, rect.x, rect.y);
  const br = contentToScreen(canvasTransform(), cr, rect.x + rect.w, rect.y + rect.h);
  return tl.x < cr.right && br.x > cr.left && tl.y < cr.bottom && br.y > cr.top;
};

// 每帧 O(N) 检测重叠开销大，所以用块群包围盒粗筛
const itemsBounds = computed(() => {
  // layout 已非响应式，所以显式订阅版本号
  void layoutVersion.value;
  if (state.items.length === 0) return null;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  state.items.forEach((it) => {
    const l = layoutOf(it);
    if (l.x < minX) minX = l.x;
    if (l.y < minY) minY = l.y;
    if (l.x + l.w > maxX) maxX = l.x + l.w;
    if (l.y + l.h > maxY) maxY = l.y + l.h;
  });
  return { minX, minY, maxX, maxY };
});

// 鼠标处不重叠用鼠标处、重叠则自动排列；添加与预览共用
const resolveAddSpot = (
  key: CanvasItem['component'],
  at?: { x: number; y: number },
): { spot: { x: number; y: number } } => {
  const meta = componentMetaOf(key);
  if (!meta) return { spot: { x: 0, y: 0 } };
  if (!at) return { spot: freeSpotFor(meta.defaultSize.w, meta.defaultSize.h) };
  const { w, h } = meta.defaultSize;
  const overlapsAt = (x: number, y: number) => {
    const b = itemsBounds.value;
    if (b && (x + w <= b.minX || x >= b.maxX || y + h <= b.minY || y >= b.maxY)) return false;
    return state.items.some((it) => {
      const l = layoutOf(it);
      return x < l.x + l.w && x + w > l.x && y < l.y + l.h && y + h > l.y;
    });
  };
  const spot = { x: roundToPx(at.x), y: roundToPx(at.y) };
  return overlapsAt(spot.x, spot.y) ? { spot: freeSpotFor(w, h) } : { spot };
};

const addComponent = (
  key: CanvasItem['component'],
  at?: { x: number; y: number },
  config?: WidgetConfig,
  // 插入块抽出时沿用原 uuid，组件数据目录直接复用，不用等异步复制
  preferredUuid?: string,
): string | null => {
  if (isAnnotationMode.value) return null;
  const meta = componentMetaOf(key);
  if (!meta) return null;
  const uuid =
    preferredUuid && !state.items.some((item) => item.uuid === preferredUuid)
      ? preferredUuid
      : generateBlockUuid();
  const { spot } = resolveAddSpot(key, at);
  const { x, y } = spot;
  // 块对象须保持原始对象（拖拽逐帧写 layout 不该触发重渲染），所以 markRaw
  const newItem: CanvasItem = markRaw({
    uuid,
    component: key,
    config: config ?? meta.defaultConfig(),
    layout: { x, y, ...meta.defaultSize },
    arranged: true,
  });
  state.items.push(newItem);
  if (!isRectVisibleInViewport(layoutOf(newItem))) panToBlock(newItem.uuid);
  recomputeMasks();
  return uuid;
};
// #endregion 自动布局与添加

// #region 插入组件拖出成块
// 节点名 → 块注册项由注册表声明，画布不感知具体组件类型
const extractMetaOf = (nodeName: string) => embeddedBlockOf(nodeName);

// 仅编辑态且落点在画布内才新增块，经 detail.accepted 同步回填结果
type ExtractDetail = {
  componentName: string;
  props: Record<string, any>;
  // 嵌入节点的组件数据目录，拖出成块后要把文件搬过去
  uuid?: string;
  clientX: number;
  clientY: number;
  accepted: boolean;
};
const onExtractComponent = (event: Event) => {
  const detail = (event as CustomEvent<ExtractDetail>).detail;
  const meta = detail ? extractMetaOf(detail.componentName) : undefined;
  const extract = meta?.embed;
  const rect = canvasContainerRef.value?.getBoundingClientRect();
  if (!meta || !extract || !rect || !isEditMode.value) return;
  const isInside =
    detail.clientX >= rect.left &&
    detail.clientX <= rect.right &&
    detail.clientY >= rect.top &&
    detail.clientY <= rect.bottom;
  if (!isInside) return;
  const id = addComponent(
    meta.key,
    screenToContent(canvasTransform(), rect, detail.clientX, detail.clientY),
    extract.fromProps(detail.props),
    detail.uuid,
  );
  if (!id) return;
  detail.accepted = true;
  // uuid 被占用（节点被复制过）或旧节点没有 uuid 时只能另起一个目录，这时才需要搬文件
  if (detail.uuid && detail.uuid !== id) {
    void copyComponentFiles(detail.uuid, id).catch((cause) => {
      if (isTauri()) void logError(`迁移组件数据失败：${getErrorMessage(cause)}`);
    });
  }
  // 抽出后新块置为选中以给反馈，并对随之补发的 click 置标记，避免被当"点击空白"清掉选中
  state.selectedIds = new Set([id]);
  dragJustFinished = true;
};
// #endregion 插入组件拖出成块

// #region 编辑器虚拟化
// ProseMirror 实例带着插件 state、ResizeObserver 与逐块 window 捕获监听，所以视口外的块销毁实例、只留静态快照
const VIRTUAL_SAFETY_MARGIN = 200;
const VIRTUAL_IDLE_TIMEOUT_MS = 80;
const VIRTUAL_SCAN_LIMIT = 48;
const VIRTUAL_MIN_IDLE_MS = 1;

// 快照表既是"已虚拟化"的标记也是占位内容：从未渲染过的块存空串，回视口时按 config 重建
const virtualSnapshots = shallowRef<Record<string, string>>({});
const isVirtualized = (id: string): boolean => virtualSnapshots.value[id] !== undefined;

interface ScrollRecord {
  selector: string;
  index: number;
  top: number;
  left: number;
}
// 块内滚动量随实例一起销毁，所以画布侧留一份：快照克隆与重建后的实例都要还原
const virtualScrolls = new Map<string, ScrollRecord[]>();

const virtualMarginOf = (viewport: NonNullable<typeof viewRect.value>, isMounted: boolean) => {
  const width = viewport.right - viewport.left;
  const height = viewport.bottom - viewport.top;
  const margin = VIRTUAL_SAFETY_MARGIN * (isMounted ? 2 : 1);
  return {
    x: width + margin,
    y: height + margin,
  };
};

// 判定纯走换算公式（不读 DOM 矩形），否则每帧要为 N 个块触发强制布局
const isBlockNearViewport = (item: CanvasItem, isMounted: boolean): boolean => {
  const viewport = viewRect.value;
  if (!viewport) return true;
  const layout = layoutOf(item);
  const topLeft = contentToScreen(canvasTransform(), viewport, layout.x, layout.y);
  const bottomRight = contentToScreen(
    canvasTransform(),
    viewport,
    layout.x + layout.w,
    layout.y + layout.h,
  );
  const margin = virtualMarginOf(viewport, isMounted);
  return (
    topLeft.x < viewport.right + margin.x &&
    bottomRight.x > viewport.left - margin.x &&
    topLeft.y < viewport.bottom + margin.y &&
    bottomRight.y > viewport.top - margin.y
  );
};

// 焦点在块内时销毁实例会丢光标与未提交输入，所以按 activeElement 反查（整轮只查一次）
const focusedUuid = (): string | null =>
  (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.drag-wrapper')?.dataset
    .uuid ?? null;

// 选中/拖拽/resize/popup/联结落点都依赖活实例，所以在可见性之外额外固定
const isBlockPinned = (item: CanvasItem): boolean =>
  state.selectedIds.has(item.uuid) ||
  customDrag.draggingUuids.has(item.uuid) ||
  resizeSession?.uuid === item.uuid ||
  popupBlockUuid.value === item.uuid ||
  popupActiveUuid.value === item.uuid ||
  richTextDropTargetId.value === item.uuid;

// 克隆里残留的 contenteditable/tabindex 会让快照仍可聚焦与输入，所以要剔除
const sanitizeSnapshot = (html: string): string => {
  const holder = document.createElement('template');
  holder.innerHTML = html;
  holder.content.querySelectorAll('[contenteditable], [tabindex]').forEach((el) => {
    el.removeAttribute('contenteditable');
    el.removeAttribute('tabindex');
  });
  return holder.innerHTML;
};

// 可滚动层的类名在两种组件里都稳定（.editor-scroll / .edit-layer / .highlight-layer），所以按类名 + 序号定位
const scrollRecordsOf = (root: HTMLElement): ScrollRecord[] => {
  const records: ScrollRecord[] = [];
  Array.from(root.querySelectorAll<HTMLElement>('*')).forEach((el) => {
    if (el.scrollTop <= 0 && el.scrollLeft <= 0) return;
    const selector = Array.from(el.classList)
      .map((name) => `.${name}`)
      .join('');
    if (!selector) return;
    const peers = Array.from(root.querySelectorAll<HTMLElement>(selector));
    records.push({
      selector,
      index: peers.indexOf(el),
      top: el.scrollTop,
      left: el.scrollLeft,
    });
  });
  return records;
};

// 销毁前必须先把内容与视觉搬走——实例一去，doc 与 DOM 都取不到
const virtualizeBlock = (item: CanvasItem): string => {
  const root = canvasRef.value?.querySelector<HTMLElement>(
    `.drag-wrapper[data-uuid="${item.uuid}"] .inner-component`,
  );
  if (!root) return '';
  const inst = componentRefs.value[item.uuid];
  const config = inst?.flushConfig?.() ?? inst?.saveConfig?.();
  if (config) item.config = { ...item.config, ...config } as WidgetConfig;
  const records = scrollRecordsOf(root);
  if (records.length) virtualScrolls.set(item.uuid, records);
  // 自绘块（canvas/WebGL）的 DOM 克隆是空白，快照内容由块自己给出；空串表示走 DOM 克隆
  const custom = inst?.snapshotHtml?.();
  return sanitizeSnapshot(custom ? custom : root.outerHTML);
};

const applyScrollRecords = (root: HTMLElement | null, records: ScrollRecord[]): void => {
  if (!root) return;
  records.forEach((record) => {
    const target = root.querySelectorAll<HTMLElement>(record.selector)[record.index];
    if (!target) return;
    target.scrollTop = record.top;
    target.scrollLeft = record.left;
  });
};

// 快照克隆与重建后的实例同为 .inner-component，所以还原入口只需块 uuid
const applyBlockScrolls = (id: string): void => {
  const records = virtualScrolls.get(id);
  if (!records) return;
  const root =
    canvasRef.value?.querySelector<HTMLElement>(
      `.drag-wrapper[data-uuid="${id}"] .inner-component`,
    ) ?? null;
  applyScrollRecords(root, records);
};

// 克隆内容与代码块（异步组件）都可能晚一帧才撑开滚动区，所以 tick 后再补一帧
const restoreScrollsSoon = (ids: string[]): void => {
  nextTick(() => ids.forEach(applyBlockScrolls));
  requestAnimationFrame(() => ids.forEach(applyBlockScrolls));
};

// 导出期间必须保住全部活实例，补一次虚拟化就会把未渲染完的 Mermaid 换成源码快照
let isCapturingExport = false;

type VirtualAction = 'mount' | 'release';

interface VirtualTask {
  id: string;
  item: CanvasItem;
  action: VirtualAction;
}

const virtualTaskOf = (item: CanvasItem, focusedId: string | null): VirtualTask | null => {
  const isMounted = !isVirtualized(item.uuid);
  const isRequired =
    focusedId === item.uuid || isBlockPinned(item) || isBlockNearViewport(item, isMounted);
  if (isRequired) return isMounted ? null : { id: item.uuid, item, action: 'mount' };
  if (isMounted) return { id: item.uuid, item, action: 'release' };
  return null;
};

const applyVirtualTask = (task: VirtualTask, focusedId: string | null): boolean => {
  const isMounted = !isVirtualized(task.id);
  if (task.action === 'mount') {
    if (
      isMounted ||
      (focusedId !== task.id && !isBlockPinned(task.item) && !isBlockNearViewport(task.item, false))
    )
      return false;
    delete virtualSnapshots.value[task.id];
  } else {
    if (
      !isMounted ||
      focusedId === task.id ||
      isBlockPinned(task.item) ||
      isBlockNearViewport(task.item, true)
    )
      return false;
    try {
      virtualSnapshots.value[task.id] = virtualizeBlock(task.item);
    } catch (cause) {
      if (isTauri()) void logError(`虚拟化块失败（${task.id}）：${getErrorMessage(cause)}`);
      return false;
    }
  }
  triggerRef(virtualSnapshots);
  restoreScrollsSoon([task.id]);
  return true;
};

const seedVirtualPlaceholders = (items: CanvasItem[], includeMounted: boolean) => {
  if (isPanning.value || panRafId !== 0) return;
  let changed = false;
  for (const item of items) {
    if (
      isVirtualized(item.uuid) ||
      (!includeMounted && componentRefs.value[item.uuid]) ||
      isBlockPinned(item) ||
      isBlockNearViewport(item, false)
    )
      continue;
    virtualSnapshots.value[item.uuid] = '';
    changed = true;
  }
  if (changed) triggerRef(virtualSnapshots);
};

interface VirtualIdleDeadline {
  didTimeout: boolean;
  timeRemaining: () => number;
}

let virtualItems: CanvasItem[] = [];
let virtualCursor = 0;
let virtualPassActive = false;
let virtualPassPending = false;
let virtualIdleId: number | null = null;
let virtualRafId = 0;

const scheduleVirtualSlice = () => {
  if (virtualIdleId !== null || virtualRafId) return;
  if (typeof window.requestIdleCallback === 'function') {
    virtualIdleId = window.requestIdleCallback(runVirtualReconcileSlice, {
      timeout: VIRTUAL_IDLE_TIMEOUT_MS,
    });
    return;
  }
  virtualRafId = requestAnimationFrame(() =>
    runVirtualReconcileSlice({
      didTimeout: true,
      timeRemaining: () => VIRTUAL_MIN_IDLE_MS,
    }),
  );
};

const startVirtualPass = () => {
  virtualItems = state.items;
  virtualCursor = 0;
  virtualPassPending = false;
  virtualPassActive = true;
  scheduleVirtualSlice();
};

const finishVirtualPass = () => {
  virtualPassActive = false;
  virtualItems = [];
  if (virtualPassPending) {
    startVirtualPass();
  }
};

function runVirtualReconcileSlice(deadline: VirtualIdleDeadline) {
  virtualIdleId = null;
  virtualRafId = 0;
  if (isCapturingExport) {
    virtualPassActive = false;
    return;
  }
  const isPanMoving = isPanning.value || panRafId !== 0;
  if (isPanMoving) {
    virtualPassActive = false;
    virtualItems = [];
    virtualPassPending = false;
    return;
  }
  const focusedId = focusedUuid();
  let scanned = 0;
  while (
    virtualCursor < virtualItems.length &&
    scanned < VIRTUAL_SCAN_LIMIT &&
    (deadline.didTimeout || deadline.timeRemaining() > VIRTUAL_MIN_IDLE_MS)
  ) {
    const item = virtualItems[virtualCursor++];
    scanned += 1;
    const task = virtualTaskOf(item, focusedId);
    if (!task || !applyVirtualTask(task, focusedId)) continue;
    scheduleVirtualSlice();
    return;
  }
  if (virtualCursor < virtualItems.length) {
    scheduleVirtualSlice();
    return;
  }
  finishVirtualPass();
}

const reconcileVirtualBlocks = (
  itemsToSeed: CanvasItem[] = state.items,
  includeMounted = false,
) => {
  if (isCapturingExport) return;
  seedVirtualPlaceholders(itemsToSeed, includeMounted);
  startVirtualPass();
};

const scheduleVirtualReconcile = () => {
  if (isCapturingExport) return;
  if (virtualPassActive) {
    virtualPassPending = true;
    return;
  }
  startVirtualPass();
};
// #endregion 编辑器虚拟化

// #region 保存与加载
const save = () => {
  syncComponentData();
  // 块坐标需保持小值防溢出，所以以块群包围盒中心为新原点保存相对坐标
  const absOf = (r: Rect) => ({
    x: r.x + origin.x + pan.x,
    y: r.y + origin.y + pan.y,
  });
  let cx = 0,
    cy = 0;
  if (state.items.length) {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    state.items.forEach((it) => {
      const a = absOf(it.layout);
      if (a.x < minX) minX = a.x;
      if (a.y < minY) minY = a.y;
      if (a.x > maxX) maxX = a.x;
      if (a.y > maxY) maxY = a.y;
    });
    cx = Math.round((minX + maxX) / 2);
    cy = Math.round((minY + maxY) / 2);
  }
  const toSaveRect = (r: Rect) => ({
    x: Math.round(r.x + origin.x + pan.x - cx),
    y: Math.round(r.y + origin.y + pan.y - cy),
    w: Math.round(r.w),
    h: Math.round(r.h),
  });
  const serializable = state.items.map((it) => ({
    uuid: it.uuid,
    component: it.component,
    config: it.config,
    layout: toSaveRect(it.layout),
    arranged: it.arranged,
  }));
  return JSON.stringify({
    origin: { x: cx, y: cy },
    items: serializable,
    links: Array.from(linkedPairs.value),
    annotations: serializeAnnotations(origin.x + pan.x - cx, origin.y + pan.y - cy),
  });
};

// 对缺失字段兜底
const normalizeLoadedItem = (it: any): CanvasItem => {
  const component: CanvasItem['component'] = blockDefinitionOf(it.component as string)
    ? (it.component as string)
    : DEFAULT_COMPONENT_KEY;
  const layout: Rect = {
    x: 0,
    y: 0,
    w: 400,
    h: 300,
    ...(it.layout ?? {}),
  };
  // 坐标异常会使块丢失，所以一律归 0
  layout.x = typeof layout.x === 'number' ? layout.x : 0;
  layout.y = typeof layout.y === 'number' ? layout.y : 0;
  const arranged = it.arranged !== false;
  // 块对象须保持原始对象（拖拽逐帧写 layout 不该触发重渲染），所以 markRaw
  return markRaw({
    uuid: typeof it.uuid === 'string' && it.uuid ? it.uuid : generateBlockUuid(),
    component,
    config: (it.config ?? componentMetaOf(component)?.defaultConfig() ?? {}) as WidgetConfig,
    layout,
    arranged,
  });
};

const resetDocumentState = () => {
  abortSessions();
  if (panRafId) {
    cancelAnimationFrame(panRafId);
    panRafId = 0;
  }
  if (customDragRafId) {
    cancelAnimationFrame(customDragRafId);
    customDragRafId = 0;
  }
  if (previewTransitionRafId) {
    cancelAnimationFrame(previewTransitionRafId);
    previewTransitionRafId = 0;
    previewPositionedElement = null;
  }
  if (geometryRafId) {
    cancelAnimationFrame(geometryRafId);
    geometryRafId = 0;
  }
  cancelPreviewFrame();
  if (virtualIdleId !== null && typeof window.cancelIdleCallback === 'function') {
    window.cancelIdleCallback(virtualIdleId);
  }
  virtualIdleId = null;
  if (virtualRafId) cancelAnimationFrame(virtualRafId);
  virtualRafId = 0;
  virtualPassActive = false;
  virtualPassPending = false;
  documentEpoch.value++;
  virtualItems = [];
  virtualCursor = 0;
  state.items = [];
  state.selectedIds = new Set();
  Object.keys(zMap).forEach((id) => delete zMap[id]);
  zCounter = 0;
  componentRefs.value = {};
  edgeMasksMap.value = {};
  cornerHitsMap.value = {};
  setPaperclipCandidates([]);
  linkedPairs.value = new Set();
  annotations.value = [];
  selectedAnnotationId.value = null;
  isAnnotationMode.value = false;
  annotationTool.value = 'pen';
  annotationColor.value = DEFAULT_ANNOTATION_COLOR;
  annotationStrokeWidth.value = 2;
  annotationSpeedEnabled.value = true;
  isEditMode.value = true;
  isResizing.value = false;
  resizeSession = null;
  dragJustFinished = false;
  hoveredUuid.value = null;
  popupBlockUuid.value = null;
  popupActiveUuid.value = null;
  popupTopOpen.value = false;
  nearClipKey.value = null;
  richTextDropTargetId.value = null;
  setRichTextDrop(null);
  isPanning.value = false;
  panSession.active = false;
  selectionState.active = false;
  selectionState.extend = false;
  selectionState.justFinishedSelection = false;
  selectionBox.value = null;
  pan.x = 0;
  pan.y = 0;
  origin.x = 0;
  origin.y = 0;
  if (zoom.value !== 1) {
    suppressZoomAnchor = true;
    zoom.value = 1;
  }
  virtualSnapshots.value = {};
  virtualScrolls.clear();
  resetCanvasScroll();
  hideAddPreview();
  invalidateCanvasScaleCache();
  document.body.classList.remove('block-handle-dragging', 'canvas-panning');
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
  layoutVersion.value++;
};

const load = async (raw: string) => {
  resetDocumentState();
  if (!raw) return;
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return; // 忽略，数据损坏不影响主流程
  }
  if (Array.isArray(parsed)) {
    state.items = parsed.map(normalizeLoadedItem);
    origin.x = 0;
    origin.y = 0;
  } else if (parsed && Array.isArray(parsed.items)) {
    state.items = parsed.items.map(normalizeLoadedItem);
    origin.x = typeof parsed.origin?.x === 'number' ? parsed.origin.x : 0;
    origin.y = typeof parsed.origin?.y === 'number' ? parsed.origin.y : 0;
  } else {
    return;
  }
  // 保存坐标相对 origin 归一化，加载后归零平移、从原点查看内容
  pan.x = 0;
  pan.y = 0;
  // 旧文档的快照全部失效，且要在首次渲染前定好虚拟集（否则 N 块先建实例再逐个销毁）
  virtualSnapshots.value = {};
  virtualScrolls.clear();
  reconcileVirtualBlocks(state.items, true);
  // 曲别针链接随文档持久化（watcher 会过滤失效链接）
  linkedPairs.value = new Set(
    Array.isArray(parsed.links) ? parsed.links.filter((k: unknown) => typeof k === 'string') : [],
  );
  annotations.value = normalizeAnnotations(
    parsed.annotations,
    new Set(state.items.map((item) => item.uuid)),
  );
  clearAnnotationSelection();
  await nextTick();
  await nextTick();
  autoArrange();
  // 排列改了 layout，所以要按落定后的位置再定一次虚拟集（首次渲染那次用的是文件里的旧坐标）
  reconcileVirtualBlocks([]);
  state.items.forEach((item) => {
    const inst = componentRefs.value[item.uuid];
    if (inst?.applyConfig) inst.applyConfig(item.config);
    else inst?.loadConfig?.(item.config);
  });
  recomputeMasks();
};
// #endregion 保存与加载

// #region 块复制与粘贴
const PASTE_OFFSET = 32;
const PASTE_MAX_ATTEMPTS = 24;

const copySelection = (): ClipboardSnapshot | null => {
  const selected = selectedBlockItems();
  if (!selected.length) return null;
  const ids = new Set(selected.map((item) => item.uuid));
  return {
    // config 只在复制瞬间取值，之后原块怎么改都不影响剪贴板
    blocks: selected.map((item) => ({
      uuid: item.uuid,
      component: item.component,
      config: JSON.parse(JSON.stringify(flushedConfigOf(item))),
      layout: { ...item.layout },
      arranged: item.arranged,
    })),
    links: Array.from(linkedPairs.value).filter((key) => key.split('|').every((id) => ids.has(id))),
  };
};

const clipboardCenterOf = (blocks: ClipboardBlock[]): Point => {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  blocks.forEach((block) => {
    const rect = block.layout;
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.w);
    maxY = Math.max(maxY, rect.y + rect.h);
  });
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
};

const isSameNote = (source: ClipboardSource): boolean => {
  const current = getCurrentNote();
  return (
    current.fileName === source.fileName &&
    (current.dir ?? '') === (source.dir ?? '') &&
    (current.filePath ?? '') === (source.filePath ?? '')
  );
};

const viewportCenterInContent = (): Point | null => {
  const rect = canvasContainerRef.value?.getBoundingClientRect();
  if (!rect) return null;
  return screenToContent(
    canvasTransform(),
    rect,
    rect.left + rect.width / 2,
    rect.top + rect.height / 2,
  );
};

const overlapsAt = (rect: Rect): boolean =>
  state.items.some((item) => {
    const l = layoutOf(item);
    return (
      rect.x < l.x + l.w && rect.x + rect.w > l.x && rect.y < l.y + l.h && rect.y + rect.h > l.y
    );
  });

const groupOverlaps = (blocks: ClipboardBlock[], dx: number, dy: number): boolean =>
  blocks.some((block) => {
    const rect = block.layout;
    return overlapsAt({ x: rect.x + dx, y: rect.y + dy, w: rect.w, h: rect.h });
  });

// 同笔记沿原位置错开，跨笔记落到当前视口中心，否则可能粘到看不见的坐标
const resolvePasteOffset = (
  blocks: ClipboardBlock[],
  source: ClipboardSource,
): { dx: number; dy: number } => {
  const center = clipboardCenterOf(blocks);
  const target = isSameNote(source) ? center : (viewportCenterInContent() ?? center);
  let dx = Math.round(target.x - center.x);
  let dy = Math.round(target.y - center.y);
  for (let attempt = 0; attempt < PASTE_MAX_ATTEMPTS && groupOverlaps(blocks, dx, dy); attempt++) {
    dx += PASTE_OFFSET;
    dy += PASTE_OFFSET;
  }
  return { dx, dy };
};

const buildPastedItem = (
  block: ClipboardBlock,
  uuid: string,
  offset: { dx: number; dy: number },
): CanvasItem =>
  markRaw({
    uuid,
    component: block.component,
    config: JSON.parse(JSON.stringify(block.config)),
    layout: {
      x: block.layout.x + offset.dx,
      y: block.layout.y + offset.dy,
      w: block.layout.w,
      h: block.layout.h,
    },
    arranged: block.arranged,
  });

const linkPastedPairs = (links: string[], uuidMap: Map<string, string>): void => {
  links.forEach((key) => {
    const [first, second] = key.split('|');
    const nextFirst = uuidMap.get(first);
    const nextSecond = uuidMap.get(second);
    if (nextFirst && nextSecond) linkedPairs.value.add(pairKey(nextFirst, nextSecond));
  });
};

const copyPastedAssets = (
  blocks: ClipboardBlock[],
  uuidMap: Map<string, string>,
  source: ClipboardSource,
): void => {
  blocks.forEach((block) => {
    const uuid = uuidMap.get(block.uuid);
    if (!uuid) return;
    void copyComponentFiles(block.uuid, uuid, source).catch((cause: unknown) => {
      if (isTauri()) void logError(`粘贴组件数据失败：${getErrorMessage(cause)}`);
    });
  });
};

// 行内组件的 uuid 就是组件数据目录名，复制块时必须换新并搬目录，否则两块共用一份资产
const remapEmbedUuids = (value: unknown, uuidMap: Map<string, string>): void => {
  if (Array.isArray(value)) {
    value.forEach((entry) => remapEmbedUuids(entry, uuidMap));
    return;
  }
  if (!value || typeof value !== 'object') return;
  const node = value as { type?: unknown; attrs?: { uuid?: unknown } };
  const attrs = node.attrs;
  const uuid = attrs?.uuid;
  if (
    node.type === 'vueComponent' &&
    attrs &&
    typeof uuid === 'string' &&
    isValidComponentUuid(uuid)
  ) {
    attrs.uuid = claimMappedUuid(uuid, uuidMap);
  }
  Object.values(node).forEach((entry) => remapEmbedUuids(entry, uuidMap));
};

const copyEmbedAssets = (uuidMap: Map<string, string>, source: ClipboardSource): void => {
  uuidMap.forEach((target, origin) => {
    void copyComponentFiles(origin, target, source).catch((cause: unknown) => {
      if (isTauri()) void logError(`粘贴行内组件数据失败：${getErrorMessage(cause)}`);
    });
  });
};

const pasteBlocks = (entry: ClipboardEntry): void => {
  if (!isEditMode.value || !entry.blocks.length) return;
  const offset = resolvePasteOffset(entry.blocks, entry.source);
  const uuidMap = new Map<string, string>();
  const embedUuidMap = new Map<string, string>();
  const created: string[] = [];
  entry.blocks.forEach((block) => {
    const uuid = generateBlockUuid();
    uuidMap.set(block.uuid, uuid);
    created.push(uuid);
    const item = buildPastedItem(block, uuid, offset);
    remapEmbedUuids(item.config, embedUuidMap);
    state.items.push(item);
    bringToTop(uuid);
  });
  linkPastedPairs(entry.links, uuidMap);
  copyPastedAssets(entry.blocks, uuidMap, entry.source);
  copyEmbedAssets(embedUuidMap, entry.source);
  state.selectedIds = new Set(created);
  recomputeMasks();
};
// #endregion 块复制与粘贴

// #region 命令与生命周期
const batchToggleHeading = (level: 1 | 2 | 3 | 4 | 5 | 6) => {
  Array.from(state.selectedIds).forEach((id) => {
    componentRefs.value[id]?.commands?.toggleHeading?.({ level });
  });
};

const deleteSelected = () => {
  if (!isEditMode.value || state.selectedIds.size === 0) return;
  const ids = Array.from(state.selectedIds);
  state.items = state.items.filter((it) => !ids.includes(it.uuid));
  state.selectedIds = new Set();
  ids.forEach((id) => {
    delete componentRefs.value[id];
  });
  pruneAnnotationConnectors(new Set(ids));
  recomputeMasks(); // 删除块会改变贴合关系，刷新遮罩
};

// mouseup 丢失会让会话残留、守卫永久禁用，所以失焦/指针取消时统一重置
const abortSessions = () => {
  abortTouchGestures();
  if (customDrag.active) onCustomDragUp();
  if (selectionState.active) finishSelection();
  if (panSession.active) stopPan();
  leftButtonDown = false;
  pressInTextEditor = false;
  rightClickTextSelectionGesture = null;
};

onMounted(() => {
  refreshViewRect();
  nextTick(refreshLayout);
  scheduleVirtualReconcile();
  // 侧栏/路由布局会改容器宽而不触发 window resize，换算系数会失效，所以直接观测容器
  containerObserver = new ResizeObserver(() => {
    invalidateCanvasScaleCache();
    refreshViewRect();
    scheduleAddPreviewFrame();
  });
  if (canvasContainerRef.value) containerObserver.observe(canvasContainerRef.value);
  canvasContainerRef.value?.addEventListener('mousedown', handleCanvasMouseDownCapture, true);
  window.addEventListener('mousedown', onGlobalMouseDownCapture, true);
  window.addEventListener('mousedown', trackLeftButtonDown, true);
  window.addEventListener('pointerdown', onCanvasTouchPointerDown, true);
  window.addEventListener('pointermove', onCanvasTouchPointerMove, true);
  window.addEventListener('pointerup', onCanvasTouchPointerUp, true);
  window.addEventListener('mouseup', trackLeftButtonUp, true);
  window.addEventListener('mouseup', onRightClickTextSelectionMouseUp, true);
  window.addEventListener('resize', onResize);
  window.addEventListener('transitionend', onTransformTransitionEnd, true);
  // ProseMirror 会冒泡拦截 mousemove，所以监听用捕获阶段
  window.addEventListener('mousemove', updateSelection, true);
  window.addEventListener('mouseup', finishSelection);
  window.addEventListener('mousemove', updatePan, true);
  window.addEventListener('mouseup', stopPan);
  window.addEventListener('contextmenu', preventContextMenu);
  window.addEventListener('mousemove', updateMousePos, true);
  // 触屏拖动不派发 mousemove，autoPan 依赖 lastMouse 会永远读到旧值
  window.addEventListener('pointermove', updateMousePos, true);
  window.addEventListener('Mindrizzle:canvas-pan', onCanvasPanEvent);
  window.addEventListener('Mindrizzle:extract-component', onExtractComponent);
  window.addEventListener('Mindrizzle:block-popup', onBlockPopupChange);
  window.addEventListener('Mindrizzle:block-popup-top', onBlockPopupTopChange);
  window.addEventListener('Mindrizzle:block-handle-active', onBlockHandleActiveChange);
  window.addEventListener('blur', abortSessions);
  window.addEventListener('pointercancel', abortSessions);
});

onUnmounted(() => {
  abortTouchGestures();
  cancelPreviewFrame();
  if (previewTransitionRafId) cancelAnimationFrame(previewTransitionRafId);
  containerObserver?.disconnect();
  containerObserver = null;
  hoverPointerQuery.removeEventListener('change', syncHoverPointer);
  if (geometryRafId) cancelAnimationFrame(geometryRafId);
  if (virtualIdleId !== null && typeof window.cancelIdleCallback === 'function')
    window.cancelIdleCallback(virtualIdleId);
  virtualIdleId = null;
  if (virtualRafId) cancelAnimationFrame(virtualRafId);
  virtualPassActive = false;
  if (panRafId) cancelAnimationFrame(panRafId);
  canvasContainerRef.value?.removeEventListener('mousedown', handleCanvasMouseDownCapture, true);
  window.removeEventListener('mousedown', onGlobalMouseDownCapture, true);
  window.removeEventListener('mousedown', trackLeftButtonDown, true);
  window.removeEventListener('pointerdown', onCanvasTouchPointerDown, true);
  window.removeEventListener('pointermove', onCanvasTouchPointerMove, true);
  window.removeEventListener('pointerup', onCanvasTouchPointerUp, true);
  window.removeEventListener('mouseup', trackLeftButtonUp, true);
  window.removeEventListener('mouseup', onRightClickTextSelectionMouseUp, true);
  window.removeEventListener('resize', onResize);
  window.removeEventListener('transitionend', onTransformTransitionEnd, true);
  window.removeEventListener('mousemove', updateSelection, true);
  window.removeEventListener('mouseup', finishSelection);
  window.removeEventListener('mousemove', updatePan, true);
  window.removeEventListener('mouseup', stopPan);
  window.removeEventListener('contextmenu', preventContextMenu);
  window.removeEventListener('mousemove', updateMousePos, true);
  window.removeEventListener('pointermove', updateMousePos, true);
  window.removeEventListener('Mindrizzle:canvas-pan', onCanvasPanEvent);
  window.removeEventListener('Mindrizzle:extract-component', onExtractComponent);
  window.removeEventListener('Mindrizzle:block-popup', onBlockPopupChange);
  window.removeEventListener('Mindrizzle:block-popup-top', onBlockPopupTopChange);
  window.removeEventListener('Mindrizzle:block-handle-active', onBlockHandleActiveChange);
  window.removeEventListener('pointercancel', abortSessions);
});

// #region 导出快照
const EXPORT_SETTLE_MIN_MS = 260;
const EXPORT_SETTLE_MAX_MS = 8000;
// 图片走 IPC、Mermaid 异步出图，静默阈值从挂载起至少等这么久才不会抓到半成品
const EXPORT_MIN_WAIT_MS = 600;
const EXPORT_POLL_MS = 80;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const prepareMermaidPreview = (root: HTMLElement): void => {
  root.querySelectorAll<HTMLElement>('.mermaid-block').forEach((block) => {
    if (!block.querySelector('.mermaid-source')) return;
    const toggle = Array.from(block.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('预览图表'),
    );
    toggle?.click();
  });
};

const isMermaidReady = (root: HTMLElement): boolean =>
  Array.from(root.querySelectorAll('.mermaid-block')).every(
    (block) =>
      !!block.querySelector('.mermaid-preview svg') || !!block.querySelector('.mermaid-error'),
  );

// 图片与 Mermaid 都是异步落 DOM，静默一小段时间再抓快照才不会是空白
async function waitForExportStable(root: HTMLElement): Promise<void> {
  const startedAt = performance.now();
  const deadline = startedAt + EXPORT_SETTLE_MAX_MS;
  let lastMutation = startedAt;
  const observer = new MutationObserver(() => {
    lastMutation = performance.now();
  });
  observer.observe(root, { subtree: true, childList: true, attributes: true });
  while (performance.now() < deadline) {
    await wait(EXPORT_POLL_MS);
    const isImageReady = Array.from(root.querySelectorAll('img')).every((img) => img.complete);
    const isLongEnough = performance.now() - startedAt >= EXPORT_MIN_WAIT_MS;
    const isSettled = performance.now() - lastMutation >= EXPORT_SETTLE_MIN_MS;
    if (isImageReady && isMermaidReady(root) && isLongEnough && isSettled) break;
  }
  observer.disconnect();
}

const exportBoundsOf = (): ExportBounds => {
  if (!state.items.length) return { minX: 0, minY: 0, width: 800, height: 600 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  state.items.forEach((item) => {
    const rect = layoutOf(item);
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.w);
    maxY = Math.max(maxY, rect.y + rect.h);
  });
  return { minX, minY, width: maxX - minX, height: maxY - minY };
};

// 导出前临时取消虚拟化，否则视口外的块只有快照、拿不到完整块壳
async function buildExportSnapshot(): Promise<ExportCanvasSnapshot> {
  const root = canvasRef.value;
  if (!root) throw new Error('画布尚未挂载');
  const previousSnapshots = virtualSnapshots.value;
  const wasEditMode = isEditMode.value;
  virtualSnapshots.value = {};
  isEditMode.value = false;
  isCapturingExport = true;
  try {
    await nextTick();
    await nextTick();
    if (document.fonts?.ready) await document.fonts.ready.catch(() => undefined);
    prepareMermaidPreview(root);
    await waitForExportStable(root);
    const bounds = exportBoundsOf();
    const themeVars = collectExportThemeVars();
    const clone = root.cloneNode(true) as HTMLElement;
    syncFormState(root, clone);
    stripInteractiveLayers(clone);
    await inlineBlobAssets(clone);
    return { html: clone.outerHTML, bounds, themeVars };
  } finally {
    isCapturingExport = false;
    virtualSnapshots.value = previousSnapshots;
    isEditMode.value = wasEditMode;
    reconcileVirtualBlocks();
  }
}
// #endregion 导出快照

defineExpose({
  state,
  pan,
  origin,
  zoom,
  buildExportSnapshot,
  isPanning,
  interactionState,
  isDroppingIntoRichText,
  selectedBlockHint,
  canvasStyle,
  containerStyle,
  selectionBoxStyle,
  CANVAS_COMPONENTS,
  isEditMode,
  componentRefs,
  virtualSnapshots,
  reconcileVirtualBlocks,
  syncComponentData,
  layoutOf,
  handlePlacementOf,
  blockBasePropsOf,
  setComponentRef,
  addComponent,
  setAddPreview,
  copySelection,
  pasteBlocks,
  save,
  load,
  rebaseOrigin,
  batchToggleHeading,
  deleteSelected,
  compensateResizeAutoPan,
  annotations,
  isAnnotationMode,
  annotationTool,
  setAnnotationMode,
  setAnnotationTool,
  clearAnnotations,
});
// #endregion 命令与生命周期
</script>

<style scoped>
.canvas-container {
  flex: 1;
  /* flex item 默认 min-height:auto 会被内容撑高、溢出 v-main，所以允许收缩 */
  min-height: 0;
  position: relative;
  touch-action: none;
  /* overflow:hidden 仍是滚动容器、会被 scrollIntoView 改写 scrollLeft/Top，所以用 clip；旧引擎回退 hidden */
  overflow: hidden;
  overflow: clip;
}

/* 点阵层仅比容器大一圈，所以用 transform 随 pan 合成移动且不挡交互 */
.canvas-dots {
  position: absolute;
  /* 层尺寸与 background-size 由 dotsStyle 随 zoom 提供 */
  background-image: radial-gradient(
    circle,
    rgba(var(--v-theme-on-surface), 0.15) 1px,
    transparent 1px
  );
  background-repeat: repeat;
  pointer-events: none;
}

/* 平移无界：块用世界坐标定位，超出视口部分由容器裁剪 */
.canvas {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  cursor: grab;
}

.canvas,
.canvas :deep(*) {
  font-family: 'Excalifont', 'Xiaolai SC', 'Noto Sans SC', sans-serif !important;
}

.canvas :deep(.cm-editor),
.canvas :deep(.cm-editor *) {
  font-family:
    'JetBrains Mono', 'Fira Code', 'Cascadia Code', 'Consolas', 'Courier New', monospace !important;
}

/* fixed 才能逃出 .canvas-container 的 overflow:clip，让浮层盖过 v-toolbar 与容器内工具栏 */
.canvas-floating-layer {
  position: fixed;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

.connection-layer {
  position: absolute;
  inset: 0;
  overflow: visible;
  pointer-events: none;
  z-index: 1;
}

.connection-segment {
  position: absolute;
  background: rgb(var(--v-theme-primary));
  opacity: 0.7;
}

.canvas.panning {
  cursor: grabbing;
  user-select: none;
}

.selection-box {
  position: absolute;
  /* --v-theme-primary 为 RGB 分量，所以须用 rgb() 包裹 */
  border: 1px dashed rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.12);
  pointer-events: none;
  z-index: 55;
  /* 在 .canvas 内随 CSS zoom 一起缩放，所以写死与块圆角同档的值即可 */
  border-radius: 6px;
}

.drag-wrapper :deep(.handle) {
  z-index: 20;
}

/* 多选底层描边不挡交互，归属块描边通过行内层级提到拖拽栏上方 */
.selected-outline {
  position: absolute;
  border: 2px solid rgb(var(--v-theme-primary));
  pointer-events: none;
  z-index: 1002;
  box-sizing: border-box;
  /* 描边环比块边缘外扩 2px，圆角取块自身 4px + 2px 才不露尖角 */
  border-radius: 6px;
}

/* 多选并集轮廓：遮罩内的白矩形=外扩块、黑矩形=块本体，填色后只剩 2px 并集环（--v-theme-primary 须经 rgb() 包裹） */
.selected-outline-union {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

.selected-outline-union-fill {
  fill: rgb(var(--v-theme-primary));
}

.rich-text-drop-target {
  position: absolute;
  border: 3px solid rgb(var(--v-theme-primary));
  border-radius: 6px;
  box-sizing: border-box;
  pointer-events: none;
  /* 拖拽栏需高于目标高亮 */
  z-index: 999;
  animation: rich-text-drop-pulse 1s linear infinite;
}

/* box-shadow 动画每帧重绘整个高亮框，所以只呼吸透明度交给合成器 */
@keyframes rich-text-drop-pulse {
  0%,
  100% {
    opacity: 0.45;
  }
  50% {
    opacity: 1;
  }
}

/* 落点线在 .canvas 内随 zoom 放大，所以粗细/圆角按视觉像素折算 */
.rich-text-drop-line {
  position: absolute;
  top: 0;
  left: 0;
  height: calc(3px / var(--canvas-zoom, 1));
  border-radius: calc(2px / var(--canvas-zoom, 1));
  background: rgb(var(--v-theme-primary));
  pointer-events: none;
  /* 拖拽栏需高于落点线 */
  z-index: 1000;
}

/* 预览框尺寸与 z 由 addPreviewStaticStyle 提供 */
.add-preview {
  position: absolute;
  left: 0;
  top: 0;
  visibility: hidden;
  border: 2px dashed rgb(var(--v-theme-success));
  background: rgba(var(--v-theme-success), 0.08);
  pointer-events: none;
  box-sizing: border-box;
  transition:
    transform var(--preview-move-duration) linear,
    width 0.15s cubic-bezier(0.2, 0, 0, 1),
    height 0.15s cubic-bezier(0.2, 0, 0, 1);

  will-change: transform, width, height;
}
.add-preview-label {
  position: absolute;
  top: -26px;
  left: -2px;
  background: rgb(var(--v-theme-success));
  color: rgb(var(--v-theme-on-success));
  font-size: 12px;
  line-height: 1;
  padding: 4px 6px;
  border-radius: 4px;
  white-space: nowrap;
  pointer-events: none;
}

/* 已粘贴为主题色实底、未粘贴为灰图标 */
.snap-paperclip {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 26px;
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  cursor: pointer;
  /* 要压在描边环与手柄之上，所以置 Z_LAYER.paperclip */
  z-index: 1006;
  user-select: none;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-theme-on-surface), 0.22);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  color: rgba(var(--v-theme-primary), 0.95);
  transition:
    background 0.12s,
    color 0.12s,
    transform 0.12s;
}
.snap-paperclip:hover {
  transform: translate(-50%, -50%) scale(1.15);
}
.snap-paperclip:not(.linked) {
  color: rgba(var(--v-theme-on-surface), 0.5);
}
.snap-paperclip.linked {
  background: rgb(var(--v-theme-primary));
  border-color: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
}

/* 块内（编辑器输入/滚动/RO 改高）的布局变化不该向上传播到 .canvas 重排整画布，所以隔离布局与样式作用域；
   刻意不含 paint：会裁剪 RichTextEditor 用负边距外扩 64/80px 的左右 gutter（hover 命中与 popup 参考依赖它） */
.drag-wrapper {
  contain: layout style;
}

.left-handle {
  bottom: 100%;
  left: 10px;
}

.handle-label {
  font-size: 12px;
  color: rgba(var(--v-theme-on-surface), 0.6);
  margin-left: 4px;
}
</style>
