<template>
  <v-card class="annotation-panel" variant="flat" border rounded="lg">
    <template v-if="selected">
      <div class="annotation-panel__head">
        <span class="annotation-panel__title">{{ titleOf(selected) }}</span>
        <v-btn
          v-tooltip:left="'取消选择'"
          :icon="mdiClose"
          variant="text"
          size="x-small"
          density="comfortable"
          @click="emit('clear-selection')"
        />
      </div>
      <div class="annotation-panel__field">
        <span class="annotation-panel__label">颜色</span>
        <div class="annotation-colors">
          <button
            v-for="swatch in ANNOTATION_COLORS"
            :key="`selected-${swatch}`"
            type="button"
            class="annotation-color"
            :class="{ 'annotation-color--active': selected.color === swatch }"
            :style="{ background: swatch }"
            :title="`颜色 ${swatch}`"
            @click="emit('set-color', swatch)"
          />
        </div>
      </div>
      <template v-if="selected.kind === 'stroke'">
        <div class="annotation-panel__section">
          <div class="annotation-panel__field">
            <span class="annotation-panel__label">粗细</span>
            <v-slider
              class="annotation-panel__slider"
              :model-value="selected.width ?? strokeWidth"
              :min="1"
              :max="12"
              :step="1"
              hide-details
              density="compact"
              color="primary"
              @update:model-value="onSelectedStrokeWidthInput"
            />
            <span class="annotation-panel__value">{{ selected.width ?? strokeWidth }}px</span>
          </div>
          <div class="annotation-panel__field">
            <span class="annotation-panel__label">透明度</span>
            <v-slider
              class="annotation-panel__slider"
              :model-value="selected.opacity ?? 1"
              :min="0.1"
              :max="1"
              :step="0.1"
              hide-details
              density="compact"
              color="primary"
              @update:model-value="onSelectedOpacityInput"
            />
            <span class="annotation-panel__value">{{ percentOf(selected.opacity ?? 1) }}</span>
          </div>
        </div>
      </template>
      <template v-else-if="selected.kind === 'connector'">
        <div class="annotation-panel__section">
          <div class="annotation-panel__row">
            <span class="annotation-panel__label">起点</span>
            <v-btn
              v-for="option in ANCHOR_OPTIONS"
              :key="`from-${option.value}`"
              v-tooltip:left="`起点${option.title}`"
              :color="(selected.fromAnchor ?? 'auto') === option.value ? 'primary' : undefined"
              :icon="option.icon"
              variant="text"
              size="x-small"
              density="comfortable"
              @click="emit('update-selected', { fromAnchor: option.value })"
            />
          </div>
          <div class="annotation-panel__row">
            <span class="annotation-panel__label">终点</span>
            <v-btn
              v-for="option in ANCHOR_OPTIONS"
              :key="`to-${option.value}`"
              v-tooltip:left="`终点${option.title}`"
              :color="(selected.toAnchor ?? 'auto') === option.value ? 'primary' : undefined"
              :icon="option.icon"
              variant="text"
              size="x-small"
              density="comfortable"
              @click="emit('update-selected', { toAnchor: option.value })"
            />
          </div>
          <template v-if="selected.shape === 'curve'">
            <div class="annotation-panel__row">
              <span class="annotation-panel__label">弯曲</span>
              <v-btn
                v-for="option in BEND_OPTIONS"
                :key="option.value"
                v-tooltip:left="option.title"
                :color="(selected.bend ?? 'auto') === option.value ? 'primary' : undefined"
                :icon="option.icon"
                variant="text"
                size="x-small"
                density="comfortable"
                @click="emit('update-selected', { bend: option.value })"
              />
            </div>
            <div class="annotation-panel__field">
              <span class="annotation-panel__label">弧度</span>
              <v-slider
                class="annotation-panel__slider"
                :model-value="selected.curvature ?? DEFAULT_CURVATURE"
                :min="MIN_CURVATURE"
                :max="1"
                :step="0.1"
                hide-details
                density="compact"
                color="primary"
                @update:model-value="onCurvatureInput"
              />
            </div>
          </template>
        </div>
      </template>
      <template v-else-if="selected.kind === 'text'">
        <div class="annotation-panel__section">
          <v-textarea
            v-model="selected.text"
            label="文本框文本"
            class="annotation-textarea"
            variant="outlined"
            density="compact"
            rows="3"
            hide-details
            placeholder="输入文本"
            @input="onTextContentInput"
          />
          <div class="annotation-panel__row">
            <span class="annotation-panel__label">字号</span>
            <v-btn
              v-for="size in FONT_SIZE_OPTIONS"
              :key="size"
              :color="
                (selected.fontSize ?? DEFAULT_TEXT_FONT_SIZE) === size ? 'primary' : undefined
              "
              variant="text"
              size="x-small"
              density="comfortable"
              @click="emit('update-selected', { fontSize: size })"
            >
              {{ size }}
            </v-btn>
          </div>
          <div class="annotation-panel__field">
            <span class="annotation-panel__label">宽度</span>
            <v-slider
              class="annotation-panel__slider"
              :model-value="selected.width ?? DEFAULT_TEXT_WIDTH"
              :min="120"
              :max="480"
              :step="20"
              hide-details
              density="compact"
              color="primary"
              @update:model-value="onTextWidthInput"
            />
            <span class="annotation-panel__value">{{ selected.width ?? DEFAULT_TEXT_WIDTH }}</span>
          </div>
          <div class="annotation-panel__field">
            <span class="annotation-panel__label">旋转</span>
            <v-slider
              class="annotation-panel__slider"
              :model-value="((selected.rotation ?? 0) * 180) / Math.PI"
              :min="-180"
              :max="180"
              :step="5"
              hide-details
              density="compact"
              color="primary"
              @update:model-value="onTextRotationInput"
            />
            <span class="annotation-panel__value">
              {{ Math.round(((selected.rotation ?? 0) * 180) / Math.PI) }}°
            </span>
          </div>
        </div>
      </template>
    </template>
    <template v-else-if="tool === 'pen'">
      <div class="annotation-panel__head">
        <span class="annotation-panel__title">笔触</span>
        <span class="annotation-panel__stroke-sample">
          <span :style="{ height: `${strokeWidth}px`, background: color }" />
        </span>
        <span class="annotation-panel__value">{{ strokeWidth }}px</span>
      </div>
      <div class="annotation-panel__field">
        <span class="annotation-panel__label">粗细</span>
        <v-slider
          class="annotation-panel__slider"
          :model-value="strokeWidth"
          :min="1"
          :max="12"
          :step="1"
          hide-details
          density="compact"
          color="primary"
          @update:model-value="onStrokeWidthInput"
        />
      </div>
      <div class="annotation-panel__field">
        <span class="annotation-panel__label">速度粗细</span>
        <v-switch
          class="annotation-panel__switch"
          :model-value="speedEnabled"
          hide-details
          density="compact"
          color="primary"
          inset
          @update:model-value="onPressureInput"
        />
      </div>
    </template>
  </v-card>
