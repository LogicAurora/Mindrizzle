<template>
  <v-menu v-model="menuOpen" location="top start" :offset="8" :disabled="!isCondensed">
    <template #activator="{ props: menuProps }">
      <div
        v-bind="menuProps"
        ref="barRef"
        class="canvas-status-bar text-caption text-medium-emphasis"
        :class="{ 'canvas-status-bar--condensed': isCondensed }"
        :role="isCondensed ? 'button' : undefined"
        :tabindex="isCondensed ? 0 : undefined"
        :title="isCondensed ? '查看全部提示' : undefined"
      >
        <div class="canvas-status-bar__row">
          <span v-if="showsSelectionCount" class="canvas-status-bar__count">
            已选 {{ selectedCount }} 个块
          </span>
          <span v-for="hint in visibleHints" :key="hint.text" class="canvas-status-bar__hint">
            <v-icon :icon="hint.icon" size="14" class="canvas-status-bar__icon" />
            <span class="canvas-status-bar__text">{{ hint.text }}</span>
          </span>
          <span v-if="isCondensed && hints.length > 1" class="canvas-status-bar__more">
            <v-icon :icon="mdiChevronUp" size="14" />
            全部
          </span>
        </div>
        <!-- 溢出判定始终按完整提示的最大宽度测量，所以这行不能参与布局 -->
        <div ref="measureRef" class="canvas-status-bar__measure" aria-hidden="true">
          <span v-if="showsSelectionCount" class="canvas-status-bar__count">
            已选 {{ selectedCount }} 个块
          </span>
          <span v-for="hint in hints" :key="`measure-${hint.text}`" class="canvas-status-bar__hint">
            <v-icon :icon="hint.icon" size="14" class="canvas-status-bar__icon" />
            {{ hint.text }}
          </span>
        </div>
      </div>
    </template>
    <v-card class="canvas-status-bar__menu" rounded="lg" border>
      <v-list density="compact" class="py-1">
        <v-list-item v-for="hint in hints" :key="`menu-${hint.text}`">
          <template #prepend>
            <v-icon :icon="hint.icon" size="16" class="mr-2" />
          </template>
          <v-list-item-title>{{ hint.text }}</v-list-item-title>
        </v-list-item>
      </v-list>
    </v-card>
  </v-menu>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  mdiChevronUp,
  mdiCursorDefault,
  mdiCursorMove,
  mdiEraser,
  mdiFormatText,
  mdiFountainPen,
  mdiInformationOutline,
  mdiMouseLeftClick,
  mdiMouseRightClick,
  mdiMouseScrollWheel,
  mdiResize,
  mdiVectorLine,
  mdiVectorSelection,
} from '@mdi/js';

import type { AnnotationTool } from './Core/annotationModel.ts';
import type { CanvasInteractionState } from './Core/canvasInteractionState.ts';

const props = defineProps<{
  interactionState: CanvasInteractionState;
  isEditMode: boolean;
  selectedCount: number;
  annotationTool: AnnotationTool;
  isDroppingIntoRichText: boolean;
  blockHint: string | null;
  blockHintIcon: string | null;
}>();

interface StatusHint {
  icon: string;
  text: string;
}

const annotationHints = (tool: AnnotationTool): StatusHint[] => {
  if (tool === 'pen') return [{ icon: mdiFountainPen, text: '按住绘制' }];
  if (tool === 'eraser') return [{ icon: mdiEraser, text: '按住擦除' }];
  if (tool === 'text') return [{ icon: mdiFormatText, text: '点击放置文本' }];
  if (tool === 'select') return [{ icon: mdiCursorDefault, text: '点击选择批注' }];
  return [{ icon: mdiVectorLine, text: '拖拽连接两块' }];
};

const selectionHints = (): StatusHint[] => {
  if (props.selectedCount === 1 && props.blockHint) {
    return [
      { icon: props.blockHintIcon ?? mdiInformationOutline, text: props.blockHint },
      { icon: mdiResize, text: '手柄调尺寸' },
      { icon: mdiMouseRightClick, text: '右键拖拽画布' },
    ];
  }
  return [
    { icon: mdiCursorMove, text: '拖动移动块' },
    { icon: mdiResize, text: '手柄调尺寸' },
    { icon: mdiMouseRightClick, text: '右键拖拽画布' },
  ];
};

