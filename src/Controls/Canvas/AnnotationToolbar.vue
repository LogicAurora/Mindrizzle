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
    <!-- 选中项与笔触参数直接铺在工具条左侧，不再藏进二级菜单 -->
    <AnnotationPanel
      v-if="!isCompact && canShowPanel"
      class="annotation-side-panel"
      :selected="selected"
      :tool="tool"
      :stroke-width="strokeWidth"
      :speed-enabled="speedEnabled"
      @set-color="emit('set-color', $event)"
      @set-stroke-width="emit('set-stroke-width', $event)"
      @set-speed-enabled="emit('set-speed-enabled', $event)"
      @update-selected="emit('update-selected', $event)"
      @clear-selection="emit('clear-selection')"
    />
    <!-- 窄屏下工具条只占一行，参数卡片改由 dialog 承载，避免盖住画布 -->
    <v-btn
      v-else-if="isCompact && canShowPanel"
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

/* 面板挂在 SideToolbar 左侧外，绝对定位避免把 28px 的图标列撑宽 */
.annotation-side-panel {
  position: absolute;
  top: 50%;
  right: calc(100% + 8px);
  width: 248px;
  max-height: 80vh;
  overflow-y: auto;
  transform: translateY(-50%);
}
</style>
