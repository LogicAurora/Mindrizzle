<template>
  <Teleport to=".canvas-container" defer>
    <v-sheet
      v-if="visible"
      class="wheel-picker"
      :class="[
        `wheel-picker--${placement}`,
        {
          'is-popup-open': isAnchorMasked,
          'is-wheel-open': expanded,
          'wheel-picker--wide': isWideLayout,
        },
      ]"
      color="transparent"
      :style="pickerStyle"
      @pointerenter="onPointerEnter"
      @pointerleave="onPointerLeave"
      @pointerdown.stop="onRootPointerDown"
      @mousedown.stop
      @click.stop
    >
      <Transition name="mode-wheel" :css="!isGridVisible">
        <v-sheet
          v-if="expanded"
          elevation="1"
          class="mode-wheel"
          color="surface"
          rounded="lg"
          border
          :style="{ '--mode-wheel-width': `${wheelWidth}px` }"
          @pointerdown="onWheelTouchDown"
          @pointermove="onWheelTouchMove"
          @pointerup="onWheelTouchEnd"
          @pointercancel="onWheelTouchEnd"
          @lostpointercapture="onWheelTouchEnd"
        >
          <TransitionGroup
            name="mode-roll"
            tag="div"
            class="mode-wheel-track"
            :class="rollDirection === 1 ? 'roll-down' : 'roll-up'"
          >
            <div
              v-for="(option, row) in wheelRows"
              :key="option.label"
              class="mode-wheel-row text-body-2"
              :class="
                row === CURRENT_ROW ? 'text-primary font-weight-medium' : 'text-medium-emphasis'
              "
            >
              <span class="mode-wheel-label" :title="option.label">{{ option.label }}</span>
              <OptionGlyph
                :icon="option.icon"
                :color="option.swatch"
                :custom="option.custom"
                :size="metrics.icon"
              />
            </div>
          </TransitionGroup>
        </v-sheet>
      </Transition>
      <Transition name="mode-grid" :css="!expanded">
        <v-sheet
          v-if="isGridVisible && !isWideLayout"
          elevation="1"
          class="mode-grid"
          color="surface"
          rounded="lg"
          border
          :style="{
            '--mode-grid-height': `${gridHeight}px`,
            '--mode-grid-width': `${gridWidth}px`,
            '--mode-grid-columns': gridColumns,
          }"
        >
          <div class="mode-grid-inner">
            <v-tooltip
              v-for="(option, index) in options"
              :key="option.label"
              location="start"
              :open-delay="0"
              :close-delay="0"
            >
              <template #activator="{ props: activatorProps }">
                <v-btn
                  v-bind="activatorProps"
                  class="mode-grid-item"
                  icon
                  variant="text"
                  :color="index === modelValue ? 'primary' : undefined"
                  @click="selectOption(option, index)"
                >
                  <OptionGlyph
                    :icon="option.icon"
                    :color="option.swatch"
                    :custom="option.custom"
                    :size="metrics.icon"
                  />
                </v-btn>
              </template>
              <div class="text-body-2 font-weight-medium">{{ option.label }}</div>
              <div v-if="option.description" class="text-caption mode-tip-desc">
                {{ option.description }}
              </div>
            </v-tooltip>
          </div>
        </v-sheet>
      </Transition>
      <Transition name="mode-grid" :css="!expanded">
        <v-sheet
          v-if="isGridVisible && isWideLayout"
          elevation="1"
          class="mode-list"
          color="surface"
          rounded="lg"
          border
          :style="{
            '--mode-list-width': `${LIST_WIDTH}px`,
            '--mode-list-height': `${modeListHeight}px`,
            '--mode-list-hints-height': `${hintsHeight}px`,
          }"
        >
          <div class="mode-list-body">
            <v-list class="mode-list-items" density="compact">
              <v-list-item
                v-for="(option, index) in options"
                :key="option.label"
                class="mode-list-item"
                :active="index === modelValue"
                color="primary"
                @click="selectOption(option, index)"
              >
                <template #prepend>
                  <OptionGlyph
                    :icon="option.icon"
                    :color="option.swatch"
                    :custom="option.custom"
                    :size="metrics.icon"
                  />
                </template>
                <v-list-item-title>{{ option.label }}</v-list-item-title>
                <v-list-item-subtitle v-if="option.description">
                  {{ option.description }}
                </v-list-item-subtitle>
                <template v-if="index === modelValue" #append>
                  <v-icon :icon="mdiCheck" size="18" />
                </template>
              </v-list-item>
            </v-list>
            <div v-if="hints.length" class="mode-list-hints">
              <div v-for="hint in hints" :key="hint" class="mode-list-hint text-caption">
                {{ hint }}
              </div>
            </div>
          </div>
        </v-sheet>
      </Transition>
      <v-sheet
        class="wheel-picker-anchor"
        :class="{ 'wheel-picker-anchor--wide': isWideLayout }"
        elevation="1"
        rounded="lg"
        border
        @click="onAnchorClick"
      >
        <OptionGlyph
          class="wheel-picker-glyph"
          :icon="currentOption?.icon"
          :color="currentOption?.swatch"
          :custom="currentOption?.custom"
          :size="metrics.icon"
          icon-color="primary"
        />
        <template v-if="isWideLayout">
          <span class="wheel-picker-anchor-label text-caption font-weight-medium">
            {{ currentOption?.label }}
          </span>
          <v-icon class="wheel-picker-anchor-chevron" :icon="mdiChevronLeft" size="16" />
        </template>
      </v-sheet>
      <slot name="panel" />
      <div ref="wheelMeasurer" class="mode-wheel-measurer" aria-hidden="true">
        <span
          v-for="option in options"
          :key="option.label"
          ref="measureLabels"
          class="mode-wheel-measure text-body-2"
        >
          {{ option.label }}
        </span>
      </div>
    </v-sheet>
  </Teleport>
