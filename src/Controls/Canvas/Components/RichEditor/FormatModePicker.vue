<template>
  <WheelPicker
    :options="modes"
    :model-value="modelValue"
    :visible="visible"
    :expanded="isExpanded"
    :z-index="zIndex"
    :hints="FORMAT_MODE_HINTS"
    @update:model-value="emit('update:modelValue', $event)"
    @update:popup-open="emit('update:popup-open', $event)"
  />
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';

import WheelPicker from '../../Core/WheelPicker.vue';
import { isWheelShortcutLocked } from '../../Core/wheelShortcutLock.ts';
import type { FormatMode } from './formatModes.ts';

const props = defineProps<{
  modes: readonly FormatMode[];
  modelValue: number;
  visible: boolean;
  zIndex?: number;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', index: number): void;
  (e: 'update:expanded', value: boolean): void;
  (e: 'update:popup-open', value: boolean): void;
}>();

const FORMAT_MODE_HINTS = [
  'Alt + 滚轮：切换格式模式',
  'Alt + Ctrl + 滚轮：调整当前模式细节',
  '按住 Alt 选中文字，松手后应用',
];

const isAltDown = ref(false);
const isCtrlDown = ref(false);
// 开始框选/点选时立即收起，避免弹窗盖住正在选中的文字；松开 Alt 后复位
const isDismissed = ref(false);

// Alt+Ctrl 保留给块下方的格式详情菜单，主轮盘此时不展开
const isExpanded = computed(
  () =>
    props.visible &&
    isAltDown.value &&
    !isCtrlDown.value &&
    !isDismissed.value &&
    !isWheelShortcutLocked(),
);
// 详情菜单需要据此让位，避免两个面板在同一列叠在一起
watch(isExpanded, (value) => emit('update:expanded', value), {
  immediate: true,
});
const onKeyDown = (event: KeyboardEvent) => {
  if (event.key === 'Control') {
    isCtrlDown.value = true;
    return;
  }
  if (event.key !== 'Alt') return;
  // 修饰键的重复 keydown 不能把已收起的弹窗重新打开
  if (event.repeat) return;
  // Alt+Ctrl 交给块下方的详情轮盘
  if (event.ctrlKey) return;
  isAltDown.value = true;
  isDismissed.value = false;
};

const onKeyUp = (event: KeyboardEvent) => {
  if (event.key === 'Control') {
    isCtrlDown.value = false;
    return;
  }
  if (event.key !== 'Alt') return;
  isAltDown.value = false;
  isDismissed.value = false;
};

const onPointerDown = () => {
  if (isExpanded.value) isDismissed.value = true;
};

// Alt + Tab 切走会收不到 keyup，窗口失焦时强制收起
const onWindowBlur = () => {
  isAltDown.value = false;
  isCtrlDown.value = false;
};

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('pointerdown', onPointerDown, true);
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('blur', onWindowBlur);
  window.removeEventListener('pointerdown', onPointerDown, true);
});
</script>