</template>

<script setup lang="ts">
import {
  mdiArrowDownBold,
  mdiArrowLeftBold,
  mdiArrowLeftRight,
  mdiArrowRightBold,
  mdiArrowUpBold,
  mdiArrowUpDown,
  mdiAutoFix,
  mdiClose,
} from '@mdi/js';

import {
  DEFAULT_ANNOTATION_COLOR,
  DEFAULT_CURVATURE,
  DEFAULT_TEXT_FONT_SIZE,
  DEFAULT_TEXT_WIDTH,
  type AnchorSide,
  type AnnotationItem,
  type AnnotationPatch,
  type AnnotationTool,
  type ConnectorStyle,
} from './Core/annotationModel.ts';

const props = defineProps<{
  selected: AnnotationItem | null;
  tool: AnnotationTool;
  color: string;
  strokeWidth: number;
  speedEnabled: boolean;
}>();

const emit = defineEmits<{
  'set-color': [color: string];
  'set-stroke-width': [width: number];
  'set-speed-enabled': [enabled: boolean];
  'update-selected': [patch: AnnotationPatch];
  'clear-selection': [];
}>();

const ANNOTATION_COLORS = [
  DEFAULT_ANNOTATION_COLOR,
  '#f97316',
  '#f59e0b',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#6b7280',
];