</template>

<script setup lang="ts">
import { mdiCheck, mdiChevronLeft } from '@mdi/js';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

import { isCanvasGestureLocked } from './canvasGestureLock.ts';
import OptionGlyph from './OptionGlyph.vue';
import {
  isWheelShortcutLocked,
  lockWheelShortcuts,
  unlockWheelShortcuts,
} from './wheelShortcutLock.ts';
import { wrapWheelIndex, type WheelOption } from './wheelSwitch.ts';
import { Z_LAYER } from './zIndex.ts';

// 指针掠过锚点/弹窗边缘时留一点缓冲，避免浮层闪烁式开关
const HOVER_CLOSE_DELAY_MS = 80;

const props = withDefaults(
  defineProps<{
    options: readonly WheelOption[];
    modelValue: number;
    visible: boolean;
    expanded: boolean;
    gridOpen?: boolean;
    gridDisabled?: boolean;
    placement?: 'middle' | 'below';
    zIndex?: number;
    closeDelayMs?: number;
    captureCollapsedTouch?: boolean;
    hints?: readonly string[];
  }>(),
  {
    gridOpen: false,
    gridDisabled: false,
    placement: 'middle',
    zIndex: Z_LAYER.formatModePicker,
    closeDelayMs: HOVER_CLOSE_DELAY_MS,
    captureCollapsedTouch: false,
    hints: () => [],
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', index: number): void;
  (e: 'pick-custom', index: number): void;
  (e: 'pointerdown', event: PointerEvent): void;
  (e: 'update:popup-open', value: boolean): void;
}>();

// 触摸板一次滑动会连发几十个 wheel，40ms 内视为同一手势，保证一格一格地滚
const WHEEL_GESTURE_MS = 40;
const ROW_COUNT = 3;
// 三行固定为上一 / 当前 / 下一，中行即当前模式
const CURRENT_ROW = 1;
const BASE_ANCHOR_SIZE = 36;
const BASE_ICON_SIZE = 20;
const BASE_WHEEL_PADDING_Y = 4;
const BASE_WHEEL_PADDING_LEFT = 4;
const BASE_WHEEL_GAP = 4;
const BASE_GRID_GAP = 2;
const BASE_GRID_PADDING = 4;
const BASE_GRID_RADIUS = 8;
const BASE_TOUCH_STEP = 32;
const WHEEL_BORDER_WIDTH = 2;
const WHEEL_WIDTH_SLACK = 0;
// 与 .wheel-picker 的 right 保持一致
const PICKER_RIGHT_OFFSET = 12;
const WHEEL_EDGE_GAP = 8;
const GRID_BORDER_WIDTH = 2;
const GRID_MAX_ROWS = 3;
// 画布足够宽时改用「带标签的锚点 + 选项清单」，图标网格和滚轮只留在窄屏
const WIDE_LAYOUT_MIN_WIDTH = 960;
const WIDE_ANCHOR_WIDTH = 72;
const WIDE_ANCHOR_HEIGHT = 72;
const LIST_WIDTH = 260;
const LIST_ROW_HEIGHT = 52;
const LIST_PADDING = 4;
const LIST_MAX_HEIGHT = 336;
const LIST_HINT_ROW_HEIGHT = 20;
const LIST_HINT_PADDING = 4;

interface PickerMetrics {
  anchor: number;
  cell: number;
  icon: number;
  wheelPaddingY: number;
  wheelPaddingLeft: number;
  wheelPaddingRight: number;
  wheelGap: number;
  wheelHeight: number;
  trackHeight: number;
  gridGap: number;
  gridPadding: number;
  gridAnchorColumn: number;
  gridRadius: number;
  touchStep: number;
}

const metrics: PickerMetrics = {
  anchor: BASE_ANCHOR_SIZE,
  cell: BASE_ANCHOR_SIZE,
  icon: BASE_ICON_SIZE,
  wheelPaddingY: BASE_WHEEL_PADDING_Y,
  wheelPaddingLeft: BASE_WHEEL_PADDING_LEFT,
  // 图标中心压在锚点中心：半个锚点 - 半个图标 - 边框 1px
  wheelPaddingRight: BASE_ANCHOR_SIZE / 2 - BASE_ICON_SIZE / 2 - 1,
  wheelGap: BASE_WHEEL_GAP,
  wheelHeight: BASE_ANCHOR_SIZE * ROW_COUNT + BASE_WHEEL_PADDING_Y * 2,
  trackHeight: BASE_ANCHOR_SIZE * ROW_COUNT,
  gridGap: BASE_GRID_GAP,
  gridPadding: BASE_GRID_PADDING,
  gridAnchorColumn: BASE_ANCHOR_SIZE + BASE_GRID_PADDING,
  gridRadius: BASE_GRID_RADIUS,
  touchStep: BASE_TOUCH_STEP,
};

const isHovered = ref(false);
const isPinned = ref(false);
const rollDirection = ref<1 | -1>(1);
const wheelMeasurer = ref<HTMLElement | null>(null);
const measureLabels = ref<HTMLElement[]>([]);
const measuredLabelWidths = ref<number[]>([]);
const availableWidth = ref(Number.POSITIVE_INFINITY);
const containerWidth = ref(0);
let observedContainer: HTMLElement | null = null;
let containerObserver: ResizeObserver | null = null;
let isShortcutLocked = false;
let hoverCloseTimer = 0;
let lastWheelAt = 0;
let touchPointerId: number | null = null;
let touchModelValue: number | null = null;
let touchCaptureElement: HTMLElement | null = null;
let touchLastY = 0;
let touchOffsetY = 0;

const pickerStyle = computed(() => {
  const isWide = containerWidth.value >= WIDE_LAYOUT_MIN_WIDTH;
  return {
    zIndex: props.zIndex,
    '--picker-anchor-width': `${isWide ? WIDE_ANCHOR_WIDTH : metrics.anchor}px`,
    '--picker-anchor-height': `${isWide ? WIDE_ANCHOR_HEIGHT : metrics.anchor}px`,
    '--picker-anchor-size': `${metrics.anchor}px`,
    '--picker-cell-size': `${metrics.cell}px`,
    '--picker-wheel-padding-y': `${metrics.wheelPaddingY}px`,
    '--picker-wheel-padding-left': `${metrics.wheelPaddingLeft}px`,
    '--picker-wheel-padding-right': `${metrics.wheelPaddingRight}px`,
    '--picker-wheel-gap': `${metrics.wheelGap}px`,
    '--picker-wheel-height': `${metrics.wheelHeight}px`,
    '--picker-wheel-track-height': `${metrics.trackHeight}px`,
    '--picker-grid-gap': `${metrics.gridGap}px`,
    '--picker-grid-padding': `${metrics.gridPadding}px`,
    '--picker-grid-anchor-column': `${metrics.gridAnchorColumn}px`,
    '--picker-grid-radius': `${metrics.gridRadius}px`,
  };
});

const isWideLayout = computed(() => containerWidth.value >= WIDE_LAYOUT_MIN_WIDTH);
const isGridVisible = computed(
  () =>
    props.visible &&
    !props.gridDisabled &&
    !props.expanded &&
    (props.gridOpen || isHovered.value || isPinned.value),
);
const isAnchorMasked = computed(() => props.expanded || isGridVisible.value);
const isAnchorTransparent = computed(() => props.expanded || isGridVisible.value);
const currentOption = computed(() => props.options[props.modelValue] ?? props.options[0]);
const optionsListHeight = computed(() =>
  Math.min(props.options.length * LIST_ROW_HEIGHT + LIST_PADDING * 2, LIST_MAX_HEIGHT),
);
const hintsHeight = computed(() =>
  props.hints.length ? props.hints.length * LIST_HINT_ROW_HEIGHT + LIST_HINT_PADDING * 2 : 0,
);
const modeListHeight = computed(() => optionsListHeight.value + hintsHeight.value);

watch(isAnchorTransparent, (value) => emit('update:popup-open', value), { immediate: true });
watch(
  isGridVisible,
  (isOpen) => {
    if (isOpen === isShortcutLocked) return;
    isShortcutLocked = isOpen;
    if (isOpen) lockWheelShortcuts();
    else unlockWheelShortcuts();
  },
  { immediate: true },
);
watch(
  () => props.visible,
  (visible) => {
    if (visible) return;
    isPinned.value = false;
    isHovered.value = false;
  },
);

const openHover = () => {
  if (isCanvasGestureLocked()) return;
  if (hoverCloseTimer) clearTimeout(hoverCloseTimer);
  hoverCloseTimer = 0;
  isHovered.value = true;
};

const scheduleHoverClose = () => {
  if (hoverCloseTimer) clearTimeout(hoverCloseTimer);
  hoverCloseTimer = 0;
  if (props.closeDelayMs <= 0) {
    isHovered.value = false;
    return;
  }
  hoverCloseTimer = window.setTimeout(() => {
    isHovered.value = false;
    hoverCloseTimer = 0;
  }, props.closeDelayMs);
};

const onPointerEnter = (event: PointerEvent) => {
  if (event.pointerType === 'touch') return;
  openHover();
};

const onPointerLeave = (event: PointerEvent) => {
  if (event.pointerType === 'touch') return;
  scheduleHoverClose();
};

const onRootPointerDown = (event: PointerEvent) => emit('pointerdown', event);

const onAnchorClick = (event: MouseEvent) => {
  // 触屏添加块由 AddBlockPicker 自己管理点按展开，避免双触发
  if (props.captureCollapsedTouch && (event as PointerEvent).pointerType === 'touch') return;
  if (isPinned.value) {
    isPinned.value = false;
    isHovered.value = false;
    return;
  }
  isPinned.value = true;
  isHovered.value = false;
};

const onWindowPointerDown = (event: PointerEvent) => {
  if (!isPinned.value) return;
  const picker = wheelMeasurer.value?.closest('.wheel-picker');
  const target = event.target instanceof Node ? event.target : null;
  if (target && picker?.contains(target)) return;
  isPinned.value = false;
};

// 弹窗固定三行：上一项 / 当前项 / 下一项，循环取模
const wheelRows = computed(() =>
  Array.from(
    { length: ROW_COUNT },
    (_, row) => props.options[wrapWheelIndex(props.modelValue + row - 1, props.options.length)],
  ),
);

const measureOptionLabels = async () => {
  await nextTick();
  measuredLabelWidths.value = measureLabels.value.map(
    (label) => label.getBoundingClientRect().width,
  );
};

// 依据和实际标签相同的字体测量宽度，避免中英混排时按字数估算失真
const naturalWheelWidth = computed(() => {
  const m = metrics;
  const longest = Math.max(0, ...measuredLabelWidths.value);
  return (
    longest +
    m.wheelGap +
    m.icon +
    m.wheelPaddingLeft +
    m.wheelPaddingRight +
    WHEEL_BORDER_WIDTH +
    WHEEL_WIDTH_SLACK
  );
});
// 标签过长时不能把弹窗撑出画布容器，超出部分交给行内省略
const wheelWidth = computed(() => Math.min(naturalWheelWidth.value, availableWidth.value));

const updateAvailableWidth = () => {
  const width = observedContainer?.clientWidth ?? 0;
  containerWidth.value = width;
  availableWidth.value =
    width > 0
      ? Math.max(metrics.anchor, width - PICKER_RIGHT_OFFSET - WHEEL_EDGE_GAP)
      : Number.POSITIVE_INFINITY;
};

const syncContainerObserver = () => {
  const container = wheelMeasurer.value?.closest<HTMLElement>('.canvas-container') ?? null;
  if (container === observedContainer) return;
  if (observedContainer) containerObserver?.unobserve(observedContainer);
  observedContainer = container;
  if (!container) return;
  containerObserver ??= new ResizeObserver(updateAvailableWidth);
  containerObserver.observe(container);
  updateAvailableWidth();
};

watch(() => props.options.map((option) => option.label), measureOptionLabels, {
  flush: 'post',
});
watch(wheelMeasurer, syncContainerObserver, { flush: 'post' });

// 行数锁死三行内，图标多时加列而不是加行
const gridColumns = computed(() => Math.max(1, Math.ceil(props.options.length / GRID_MAX_ROWS)));
const gridRows = computed(() => Math.ceil(props.options.length / gridColumns.value));
const gridWidth = computed(() => {
  const m = metrics;
  return (
    gridColumns.value * m.cell +
    Math.max(gridColumns.value - 1, 0) * m.gridGap +
    m.gridPadding +
    m.gridAnchorColumn +
    GRID_BORDER_WIDTH
  );
});
const gridHeight = computed(() => {
  const m = metrics;
  return (
    gridRows.value * m.cell +
    Math.max(gridRows.value - 1, 0) * m.gridGap +
    m.gridPadding * 2 +
    GRID_BORDER_WIDTH
  );
});
// 自定义颜色交给调用方打开取色器，其余项直接切换；选完收起清单
const selectOption = (option: WheelOption, index: number) => {
  isPinned.value = false;
  isHovered.value = false;
  if (option.custom) {
    emit('pick-custom', index);
    return;
  }
  emit('update:modelValue', index);
};

const onWheel = (event: WheelEvent) => {
  if (!props.expanded || isWheelShortcutLocked()) return;
  // 只接管画布内的滚轮，页面其它区域的滚轮保持原行为
  if (!(event.target as HTMLElement | null)?.closest('.canvas-container')) return;
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  event.preventDefault();
  event.stopPropagation();
  const now = performance.now();
  if (now - lastWheelAt < WHEEL_GESTURE_MS) return;
  lastWheelAt = now;
  rollDirection.value = event.deltaY > 0 ? 1 : -1;
  emit(
    'update:modelValue',
    wrapWheelIndex(props.modelValue + rollDirection.value, props.options.length),
  );
};

const onWheelTouchDown = (event: PointerEvent) => {
  if (event.pointerType !== 'touch' || touchPointerId !== null) return;
  const wheel = event.currentTarget;
  if (!(wheel instanceof HTMLElement)) return;
  touchPointerId = event.pointerId;
  touchModelValue = props.modelValue;
  touchCaptureElement = wheel;
  touchLastY = event.clientY;
  touchOffsetY = 0;
  wheel.setPointerCapture(event.pointerId);
  event.preventDefault();
};

const onWheelTouchMove = (event: PointerEvent) => {
  if (event.pointerType !== 'touch' || event.pointerId !== touchPointerId) return;
  event.preventDefault();
  touchOffsetY += touchLastY - event.clientY;
  touchLastY = event.clientY;
  const stepSize = metrics.touchStep;
  const steps = Math.trunc(touchOffsetY / stepSize);
  if (!steps) return;
  touchOffsetY -= steps * stepSize;
  rollDirection.value = steps > 0 ? 1 : -1;
  touchModelValue = wrapWheelIndex(
    (touchModelValue ?? props.modelValue) + steps,
    props.options.length,
  );
  emit('update:modelValue', touchModelValue);
};

const clearWheelTouch = () => {
  const pointerId = touchPointerId;
  const wheel = touchCaptureElement;
  touchPointerId = null;
  touchModelValue = null;
  touchCaptureElement = null;
  touchOffsetY = 0;
  if (pointerId !== null && wheel?.hasPointerCapture(pointerId)) {
    wheel.releasePointerCapture(pointerId);
  }
};

const onWheelTouchEnd = (event: PointerEvent) => {
  if (event.pointerId !== touchPointerId) return;
  clearWheelTouch();
};

const captureCollapsedTouch = (event: PointerEvent) => {
  if (!props.captureCollapsedTouch || props.expanded || event.pointerType !== 'touch') return;
  const target = event.target instanceof Element ? event.target : null;
  const picker = target?.closest<HTMLElement>('.wheel-picker');
  if (!target?.closest('.wheel-picker-anchor') || !picker) return;
  if (wheelMeasurer.value?.closest('.wheel-picker') !== picker) return;
  // 展开会卸载锚点图标，因此把触点捕获到稳定的选择器容器。
  picker.setPointerCapture(event.pointerId);
};

watch(
  () => props.expanded,
  (expanded) => {
    if (!expanded) clearWheelTouch();
  },
);

onMounted(() => {
  void measureOptionLabels();
  void document.fonts.ready.then(measureOptionLabels);
  syncContainerObserver();
  window.addEventListener('pointerdown', onWindowPointerDown, true);
  window.addEventListener('pointerdown', captureCollapsedTouch, true);
  // 捕获阶段：内容与滚动条的 wheel 会 stopPropagation，必须抢在它们前面
  window.addEventListener('wheel', onWheel, { passive: false, capture: true });
});

onUnmounted(() => {
  if (isShortcutLocked) unlockWheelShortcuts();
  isShortcutLocked = false;
  if (hoverCloseTimer) clearTimeout(hoverCloseTimer);
  hoverCloseTimer = 0;
  containerObserver?.disconnect();
  containerObserver = null;
  observedContainer = null;
  clearWheelTouch();
  window.removeEventListener('pointerdown', onWindowPointerDown, true);
  window.removeEventListener('pointerdown', captureCollapsedTouch, true);
  window.removeEventListener('wheel', onWheel, true);
});
</script>

<style scoped>
/* 与富文本格式选择器统一固定在画布右侧中部 */
.wheel-picker {
  position: absolute;
  top: 50%;
  right: 12px;
  transform: translateY(-50%);
  width: max-content;
  height: var(--picker-anchor-height);
  pointer-events: auto;
  touch-action: none;
}

/* 宽屏竖向标签贴住画布右边缘 */
.wheel-picker--wide {
  right: 0;
}

.wheel-picker--below {
  /* 主锚点居中于 50%，再留 8px 间距 */
  top: calc(50% + var(--picker-anchor-height) * 0.5 + 8px);
  transform: none;
}

.wheel-picker-anchor {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  width: var(--picker-anchor-size);
  height: var(--picker-anchor-size);
  /* 延迟恢复底色、描边与阴影，等弹窗收完再露出锚点 */
  transition:
    background-color 0s linear 0.18s,
    border-color 0s linear 0.18s,
    box-shadow 0s linear 0.18s;
}

.wheel-picker-glyph,
.wheel-picker-anchor-label,
.wheel-picker-anchor-chevron {
  transition: opacity 0s linear 0.18s;
}

/* 轮盘展开时由轮盘当前行图标接替锚点图标，宽屏标签与箭头同步隐藏 */
.wheel-picker.is-wheel-open .wheel-picker-glyph,
.wheel-picker.is-wheel-open .wheel-picker-anchor-label,
.wheel-picker.is-wheel-open .wheel-picker-anchor-chevron {
  opacity: 0;
  transition: none;
}

/* 宽屏锚点竖排成贴右边缘的标签页：图标、当前项名称、展开箭头 */
.wheel-picker-anchor--wide {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: var(--picker-anchor-width);
  height: var(--picker-anchor-height);
  padding: 6px;
  box-sizing: border-box;
  border-radius: 8px 0 0 8px;
}

.wheel-picker-anchor-label {
  max-width: 100%;
  overflow: hidden;
  font-size: 0.75rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wheel-picker-anchor-chevron {
  color: rgba(var(--v-theme-on-surface), 0.56);
  transition: opacity 0s linear 0.18s;
}

/* 弹窗自带底色、描边与阴影，锚点此时透明，避免盖住弹窗右边框 */
.wheel-picker.is-popup-open .wheel-picker-anchor {
  background: transparent;
  border-color: transparent;
  box-shadow: none;
  transition: none;
}

/* 右边缘与锚点齐平，宽度随最长文案自适应，且能从锚点大小平滑展开 */
.mode-wheel {
  position: absolute;
  top: 50%;
  right: 0;
  /* 透明锚点与轮盘右侧重叠，轮盘必须在其上层才能接收触摸 */
  z-index: 2;
  width: var(--mode-wheel-width);
  height: var(--picker-wheel-height);
  padding: var(--picker-wheel-padding-y) 0;
  box-sizing: border-box;
  transform: translateY(-50%) translateZ(0);
  transform-origin: right center;
  overflow: hidden;
  touch-action: none;
  /* 只在自身内部做尺寸动画，避免逐帧影响画布其余布局 */
  contain: layout paint;
}

.mode-wheel-measurer {
  position: fixed;
  top: 0;
  left: -10000px;
  visibility: hidden;
  pointer-events: none;
}

.mode-wheel-measure {
  display: block;
  width: max-content;
  font-size: 0.875rem;
  font-weight: 500;
  white-space: nowrap;
}

/* 轨道固定成最终宽度并贴右，外层只做裁切，尺寸动画逐帧不重排行内容 */
.mode-wheel-track {
  position: absolute;
  top: 50%;
  right: 0;
  display: flex;
  flex-direction: column;
  width: calc(var(--mode-wheel-width) - 2px);
  height: var(--picker-wheel-track-height);
  transform: translateY(-50%);
}

/* 图标列贴右对齐并与锚点中心重合，文案在左；边框展开时内容位置不动 */
.mode-wheel-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--picker-wheel-gap);
  flex: none;
  height: var(--picker-cell-size);
  padding-left: var(--picker-wheel-padding-left);
  padding-right: var(--picker-wheel-padding-right);
  font-size: 0.875rem;
  white-space: nowrap;
}

