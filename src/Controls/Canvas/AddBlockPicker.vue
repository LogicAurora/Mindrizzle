<template>
  <WheelPicker
    :options="options"
    :model-value="modelValue"
    :visible="visible"
    :expanded="isExpanded"
    :grid-open="isTouchGridOpen"
    :close-delay-ms="0"
    capture-collapsed-touch
    :hints="ADD_BLOCK_HINTS"
    @update:model-value="emit('update:modelValue', $event)"
    @pointerdown="onTouchPointerDown"
  />
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';

import WheelPicker from './Core/WheelPicker.vue';
import { isWheelShortcutLocked } from './Core/wheelShortcutLock.ts';
import { wrapWheelIndex, type WheelOption } from './Core/wheelSwitch.ts';

const props = defineProps<{
  options: readonly WheelOption[];
  modelValue: number;
  visible: boolean;
}>();

const emit = defineEmits<{ (e: 'update:modelValue', index: number): void }>();

const ADD_BLOCK_HINTS = ['滚轮：切换添加类型', '悬停或点击：展开全部类型'];

// 停手后弹窗自动收起，避免一直挡住右侧画布
const HIDE_DELAY_MS = 900;
const TOUCH_STEP_SIZE = 32;
const isWheelActive = ref(false);
// 触屏没有 hover，长按/滑动又容易被画布手势吞掉，所以点一下锚点也能展开图标网格
const isTouchGridOpen = ref(false);
let hideTimer = 0;
let touchPointerId: number | null = null;
let touchStartX = 0;
let touchStartY = 0;
let touchLastY = 0;
let touchOffsetY = 0;
let touchDidSwitch = false;

const isExpanded = computed(() => props.visible && isWheelActive.value);
// 点选网格项后收起，避免面板一直挡在画布右侧
watch(
  () => props.modelValue,
  () => {
    isTouchGridOpen.value = false;
  },
);

const scheduleHide = () => {
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    isWheelActive.value = false;
    hideTimer = 0;
  }, HIDE_DELAY_MS);
};

const onTouchPointerDown = (event: PointerEvent) => {
  if (event.pointerType !== 'touch') return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('.mode-wheel')) {
    scheduleHide();
    return;
  }
  if (isWheelActive.value) return;
  // 网格展开后锚点被网格内边距覆盖，点空白处也要能收起
  const isAnchorTap = !!target?.closest('.wheel-picker-anchor');
  const isGridBlankTap =
    isTouchGridOpen.value && !!target?.closest('.mode-grid') && !target?.closest('.mode-grid-item');
  if (!isAnchorTap && !isGridBlankTap) return;
  touchPointerId = event.pointerId;
  touchStartX = event.clientX;
  touchStartY = event.clientY;
  touchLastY = event.clientY;
  touchOffsetY = 0;
  touchDidSwitch = false;
  attachTouchTracking();
};

// 指针捕获在画布缩放时不可靠，滑动跟踪改挂 window 捕获阶段，手指移出 36px 锚点也能继续累计
const attachTouchTracking = () => {
  window.addEventListener('pointermove', onTouchPointerMove, true);
  window.addEventListener('pointerup', onTouchPointerEnd, true);
  window.addEventListener('pointercancel', onTouchPointerEnd, true);
};

const detachTouchTracking = () => {
  window.removeEventListener('pointermove', onTouchPointerMove, true);
  window.removeEventListener('pointerup', onTouchPointerEnd, true);
  window.removeEventListener('pointercancel', onTouchPointerEnd, true);
};

const onTouchPointerMove = (event: PointerEvent) => {
  if (event.pointerType !== 'touch' || event.pointerId !== touchPointerId) return;
  if (Math.abs(event.clientX - touchStartX) > Math.abs(event.clientY - touchStartY)) return;
  event.preventDefault();
  touchOffsetY += touchLastY - event.clientY;
  touchLastY = event.clientY;
  const steps = Math.trunc(touchOffsetY / TOUCH_STEP_SIZE);
  if (!steps) return;
  touchOffsetY -= steps * TOUCH_STEP_SIZE;
  touchDidSwitch = true;
  scheduleHide();
  isWheelActive.value = true;
  const direction = steps > 0 ? 1 : -1;
  emit(
    'update:modelValue',
    wrapWheelIndex(props.modelValue + direction * Math.abs(steps), props.options.length),
  );
};

const onTouchPointerEnd = (event: PointerEvent) => {
  if (event.pointerId !== touchPointerId) return;
  // 没到一格就松手视为点按：展开/收起图标网格，给触屏一条不依赖滑动的手动切换路径
  const isTap =
    event.type !== 'pointercancel' &&
    !touchDidSwitch &&
    Math.abs(touchOffsetY) < TOUCH_STEP_SIZE / 2;
  touchPointerId = null;
  touchOffsetY = 0;
  touchDidSwitch = false;
  detachTouchTracking();
  if (isTap) isTouchGridOpen.value = !isTouchGridOpen.value;
};

// 块内滚动容器优先消费滚轮，避免把阅读内容误当成切换添加类型；已滚到边界时把滚轮交还轮盘
const canConsumeWheel = (target: EventTarget | null, deltaY: number): boolean => {
  let el = target instanceof HTMLElement ? target : null;
  while (el && !el.classList.contains('canvas-container')) {
    if (el.classList.contains('custom-scrollbar')) return true;
    const style = getComputedStyle(el);
    const canScrollY =
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      el.scrollHeight > el.clientHeight + 1;
    if (canScrollY) {
      const atEnd = el.scrollTop >= el.scrollHeight - el.clientHeight - 1;
      const atStart = el.scrollTop <= 0;
      if (deltaY > 0 ? !atEnd : !atStart) return true;
    }
    const canScrollX =
      (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
      el.scrollWidth > el.clientWidth + 1;
    if (canScrollX) return true;
    el = el.parentElement;
  }
  return false;
};

// 展开后的连续滚动交给 WheelPicker；首次滚动由这里负责展开并切一格
const onWheel = (event: WheelEvent) => {
  if (!props.visible || isWheelShortcutLocked()) return;
  if (!(event.target as HTMLElement | null)?.closest('.canvas-container')) return;
  if (canConsumeWheel(event.target, event.deltaY)) return;
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  event.preventDefault();
  event.stopPropagation();
  isTouchGridOpen.value = false;
  scheduleHide();
  if (isWheelActive.value) return;
  isWheelActive.value = true;
  const direction = event.deltaY > 0 ? 1 : -1;
  emit('update:modelValue', wrapWheelIndex(props.modelValue + direction, props.options.length));
};

const onPointerDown = (event: PointerEvent) => {
  const target = event.target instanceof Element ? event.target : null;
  if (event.pointerType === 'touch' && target?.closest('.wheel-picker')) return;
  isWheelActive.value = false;
  isTouchGridOpen.value = false;
  touchPointerId = null;
  touchOffsetY = 0;
  touchDidSwitch = false;
  detachTouchTracking();
};

const onWindowBlur = () => {
  isWheelActive.value = false;
  isTouchGridOpen.value = false;
  detachTouchTracking();
};

onMounted(() => {
  window.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('wheel', onWheel, { passive: false, capture: true });
});

onUnmounted(() => {
  if (hideTimer) clearTimeout(hideTimer);
  hideTimer = 0;
  detachTouchTracking();
  window.removeEventListener('pointerdown', onPointerDown, true);
  window.removeEventListener('blur', onWindowBlur);
  window.removeEventListener('wheel', onWheel, true);
});
</script>
