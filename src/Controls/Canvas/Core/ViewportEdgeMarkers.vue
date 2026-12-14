<template>
  <svg
    class="viewport-edge-markers"
    :style="{ zIndex: Z_LAYER.viewportEdgeMarkers }"
    aria-hidden="true"
  >
    <rect
      class="edge-frame"
      :x="EDGE_MARKER_INSET"
      :y="EDGE_MARKER_INSET"
      :width="frameWidth"
      :height="frameHeight"
    />
    <path v-if="path" class="edge-markers" :d="path" />
    <path ref="previewPathEl" class="edge-markers edge-preview-markers" />
  </svg>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';

import { EDGE_MARKER_INSET, type EdgeMarkerViewport } from './edgeMarkerGeometry.ts';
import { Z_LAYER } from './zIndex.ts';

const props = defineProps<{
  path: string;
  viewport: EdgeMarkerViewport;
}>();

const frameWidth = computed(() => Math.max(props.viewport.width - EDGE_MARKER_INSET * 2, 0));
const frameHeight = computed(() => Math.max(props.viewport.height - EDGE_MARKER_INSET * 2, 0));

const previewPathEl = ref<SVGPathElement | null>(null);

// 加块预览位置随指针每帧变化，走响应式会让整棵画布重渲染，所以由画布侧直接写 d
const setPreviewPath = (d: string) => {
  previewPathEl.value?.setAttribute('d', d);
};

defineExpose({ setPreviewPath });
</script>

<style scoped>
.viewport-edge-markers {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
}

.edge-frame {
  fill: none;
  stroke: rgba(var(--v-theme-on-surface), 0.18);
  stroke-width: 2;
}

.edge-markers {
  fill: none;
  stroke: rgba(var(--v-theme-primary), 0.75);
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* 预览提示用副色区分：同一描边上可能同时有块方向提示 */
.edge-preview-markers {
  stroke: rgba(var(--v-theme-secondary), 0.95);
  stroke-width: 4;
}
</style>