.mode-wheel-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mode-roll-move,
.mode-roll-enter-active,
.mode-roll-leave-active {
  transition:
    transform 0.16s ease,
    opacity 0.16s ease;
}

.roll-down .mode-roll-enter-from {
  opacity: 0;
  transform: translateY(100%);
}

.roll-down .mode-roll-leave-to {
  opacity: 0;
  transform: translateY(-100%);
}

.roll-up .mode-roll-enter-from {
  opacity: 0;
  transform: translateY(-100%);
}

.roll-up .mode-roll-leave-to {
  opacity: 0;
  transform: translateY(100%);
}

/* 离场行脱离文档流，其余两行才能通过 move 过渡平滑上移/下移 */
.mode-roll-leave-active {
  position: absolute;
  left: 0;
  right: 0;
}

/* 绝对定位的静态位置恒在顶部，所以按滚动方向钉死离场行原槽位：向下滚离场的是顶行、向上滚的是底行 */
.roll-down .mode-roll-leave-active {
  top: 0;
}

.roll-up .mode-roll-leave-active {
  bottom: 0;
}

/* 宽高从锚点 36px 长到弹窗尺寸，边框与圆角始终清晰不发虚 */
.mode-wheel-enter-active,
.mode-wheel-leave-active {
  transition:
    width 0.18s cubic-bezier(0.2, 0, 0, 1),
    height 0.18s cubic-bezier(0.2, 0, 0, 1);
  /* 仅在动画期间提示浏览器提前准备布局，结束后随 class 一起移除 */
  will-change: width, height;
}

