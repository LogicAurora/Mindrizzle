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
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import { EDGE_MARKER_INSET, type EdgeMarkerViewport } from './edgeMarkerGeometry.ts';
import { Z_LAYER } from './zIndex.ts';

const props = defineProps<{
  path: string;
  viewport: EdgeMarkerViewport;
}>();

const frameWidth = computed(() => Math.max(props.viewport.width - EDGE_MARKER_INSET * 2, 0));
const frameHeight = computed(() => Math.max(props.viewport.height - EDGE_MARKER_INSET * 2, 0));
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
</style>
