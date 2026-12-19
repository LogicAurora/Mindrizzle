<template>
  <WheelPicker
    :options="options"
    :model-value="modelValue"
    :visible="visible && !suppressed"
    :expanded="isExpanded"
    :grid-disabled="isColorPanelOpen"
    :z-index="zIndex ?? Z_LAYER.formatDetailPicker"
    placement="below"
    :hints="FORMAT_DETAIL_HINTS"
    @update:model-value="emit('update:modelValue', $event)"
    @pick-custom="openColorPicker"
    @update:popup-open="isPickerPopupOpen = $event"
  >
    <template #panel>
      <v-sheet
        v-if="isColorPanelOpen"
        class="format-color-panel"
        elevation="1"
        color="surface"
        rounded="lg"
        border
      >
        <v-color-input
          v-model="draftColor"
          density="compact"
          variant="outlined"
          hide-details
          color-pip
          pip-variant="flat"
          mode="hex"
          :modes="['hex']"
          @update:model-value="onColorInput"
        />
      </v-sheet>
    </template>
  </WheelPicker>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';

import WheelPicker from '../../Core/WheelPicker.vue';
import { isWheelShortcutLocked } from '../../Core/wheelShortcutLock.ts';
import type { WheelOption } from '../../Core/wheelSwitch.ts';
import { Z_LAYER } from '../../Core/zIndex.ts';

const props = defineProps<{
  options: readonly WheelOption[];
  modelValue: number;
  visible: boolean;
  suppressed?: boolean;
  zIndex?: number;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', index: number): void;
  (e: 'update:popup-open', value: boolean): void;
  (e: 'pick-custom-color', color: string): void;
}>();

const FORMAT_DETAIL_HINTS = [
  'Alt + Ctrl + 滚轮：切换当前细节',
  '悬停或点击：展开全部选项',
  '按住 Alt 选中文字，松手后应用',
];

const isAltDown = ref(false);
const isCtrlDown = ref(false);
const isColorPanelOpen = ref(false);
const isPickerPopupOpen = ref(false);
const draftColor = ref('');
const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

// Alt+Ctrl 一按下就展开详情轮盘，滚轮只负责切换；主选择器会在 Ctrl 按下时让位
const isExpanded = computed(
  () => props.visible && isAltDown.value && isCtrlDown.value && !isWheelShortcutLocked(),
);
const isPopupOpen = computed(() => isPickerPopupOpen.value || isColorPanelOpen.value);
watch(isPopupOpen, (value) => emit('update:popup-open', value), { immediate: true });

// 自定义颜色项不直接切换，改为展开取色面板
const openColorPicker = (index: number) => {
  draftColor.value = props.options[index]?.swatch ?? '';
  isColorPanelOpen.value = true;
};

// VColorInput 的输入框逐键回写，半成品色值不能带到画布上
const onColorInput = (value: string | null) => {
  if (!value || !HEX_COLOR_PATTERN.test(value)) return;
  emit('pick-custom-color', value);
};

// 组件可能在 Alt 已按住时才挂载，所以用事件自带的修饰键状态补齐另一侧
const onKeyDown = (event: KeyboardEvent) => {
  if (event.key === 'Alt') {
    isAltDown.value = true;
    if (event.ctrlKey) isCtrlDown.value = true;
  }
  if (event.key === 'Control') {
    isCtrlDown.value = true;
    if (event.altKey) isAltDown.value = true;
  }
};

const onKeyUp = (event: KeyboardEvent) => {
  if (event.key === 'Alt') isAltDown.value = false;
  if (event.key === 'Control') isCtrlDown.value = false;
};

const onPointerDown = (event: PointerEvent) => {
  isAltDown.value = false;
  isCtrlDown.value = false;
  // 取色器的菜单挂在 overlay 容器里，点它内部时面板必须继续展开
  const target = event.target instanceof Element ? event.target : null;
  if (!target?.closest('.format-color-panel, .wheel-picker-anchor, .v-overlay-container')) {
    isColorPanelOpen.value = false;
  }
};

const onWindowBlur = () => {
  isAltDown.value = false;
  isCtrlDown.value = false;
  isColorPanelOpen.value = false;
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

<style scoped>
/* 面板只能向画布内侧展开：右侧仅剩 12px，向外会被 .canvas-container 裁掉 */
.format-color-panel {
  position: absolute;
  z-index: 2;
  top: 50%;
  right: calc(100% + 8px);
  width: 184px;
  padding: 8px;
  box-sizing: border-box;
  transform: translateY(-50%);
}
</style>