const idleHints = (): StatusHint[] => {
  if (!props.isEditMode) {
    return [
      { icon: mdiMouseLeftClick, text: '单击选中块' },
      { icon: mdiMouseRightClick, text: '右键拖拽画布' },
    ];
  }
  if (props.selectedCount > 0) return selectionHints();
  return [
    { icon: mdiMouseLeftClick, text: '单击添加或选中块' },
    { icon: mdiMouseRightClick, text: '右键拖拽画布' },
    { icon: mdiMouseScrollWheel, text: '滚轮切换类型' },
  ];
};

const hints = computed<StatusHint[]>(() => {
  switch (props.interactionState) {
    case 'annotation':
      return annotationHints(props.annotationTool);
    case 'dragging':
      return props.isDroppingIntoRichText
        ? [{ icon: mdiFormatText, text: '松开嵌入富文本' }]
        : [{ icon: mdiCursorMove, text: '松开放置块' }];
    case 'resizing':
      return [{ icon: mdiResize, text: '拖动调整尺寸' }];
    case 'selecting':
      return [{ icon: mdiVectorSelection, text: '松开完成框选' }];
    case 'panning':
      return [{ icon: mdiMouseRightClick, text: '拖拽平移中' }];
    default:
      return idleHints();
  }
});

const showsSelectionCount = computed(
  () => props.selectedCount > 0 && props.interactionState !== 'annotation',
);

const STATUS_BAR_PADDING_X = 12;
const OVERFLOW_TOLERANCE = 1;

const barRef = ref<HTMLElement | null>(null);
const measureRef = ref<HTMLElement | null>(null);
const isCondensed = ref(false);
const menuOpen = ref(false);

const visibleHints = computed<StatusHint[]>(() =>
  isCondensed.value ? hints.value.slice(0, 1) : hints.value,
);

const measureOverflow = () => {
  const bar = barRef.value;
  const measure = measureRef.value;
  if (!bar || !measure) return;
  const available = bar.clientWidth - STATUS_BAR_PADDING_X * 2;
  if (available <= 0) return;
  isCondensed.value = measure.getBoundingClientRect().width > available + OVERFLOW_TOLERANCE;
};

const scheduleMeasure = () => nextTick(measureOverflow);

let resizeObserver: ResizeObserver | null = null;

watch(isCondensed, (condensed) => {
  if (!condensed) menuOpen.value = false;
});

watch([hints, showsSelectionCount], scheduleMeasure, { flush: 'post' });

onMounted(() => {
  resizeObserver = new ResizeObserver(measureOverflow);
  if (barRef.value) resizeObserver.observe(barRef.value);
  window.addEventListener('resize', measureOverflow);
  scheduleMeasure();
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  window.removeEventListener('resize', measureOverflow);
});
</script>

<style scoped>
.canvas-status-bar {
  position: relative;
  display: flex;
  flex-shrink: 0;
  align-items: center;
  height: 26px;
  padding: 0 12px;
  overflow: hidden;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface));
  box-sizing: border-box;
  white-space: nowrap;
  user-select: none;
}

.canvas-status-bar--condensed {
  cursor: pointer;
}

.canvas-status-bar--condensed:hover {
  background: rgb(var(--v-theme-on-surface) / 0.04);
}

.canvas-status-bar--condensed:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary) / 0.6);
  outline-offset: -2px;
}

.canvas-status-bar__row {
  display: flex;
  align-items: center;
  gap: 2px 12px;
  width: 100%;
  min-width: 0;
}

.canvas-status-bar__count {
  flex: none;
  font-weight: 500;
}

.canvas-status-bar__hint {
  display: inline-flex;
  flex: none;
  align-items: center;
  white-space: nowrap;
}

.canvas-status-bar--condensed .canvas-status-bar__hint {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
}

.canvas-status-bar--condensed .canvas-status-bar__text {
  overflow: hidden;
  text-overflow: ellipsis;
}

.canvas-status-bar__more {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
  opacity: 0.75;
}

.canvas-status-bar__icon {
  flex: none;
  margin-right: 3px;
  opacity: 0.8;
}

.canvas-status-bar__measure {
  position: absolute;
  top: 0;
  left: 12px;
  display: flex;
  align-items: center;
  gap: 2px 12px;
  width: max-content;
  visibility: hidden;
  pointer-events: none;
}
</style>
