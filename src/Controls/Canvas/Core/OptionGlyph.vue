<template>
  <span class="option-glyph" :style="{ '--option-glyph-size': glyphSize }">
    <span v-if="color && !custom" class="option-glyph-solid" :style="{ background: color }" />
    <v-icon v-else-if="icon" :icon="icon" :size="iconSize" :color="iconColor" />
    <span v-if="custom" class="option-glyph-dot" :style="{ background: color }" />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    icon?: string;
    color?: string;
    iconColor?: string;
    custom?: boolean;
    size?: number | string;
  }>(),
  { size: 20 },
);

const iconSize = computed(() => props.size);
const glyphSize = computed(() => (typeof props.size === 'number' ? `${props.size}px` : props.size));
</script>

<style scoped>
.option-glyph {
  position: relative;
  display: grid;
  place-items: center;
  flex: none;
  width: var(--option-glyph-size, 20px);
  height: var(--option-glyph-size, 20px);
}

.option-glyph-solid {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.24);
  box-sizing: border-box;
}

.option-glyph-dot {
  position: absolute;
  right: calc(var(--option-glyph-size, 20px) * -0.1);
  bottom: calc(var(--option-glyph-size, 20px) * -0.1);
  width: calc(var(--option-glyph-size, 20px) * 0.45);
  height: calc(var(--option-glyph-size, 20px) * 0.45);
  border-radius: 50%;
  border: 1.5px solid rgb(var(--v-theme-surface));
  box-sizing: border-box;
}
</style>