/* 收起时由锚点重新显示图标并接管右侧触摸 */
.mode-wheel-leave-active {
  z-index: 0;
}

.mode-wheel-enter-from,
.mode-wheel-leave-to {
  width: var(--picker-anchor-width);
  height: var(--picker-anchor-height);
}

/* 宽屏清单贴着右边缘展开，标题、说明、选中勾与操作提示都在同一竖向面板里 */
.mode-list {
  position: absolute;
  top: 50%;
  right: 0;
  z-index: 2;
  width: var(--mode-list-width);
  height: var(--mode-list-height);
  border-radius: 8px 0 0 8px;
  box-sizing: border-box;
  transform: translateY(-50%) translateZ(0);
  transform-origin: right center;
  overflow: hidden;
  contain: layout paint;
}

.mode-list-body {
  position: absolute;
  top: 50%;
  right: 0;
  display: flex;
  flex-direction: column;
  width: calc(var(--mode-list-width) - 2px);
  height: calc(var(--mode-list-height) - 2px);
  transform: translateY(-50%);
  opacity: 1;
  transition: opacity 0.12s ease;
}

.mode-grid-enter-active .mode-list-body {
  transition: opacity 0.08s ease 0.1s;
}

.mode-grid-enter-from .mode-list-body,
.mode-grid-leave-to .mode-list-body {
  opacity: 0;
}