const MIN_CURVATURE = 0.1;
const FONT_SIZE_OPTIONS = [12, 16, 20, 24, 32];

const ANCHOR_OPTIONS: { value: AnchorSide; title: string; icon: string }[] = [
  { value: 'auto', title: '自动', icon: mdiAutoFix },
  { value: 'top', title: '上边', icon: mdiArrowUpBold },
  { value: 'right', title: '右边', icon: mdiArrowRightBold },
  { value: 'bottom', title: '下边', icon: mdiArrowDownBold },
  { value: 'left', title: '左边', icon: mdiArrowLeftBold },
];

const BEND_OPTIONS: { value: NonNullable<ConnectorStyle['bend']>; title: string; icon: string }[] =
  [
    { value: 'auto', title: '自动弯曲', icon: mdiAutoFix },
    { value: 'horizontal', title: '水平出弯', icon: mdiArrowLeftRight },
    { value: 'vertical', title: '垂直出弯', icon: mdiArrowUpDown },
  ];

const titleOf = (item: AnnotationItem): string => {
  if (item.kind === 'connector') return '连接线';
  if (item.kind === 'text') return '文本框';
  return '笔迹';
};

const percentOf = (value: number): string => `${Math.round(value * 100)}%`;

const onCurvatureInput = (value: number) => emit('update-selected', { curvature: value });
const onStrokeWidthInput = (value: number) => emit('set-stroke-width', value);
const onPressureInput = (value: boolean | null) => emit('set-speed-enabled', value === true);
const onSelectedStrokeWidthInput = (value: number) => emit('update-selected', { width: value });
const onSelectedOpacityInput = (value: number) => emit('update-selected', { opacity: value });
const onTextWidthInput = (value: number) => emit('update-selected', { width: value });
const onTextRotationInput = (value: number) =>
  emit('update-selected', { rotation: (value * Math.PI) / 180 });

const onTextContentInput = (event: Event) => {
  emit('update-selected', { text: (event.target as HTMLTextAreaElement).value });
};
</script>

<style scoped>
.annotation-panel {
  padding: 8px 12px 10px;
}

.annotation-panel__head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 24px;
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px solid rgb(var(--v-theme-on-surface) / 0.08);
  white-space: nowrap;
}

.annotation-panel__title {
  flex: 1;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.annotation-panel__stroke-sample {
  display: flex;
  align-items: center;
  width: 44px;
  height: 16px;
}

.annotation-panel__stroke-sample span {
  width: 100%;
  border-radius: 999px;
}

.annotation-colors {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
}

.annotation-color {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  cursor: pointer;
  border: 2px solid transparent;
  /* 色板要与浮层背景有边界，浅色块才不会糊成一片 */
  box-shadow: inset 0 0 0 1px rgb(var(--v-theme-on-surface) / 0.2);
  transition: transform 0.12s ease;
}

.annotation-color:hover {
  transform: scale(1.15);
}

.annotation-color--active {
  border-color: rgb(var(--v-theme-primary));
}

.annotation-panel__section {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 8px;
  margin-top: 6px;
  border-top: 1px solid rgb(var(--v-theme-on-surface) / 0.08);
}

.annotation-textarea {
  margin-bottom: 4px;
}

.annotation-panel__row {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 28px;
}

.annotation-panel__row :deep(.v-btn) {
  flex: 0 1 36px;
  min-width: 0;
  height: 26px;
}

.annotation-panel__field {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 28px;
}

.annotation-panel__label {
  flex: none;
  width: 48px;
  font-size: 0.7rem;
  opacity: 0.7;
}

.annotation-panel__value {
  flex: none;
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
  opacity: 0.7;
  white-space: nowrap;
}

.annotation-panel__slider {
  flex: 1;
  min-width: 0;
}

.annotation-panel__switch {
  flex: none;
  margin: -8px 0 -8px -4px;
}
</style>
