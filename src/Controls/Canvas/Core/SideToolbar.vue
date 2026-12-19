<template>
  <Teleport to=".canvas-container" defer>
    <v-sheet
      elevation="1"
      v-if="visible"
      class="side-toolbar"
      border
      rounded="lg"
      :style="{ zIndex: Z_LAYER.formatModePicker }"
      @mousedown.stop
      @pointerdown.stop
      @click.stop
    >
      <slot />
    </v-sheet>
  </Teleport>
</template>

<script setup lang="ts">
import { Z_LAYER } from './zIndex.ts';

defineProps<{ visible: boolean }>();
</script>

<style scoped>
/* 画布右侧中部是 AddBlockPicker（WheelPicker 锚点）的槽位，浮层工具条在同一位置接管这一列 */
.side-toolbar {
  position: absolute;
  top: 50%;
  right: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 4px;
  background: rgb(var(--v-theme-surface));
  transform: translateY(-50%);
  pointer-events: auto;
}

/* v-divider 默认 flex:1 且宽度 auto，在 align-items:center 的列里会塌成 0 宽，必须显式给宽度 */
.side-toolbar :deep(.v-divider) {
  width: 100%;
  flex: none;
  opacity: 0.3;
}

@media (max-width: 599px) {
  .side-toolbar {
    top: auto;
    right: 50%;
    /* 窄屏时让开底部居中的画布工具栏 */
    bottom: 60px;
    flex-direction: row;
    transform: translateX(50%);
  }

  .side-toolbar :deep(.v-divider) {
    width: 0;
    height: 20px;
    max-height: 20px;
    border-width: 0 0 0 thin;
  }
}
</style>