.mode-list-items {
  flex: 1 1 auto;
  min-height: 0;
  padding: 4px 0;
  overflow-y: auto;
  background: transparent;
}

.mode-list-item {
  height: 52px;
  min-height: 52px;
}

.mode-list-item :deep(.v-list-item-subtitle) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mode-list-hints {
  flex: none;
  height: var(--mode-list-hints-height);
  padding: 4px 12px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  box-sizing: border-box;
  overflow: hidden;
}

.mode-list-hint {
  overflow: hidden;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 0.72;
}

/* 网格与锚点共用右边缘，右侧留出锚点列，展开后是一整块卡片 */
.mode-grid {
  position: absolute;
  top: 50%;
  right: 0;
  width: var(--mode-grid-width);
  height: var(--mode-grid-height);
  box-sizing: border-box;
  transform: translateY(-50%) translateZ(0);
  transform-origin: right center;
  overflow: hidden;
  /* 只在自身内部做尺寸动画，避免逐帧影响画布其余布局 */
  contain: layout paint;
}

/* 内容固定成最终尺寸并贴右，外层只做裁切，尺寸动画逐帧不重排网格 */
.mode-grid-inner {
  position: absolute;
  top: 50%;
  right: 0;
  display: grid;
  grid-template-columns: repeat(var(--mode-grid-columns), var(--picker-cell-size));
  grid-auto-rows: var(--picker-cell-size);
  justify-content: end;
  align-content: center;
  gap: var(--picker-grid-gap);
  width: calc(var(--mode-grid-width) - 2px);
  height: calc(var(--mode-grid-height) - 2px);
  padding: var(--picker-grid-padding) var(--picker-grid-anchor-column) var(--picker-grid-padding)
    var(--picker-grid-padding);
  box-sizing: border-box;
  transform: translateY(-50%);
}

/* 尺寸交给网格，悬浮/选中反馈交给 v-btn 的 text 变体 */
.mode-grid-item {
  width: var(--picker-cell-size);
  height: var(--picker-cell-size);
  min-width: var(--picker-cell-size);
  border-radius: var(--picker-grid-radius);
  transition: opacity 0.12s ease;
}

.mode-tip-desc {
  margin-top: 2px;
  opacity: 0.72;
}

.mode-grid-enter-active,
.mode-grid-leave-active {
  transition:
    width 0.18s cubic-bezier(0.2, 0, 0, 1),
    height 0.18s cubic-bezier(0.2, 0, 0, 1);
  /* 仅在动画期间提示浏览器提前准备布局，结束后随 class 一起移除 */
  will-change: width, height;
}

/* 边框从锚点大小长到卡片大小，图标随后淡入 */
.mode-grid-enter-from,
.mode-grid-leave-to {
  width: var(--picker-anchor-width);
  height: var(--picker-anchor-height);
}

.mode-grid-enter-from .mode-grid-item,
.mode-grid-leave-to .mode-grid-item {
  opacity: 0;
}
</style>
