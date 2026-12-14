<template>
  <SideToolbar :visible="visible">
    <v-btn
      v-tooltip:left="'选择并编辑批注'"
      :color="colorOf('select')"
      :variant="variantOf('select')"
      :icon="mdiCursorDefault"
      size="small"
      @click="emit('set-tool', 'select')"
    />
    <v-btn
      v-tooltip:left="'自由绘制'"
      :color="colorOf('pen')"
      :variant="variantOf('pen')"
      :icon="mdiFountainPen"
      size="small"
      @click="emit('set-tool', 'pen')"
    />
    <v-btn
      v-tooltip:left="'擦除批注'"
      :color="colorOf('eraser')"
      :variant="variantOf('eraser')"
      :icon="mdiEraser"
      size="small"
      @click="emit('set-tool', 'eraser')"
    />
    <v-divider />
    <v-btn
      v-for="option in CONNECTOR_TOOLS"
      :key="option.value"
      v-tooltip:left="option.title"
      :color="colorOf(option.value)"
      :variant="variantOf(option.value)"
      :icon="option.icon"
      size="small"
      @click="emit('set-tool', option.value)"
    />
    <v-divider />
    <v-btn
      v-tooltip:left="'添加文本框'"
      :color="colorOf('text')"
      :variant="variantOf('text')"
      :icon="mdiFormatText"
      size="small"
      @click="emit('set-tool', 'text')"
    />
    <v-divider />
    <v-menu location="left" offset="8">
      <template #activator="{ props: colorProps }">
        <v-btn
          v-bind="colorProps"
          v-tooltip:left="'批注颜色'"
          class="annotation-color-btn"
          variant="text"
          size="small"
        >
          <span class="annotation-color-dot" :style="{ background: color }" />
        </v-btn>
      </template>
      <v-card class="annotation-menu-card">
        <div class="annotation-colors">
          <button
            v-for="swatch in ANNOTATION_COLORS"
            :key="swatch"
            type="button"
            class="annotation-color"
            :class="{ 'annotation-color--active': color === swatch }"
            :style="{ background: swatch }"
            :title="`颜色 ${swatch}`"
            @click="emit('set-color', swatch)"
          />
        </div>
      </v-card>
    </v-menu>
    <v-divider />
    <v-btn
      v-tooltip:left="'清空批注'"
      :disabled="count === 0"
      :icon="mdiDeleteSweep"
      color="error"
      variant="text"
      size="small"
      @click="emit('clear')"
    />
    <v-divider />
    <v-btn
      v-tooltip:left="'退出批注'"
      :icon="mdiClose"
      variant="text"
      size="small"
      @click="emit('exit')"
    />
    <v-btn
      v-if="isCompact && canShowPanel"
      v-tooltip:left="'批注参数'"
      :icon="mdiTune"
      variant="text"
      size="small"
      @click="compactPanelOpen = true"
    />
    <v-dialog v-if="isCompact" v-model="compactPanelOpen" max-width="360" scrollable>
      <AnnotationPanel
        v-if="canShowPanel"
        :selected="selected"
        :tool="tool"
        :color="color"
        :stroke-width="strokeWidth"
        :speed-enabled="speedEnabled"
        @set-color="emit('set-color', $event)"
        @set-stroke-width="emit('set-stroke-width', $event)"
        @set-speed-enabled="emit('set-speed-enabled', $event)"
        @update-selected="emit('update-selected', $event)"
        @clear-selection="emit('clear-selection')"
      />
    </v-dialog>
  </SideToolbar>
  <Teleport to=".canvas-container" defer>
    <!-- 参数卡片固定到画布顶部，不挤在右侧工具条旁边 -->
    <AnnotationPanel
      v-if="visible && !isCompact && canShowPanel"
      class="annotation-top-panel"
      :style="{ zIndex: Z_LAYER.formatModePicker }"
      :selected="selected"
      :tool="tool"
      :color="color"
      :stroke-width="strokeWidth"
      :speed-enabled="speedEnabled"
      @mousedown.stop
      @pointerdown.stop
      @click.stop
      @set-color="emit('set-color', $event)"
      @set-stroke-width="emit('set-stroke-width', $event)"
      @set-speed-enabled="emit('set-speed-enabled', $event)"
      @update-selected="emit('update-selected', $event)"
      @clear-selection="emit('clear-selection')"
    />
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import {
  mdiArrowTopRight,
  mdiClose,
  mdiCursorDefault,
  mdiDeleteSweep,
  mdiEraser,
  mdiFormatText,
  mdiFountainPen,
  mdiTune,
  mdiVectorCurve,
  mdiVectorLine,
} from '@mdi/js';

import AnnotationPanel from './AnnotationPanel.vue';
import SideToolbar from './Core/SideToolbar.vue';
import { Z_LAYER } from './Core/zIndex.ts';
import {
  DEFAULT_ANNOTATION_COLOR,
  type AnnotationItem,
  type AnnotationPatch,
  type AnnotationTool,
  type ConnectorShape,
} from './Core/annotationModel.ts';

const props = defineProps<{
  visible: boolean;
  tool: AnnotationTool;
  count: number;
  color: string;
  selected: AnnotationItem | null;
  strokeWidth: number;
  speedEnabled: boolean;
}>();

const emit = defineEmits<{
  'set-tool': [tool: AnnotationTool];
  'set-color': [color: string];
  'set-stroke-width': [width: number];
  'set-speed-enabled': [enabled: boolean];
  'update-selected': [patch: AnnotationPatch];
  'clear-selection': [];
  clear: [];
  exit: [];
}>();

const { xs: isCompact } = useDisplay();

const variantOf = (value: AnnotationTool): 'flat' | 'text' =>
  props.tool === value ? 'flat' : 'text';

const colorOf = (value: AnnotationTool): 'primary' | undefined =>
  props.tool === value ? 'primary' : undefined;

const canShowPanel = computed(() => props.selected !== null || props.tool === 'pen');
const compactPanelOpen = ref(false);

watch([isCompact, canShowPanel], () => {
  if (!isCompact.value || !canShowPanel.value) compactPanelOpen.value = false;
});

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

const CONNECTOR_TOOLS: { value: ConnectorShape; title: string; icon: string }[] = [
  { value: 'line', title: '直线连接', icon: mdiVectorLine },
  { value: 'arrow', title: '箭头连接', icon: mdiArrowTopRight },
  { value: 'curve', title: '曲线连接', icon: mdiVectorCurve },
];
</script>

<style scoped>
.annotation-colors {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
  padding: 4px 6px;
}

.annotation-color {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  cursor: pointer;
  border: 2px solid transparent;
  /* 色板要与浮层背景有边界，浅色块才不会糊成一片 */
  box-shadow: inset 0 0 0 1px rgb(var(--v-theme-on-surface) / 0.2);
}

.annotation-color--active {
  border-color: rgb(var(--v-theme-primary));
}

/* 与画布工具条的 small 图标按钮同宽，避免两条工具条一宽一窄 */
.annotation-color-btn {
  width: 28px;
  min-width: 28px;
  height: 28px;
  padding: 0;
}

.annotation-color-dot {
  display: block;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgb(var(--v-theme-on-surface) / 0.25);
}

.annotation-menu-card {
  padding: 6px;
}

/* 参数卡片固定到画布顶部居中，避免挤占右侧 28px 工具条列 */
.annotation-top-panel {
  position: absolute;
  top: 12px;
  left: 50%;
  width: 264px;
  max-width: calc(100% - 24px);
  max-height: 60vh;
  overflow-y: auto;
  transform: translateX(-50%);
}
</style>
