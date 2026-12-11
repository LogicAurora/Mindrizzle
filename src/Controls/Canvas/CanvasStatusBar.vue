<template>
  <div class="canvas-status-bar text-caption text-medium-emphasis">
    <span v-if="showsSelectionCount" class="canvas-status-bar__count">
      已选 {{ selectedCount }} 个块
    </span>
    <span v-for="hint in hints" :key="hint.text" class="canvas-status-bar__hint">
      <v-icon :icon="hint.icon" size="14" class="canvas-status-bar__icon" />
      {{ hint.text }}
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import {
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
  if (tool === 'eraser') return [{ icon: mdiEraser, text: '点击擦除' }];
  if (tool === 'text') return [{ icon: mdiFormatText, text: '点击放置文本' }];
  if (tool === 'select') return [{ icon: mdiCursorDefault, text: '点击选择批注' }];
  return [{ icon: mdiVectorLine, text: '拖拽连接两块连线' }];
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
</script>

<style scoped>
.canvas-status-bar {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 12px;
  padding: 2px 12px;
  min-height: 24px;
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  background: rgb(var(--v-theme-surface));
  user-select: none;
}

.canvas-status-bar__count {
  font-weight: 500;
}

.canvas-status-bar__hint {
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
}

.canvas-status-bar__icon {
  margin-right: 3px;
  opacity: 0.8;
}
</style>
