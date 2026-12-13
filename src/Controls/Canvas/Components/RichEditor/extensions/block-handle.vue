<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { mdiPlus, mdiDragVerticalVariant } from '@mdi/js';
import {
  BlockHandleAdd,
  BlockHandleDraggable,
  BlockHandlePopup,
  BlockHandlePositioner,
  BlockHandleRoot,
} from 'prosekit/vue/block-handle';
import type { Editor } from '@prosekit/core';
import {
  createOverlayStoreResolver,
  createStoreResolver,
  getBlockRect,
  getScrollEl,
  getView,
  layoutToViewportX,
  layoutToViewportY,
} from './blockHandleUtils';
import { useHoverState } from './useHoverState';
import { useHoverUi } from './useHoverUi';
import { useBlockDrag } from './useBlockDrag';
import { activeHandleUuid } from './blockHandleOwner';

interface Props {
  dir?: 'ltr' | 'rtl';
  editor?: Editor | null;
  readOnly?: boolean;
}
const props = defineProps<Props>();

// BlockHandleStore 每编辑器独立，按实例闭包缓存解析
const getStore = createStoreResolver();
const getOverlayStore = createOverlayStoreResolver();

const { hoveredBlock, activeHover, handlePlacement, onBlockStateChange } = useHoverState(
  props.editor ?? null,
  props.dir ?? 'ltr',
  getStore,
  getOverlayStore,
);
const {
  highlightRect,
  highlightStyle,
  popupShiftPx,
  popupHShiftPx,
  popupKeep,
  handleVisible,
  onPopupEnter,
  onPopupLeave,
  suppressUI,
} = useHoverUi({
  editor: props.editor ?? null,
  hoveredBlock,
  activeHover,
  placement: handlePlacement,
});
const { isDragging, onDragPointerDown } = useBlockDrag({
  editor: props.editor ?? null,
  hoveredBlock,
  suppressUI,
});

// 拖滚动条时指针会滑出块行，原生 hover 扩展反复清/置 hover 会让 popup 与滚动条闪烁（force-hover 被反复加/清），
// 拖拽期间收起 popup，松开后由 hover 自然恢复
const scrollbarDragging = ref(false);
const showPopup = computed(() => handleVisible.value && !scrollbarDragging.value);

// setup 阶段 editor 尚未挂载、closest('.drag-wrapper') 为空，所以监听 editor 变化后再赋值
const blockUuid = ref<string | null>(null);
watch(
  () => props.editor,
  async () => {
    await nextTick();
    const wrapper = getView(props.editor)?.dom?.closest('.drag-wrapper') as HTMLElement | null;
    blockUuid.value = wrapper?.dataset.uuid ?? null;
  },
  { immediate: true },
);

// computed 会因 editor 引用不变而取到过期的 null，所以用函数实时查 DOM
const currentUuid = () =>
  getView(props.editor)?.dom?.closest('.drag-wrapper')?.dataset.uuid ?? null;

// 任一实例改 owner 时其余实例立即收到更新并收起自己，保证只显示最后激活的块；
// owner 每次 hover 换行都会变，未显示的块无事可做，先按自身显隐早返回，避免每块一次 closest
watch(activeHandleUuid, (ownerUuid) => {
  if (!ownerUuid || !showPopup.value) return;
  const uuid = currentUuid();
  if (uuid && ownerUuid !== uuid) suppressUI();
});

// 仅在确实显示时占有 owner，避免隐藏块残留占用
watch(showPopup, (visible) => {
  const uuid = currentUuid();
  if (visible && uuid) {
    activeHandleUuid.value = uuid;
  } else if (!visible && activeHandleUuid.value === uuid) {
    activeHandleUuid.value = null;
  }
});

// 卸载时释放 owner，避免残留 id 阻塞其他块
onUnmounted(() => {
  if (activeHandleUuid.value === currentUuid()) {
    activeHandleUuid.value = null;
  }
});

// popup 移到非首行时不盖 tm，所以经双 rAF 量取实际矩形判断遮挡后再派发
function popupOverlapsTm(): boolean {
  const dom = getView(props.editor)?.dom as HTMLElement | null;
  const wrapper = dom?.closest('.drag-wrapper') as HTMLElement | null;
  if (!wrapper) return false;
  // popup 已 Teleport 到 .canvas，此处全局查找
  const popup = document.querySelector<HTMLElement>('.block-handle-popup');
  const tm = wrapper.querySelector<HTMLElement>('.handle-tm');
  if (!popup || !tm) return false;
  const pr = popup.getBoundingClientRect();
  const tr = tm.getBoundingClientRect();
  if (pr.width <= 0 || pr.height <= 0 || tr.width <= 0 || tr.height <= 0) return false;
  return pr.left < tr.right && pr.right > tr.left && pr.top < tr.bottom && pr.bottom > tr.top;
}

let tmSyncRaf = 0;
function syncTmOverlap() {
  cancelAnimationFrame(tmSyncRaf);
  // popup 位置由 floating-ui 异步更新，所以双 rAF 确保量到最新位置
  tmSyncRaf = requestAnimationFrame(() => {
    tmSyncRaf = requestAnimationFrame(() => {
      const wrapper = getView(props.editor)?.dom?.closest('.drag-wrapper') as HTMLElement | null;
      const uuid = wrapper?.dataset.uuid ?? null;
      const open = !!showPopup.value && popupOverlapsTm();
      window.dispatchEvent(new CustomEvent('Mindrizzle:block-popup', { detail: { open, uuid } }));
    });
  });
}

// 桥接区必须恰好跨过 popup 与块之间的空隙：过宽会盖住紧贴 popup 的文字（左/上/下）或滚动条（右），
// 所以四侧都按实测空隙自适应；量不到时退回 CSS 的 48px 保守值（宁可闪灭也不能漏掉桥接）
const BRIDGE_OVERLAP = 2;
const BRIDGE_FALLBACK_DELAY_MS = 32;
let bridgeRaf = 0;
let bridgeFallbackTimer: ReturnType<typeof setTimeout> | null = null;

function cancelBridgeGap() {
  cancelAnimationFrame(bridgeRaf);
  bridgeRaf = 0;
  if (bridgeFallbackTimer) clearTimeout(bridgeFallbackTimer);
  bridgeFallbackTimer = null;
}

function measureBridgeGap() {
  if (!showPopup.value) return;
  const view = getView(props.editor);
  const wrapper = view?.dom?.closest('.drag-wrapper') as HTMLElement | null;
  const uuid = wrapper?.dataset.uuid;
  const popup = uuid
    ? document.querySelector<HTMLElement>(`.block-handle-popup[data-uuid="${uuid}"]`)
    : null;
  if (!wrapper || !popup) return;
  const pr = popup.getBoundingClientRect();
  if (pr.width <= 0 || pr.height <= 0) return;
  const wr = wrapper.getBoundingClientRect();
  const placement = handlePlacement.value;
  const hover = activeHover.value;
  const row =
    hover && (placement === 'top' || placement === 'bottom') ? getBlockRect(view, hover.pos) : null;
  const bridgeOf = (gap: number) => `${Math.max(Math.ceil(gap) + BRIDGE_OVERLAP, 1)}px`;
  popup.style.setProperty('--block-handle-bridge', bridgeOf(pr.left - wr.right));
  popup.style.setProperty('--block-handle-bridge-left', bridgeOf(wr.left - pr.right));
  if (!row) return;
  const verticalGap = placement === 'top' ? row.top - pr.bottom : pr.top - row.bottom;
  popup.style.setProperty('--block-handle-bridge-y', bridgeOf(verticalGap));
}

function syncBridgeGap() {
  if (!showPopup.value) {
    cancelBridgeGap();
    return;
  }
  cancelAnimationFrame(bridgeRaf);
  bridgeRaf = requestAnimationFrame(() => {
    bridgeRaf = 0;
    if (bridgeFallbackTimer) clearTimeout(bridgeFallbackTimer);
    bridgeFallbackTimer = null;
    measureBridgeGap();
  });
  // rAF 可用时取消兜底，内置预览不派发 rAF 时 32ms 后只补测一次
  if (bridgeFallbackTimer) return;
  bridgeFallbackTimer = setTimeout(() => {
    bridgeFallbackTimer = null;
    cancelAnimationFrame(bridgeRaf);
    bridgeRaf = 0;
    measureBridgeGap();
  }, BRIDGE_FALLBACK_DELAY_MS);
}

onUnmounted(cancelBridgeGap);

// tm 遮挡与桥接区宽度需随 hover 位置/显隐/放置方向/keepAlive 一起重算
watch([showPopup, activeHover, popupKeep, handlePlacement], () => {
  syncTmOverlap();
  syncBridgeGap();
});

// popup 上侧开启会盖住连接点曲别针，所以派发事件通知画布隐藏
watch([showPopup, handlePlacement], () => {
  const topOpen = !!showPopup.value && handlePlacement.value === 'top';
  window.dispatchEvent(
    new CustomEvent('Mindrizzle:block-popup-top', {
      detail: { open: topOpen },
    }),
  );
});

// 鼠标移向 popup 会经过上方组件、焦点被切走会让 popup 消失，所以派发"该块 popup 激活"让画布暂停 hover 聚焦
watch(showPopup, (visible) => {
  const wrapper = getView(props.editor)?.dom?.closest('.drag-wrapper') as HTMLElement | null;
  const uuid = wrapper?.dataset.uuid ?? null;
  // popup 关闭后桥接区消失，所以手动补上的滚动条 hover 必须一并撤回
  if (!visible) clearScrollbarHover();
  window.dispatchEvent(
    new CustomEvent('Mindrizzle:block-handle-active', {
      detail: { active: !!visible, uuid },
    }),
  );
});

// 滚动条是 overlay（原生已隐藏，offsetWidth-clientWidth 恒为 0），popup 压住滚动条时 wheel 滚不动，
// 按滚动条元素矩形判定并手动转发 delta
const LINE_HEIGHT = 16;
const barAt = (shell: Element, clientX: number, clientY: number): HTMLElement | null => {
  for (const bar of shell.querySelectorAll<HTMLElement>('.custom-scrollbar')) {
    const r = bar.getBoundingClientRect();
    // CSS zoom 下 BCR 是布局坐标、而 clientX/Y 是视觉坐标，所以矩形须换算到视觉空间再比较
    const left = layoutToViewportX(bar, r.left),
      right = layoutToViewportX(bar, r.right);
    const top = layoutToViewportY(bar, r.top),
      bottom = layoutToViewportY(bar, r.bottom);
    if (clientX >= left && clientX <= right && clientY >= top && clientY <= bottom) return bar;
  }
  return null;
};

const onPopupWheel = (e: WheelEvent) => {
  const scrollEl = getScrollEl(getView(props.editor));
  const shell = scrollEl?.closest('.editor-scroll-shell');
  if (!scrollEl || !shell) return;
  const bar = barAt(shell, e.clientX, e.clientY);
  if (!bar) return;
  // deltaMode 2 为整页、1 为行
  const extent = bar.classList.contains('custom-scrollbar-vertical')
    ? scrollEl.clientHeight
    : scrollEl.clientWidth;
  const unit = e.deltaMode === 2 ? extent : e.deltaMode === 1 ? LINE_HEIGHT : 1;
  if (bar.classList.contains('custom-scrollbar-vertical')) scrollEl.scrollTop += e.deltaY * unit;
  else scrollEl.scrollLeft += (e.deltaX || e.deltaY) * unit;
  e.preventDefault();
  e.stopPropagation();
};

// popup 向块方向伸 48px 的透明桥接区会盖住紧贴文本右缘的滚动条，CSS :hover 收不到，
// 指针在 popup（含桥接区）上时按矩形判定并手动补 hover
let hoveredBar: HTMLElement | null = null;
const clearScrollbarHover = () => {
  hoveredBar?.classList.remove('force-hover');
  hoveredBar = null;
};

const syncScrollbarHover = (clientX: number, clientY: number) => {
  const shell = getScrollEl(getView(props.editor))?.closest('.editor-scroll-shell');
  const next = shell ? barAt(shell, clientX, clientY) : null;
  if (next === hoveredBar) return;
  hoveredBar?.classList.remove('force-hover');
  next?.classList.add('force-hover');
  hoveredBar = next;
};

const onPopupPointerMove = (e: PointerEvent) => {
  // 坐标落在滚动条外（含清 hover 的 -9999 伪事件）时同样会清掉 class，所以无需 isTrusted 过滤
  syncScrollbarHover(e.clientX, e.clientY);
};

const onScrollbarDrag = (e: Event) => {
  const detail = (e as CustomEvent<{ active?: boolean; uuid?: string | null }>).detail;
  if (detail?.uuid && detail.uuid !== currentUuid()) return;
  scrollbarDragging.value = !!detail?.active;
  if (scrollbarDragging.value) clearScrollbarHover();
};
onMounted(() => window.addEventListener('Mindrizzle:scrollbar-drag', onScrollbarDrag));
onUnmounted(() => window.removeEventListener('Mindrizzle:scrollbar-drag', onScrollbarDrag));
</script>

<template>
  <!-- popup 在编辑器内受块层叠上下文限制，所以把含 provider 的 Root 整体 Teleport 到 .canvas：store context 不丢、
       且 reference 与 floating-ui 同处布局坐标空间（放 .canvas-container 会随缩放偏移） -->
  <Teleport v-if="!props.readOnly" to=".canvas">
    <BlockHandleRoot @state-change="onBlockStateChange">
      <BlockHandlePositioner
        :placement="handlePlacement"
        :hide="false"
        :data-owner="blockUuid"
        :class="[
          'block-handle-positioner',
          `placement-${handlePlacement}`,
          { interactive: showPopup },
        ]"
        :style="{
          '--block-handle-shift': popupShiftPx + 'px',
          '--block-handle-hshift': popupHShiftPx + 'px',
        }"
        @pointerenter="onPopupEnter"
        @pointerleave="onPopupLeave"
      >
        <BlockHandlePopup
          class="block-handle-popup"
          :data-uuid="blockUuid"
          :class="{
            'popup-keep': popupKeep,
            'forced-open': showPopup,
            'ui-hidden': !showPopup,
          }"
          @pointerenter="onPopupEnter"
          @pointerleave="
            onPopupLeave();
            clearScrollbarHover();
          "
          @pointermove="onPopupPointerMove"
          @wheel="onPopupWheel"
        >
          <BlockHandleAdd class="block-handle-btn">
            <v-icon :icon="mdiPlus" size="20" />
          </BlockHandleAdd>
          <BlockHandleDraggable
            class="block-handle-btn block-handle-drag"
            data-cursor="drag"
            @pointerdown.prevent="onDragPointerDown"
          >
            <v-icon :icon="mdiDragVerticalVariant" size="20" />
          </BlockHandleDraggable>
        </BlockHandlePopup>
      </BlockHandlePositioner>
    </BlockHandleRoot>
  </Teleport>

  <!-- .vdr 的 transform/overflow 会裁剪 fixed 高亮，所以 Teleport 到 body -->
  <Teleport to="body">
    <div
      v-if="highlightRect && !isDragging"
      class="block-handle-line-highlight"
      :class="`placement-${handlePlacement}`"
      :style="highlightStyle"
    />
  </Teleport>
</template>

<style scoped>
.block-handle-positioner {
  display: block;
  overflow: visible;
  width: min-content;
  height: min-content;
  /* z-index 仅对定位元素生效，所以显式 absolute；置 Z_LAYER.popup 保证在曲别针之上 */
  position: absolute;
  z-index: 1007;
  transition: transform 0.1s ease-out;
  pointer-events: none;
  inset: auto;
  /* floating-ui 默认 -8px 会左移，所以以 8px 抵消 */
  margin-left: 8px;
}

.block-handle-positioner.interactive {
  pointer-events: auto;
}

.block-handle-positioner.placement-right {
  margin-right: 8px;
}
.block-handle-positioner.placement-top {
  margin-left: 0;
  margin-top: 18px;
}

/* floating-ui 在 bottom 时下移，所以用负 margin-top 抵消并贴齐行底 */
.block-handle-positioner.placement-bottom {
  margin-left: 0;
  margin-top: -6px;
}

@media (prefers-reduced-motion: reduce) {
  .block-handle-positioner {
    transition: none;
  }
}

.block-handle-popup {
  background-color: color-mix(
    in srgb,
    rgb(var(--v-theme-surface)) 90%,
    rgb(var(--v-theme-on-surface)) 10%
  );
  border-radius: 6px;
  margin-right: 12px;
  align-items: center;
  gap: 2px;
  padding: 2px;
  pointer-events: auto;
  box-sizing: border-box;
  /* ProseKit 的 presence 在 hover 失效时会给内联 display:none，会让进出场动画被打断，
     所以 display 恒定为 inline-flex（floating-ui 也依赖真实尺寸），显隐交给下面的透明度过渡 */
  display: inline-flex !important;
  transition:
    opacity 0.12s ease,
    scale 0.12s ease,
    visibility 0.12s;
  transform-origin: var(--transform-origin, center);
  opacity: 1;
  scale: 1;
  position: relative;
  z-index: 1;
}

/* popup 与块间有空隙、鼠标经过会先触发失效清理，所以用伪元素向块方向扩展透明桥接区。
   桥接区**必须恰好跨过空隙**：过宽会盖住紧贴 popup 的文字（左/上/下）或文本右缘的滚动条（右）。
   故下方默认值只是「未量到空隙前」的保守兜底，真实尺寸由 syncBridgeGap() 实测后写入 CSS 变量。 */
.block-handle-popup::before {
  content: '';
  position: absolute;
  pointer-events: auto;
}
.block-handle-positioner.placement-top .block-handle-popup::before {
  left: 0;
  right: 0;
  top: 100%;
  height: var(--block-handle-bridge-y, 48px);
}
.block-handle-positioner.placement-bottom .block-handle-popup::before {
  left: 0;
  right: 0;
  bottom: 100%;
  height: var(--block-handle-bridge-y, 48px);
}
.block-handle-positioner.placement-right .block-handle-popup::before {
  top: 0;
  bottom: 0;
  right: 100%;
  width: var(--block-handle-bridge, 48px);
}
.block-handle-positioner.placement-left .block-handle-popup::before {
  top: 0;
  bottom: 0;
  left: 100%;
  width: var(--block-handle-bridge-left, 48px);
}

/* 滚动条使文本右缘左移、右侧 popup 偏移不对称，所以按滚动条宽度推回 */
.block-handle-positioner.placement-right .block-handle-popup {
  margin-right: 0;
  margin-left: -6px;
  transform: translateX(var(--block-handle-hshift, 0px));
}

.block-handle-positioner.placement-top .block-handle-popup {
  margin-right: 0;
  margin-bottom: 12px;
  border-bottom-left-radius: 0px;
  border-bottom-right-radius: 0px;
}

.block-handle-positioner.placement-bottom .block-handle-popup {
  margin-right: 0;
  border-top-left-radius: 0px;
  border-top-right-radius: 0px;
}

@media (prefers-reduced-motion: reduce) {
  .block-handle-popup {
    transition: none;
  }
}

.block-handle-popup[data-state='closed'] {
  opacity: 0;
  scale: 0.95;
  transition-duration: 0.15s;
}

/* hoverState 失效时 ProseKit 会隐藏 popup，所以强制显示以可点击 ADD/拖拽；
   不写 !important，否则会压掉过渡、进出场没有动画 */
.block-handle-popup.popup-keep {
  opacity: 1;
  scale: 1;
  visibility: visible;
  pointer-events: auto;
}

/* 行在容器外时 ProseKit 会置 data-state=closed，所以 handleVisible 时强制显示，位置由 popupShiftPx 贴回 */
.block-handle-popup.forced-open {
  opacity: 1;
  scale: 1;
  visibility: visible;
  pointer-events: auto;
}

/* display:none 会让尺寸变 0、floating-ui 在 0 与真实尺寸间跳变导致乱飞，所以用 visibility/opacity 隐藏；
   必须排在 popup-keep / forced-open 之后才能盖过它们，且不能用 !important（会禁用过渡） */
.block-handle-popup.ui-hidden {
  opacity: 0;
  scale: 0.95;
  visibility: hidden;
  pointer-events: none;
}

@starting-style {
  .block-handle-popup[data-state='open'] {
    opacity: 0;
    scale: 0.95;
  }
}

.block-handle-btn {
  position: relative;
  z-index: 1;
  min-height: 24px;
  min-width: 24px;
  height: 24px;
  width: 24px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  border-radius: 4px;
  color: rgba(var(--v-theme-on-surface), 0.38);
}

/* ProseKit 注入 44×44 ::before 会扩大热区致点击位置不符，所以禁用 */
.block-handle-btn::before,
.block-handle-btn::after {
  content: none !important;
}

.block-handle-btn:hover {
  background-color: rgba(var(--v-theme-on-surface), 0.1);
}

:root[class*='dark'] .block-handle-btn:hover {
  background-color: rgba(var(--v-theme-on-surface), 0.08);
}

.block-handle-drag {
  z-index: 1;
  cursor: grab;
}

.block-handle-drag:active {
  cursor: grabbing;
}

.block-handle-line-highlight {
  position: fixed;
  left: 0;
  top: 0;
  border-radius: 4px;
  background: rgba(var(--v-theme-primary), 0.07);
  box-shadow: inset 0 2px 0 0 rgba(var(--v-theme-primary), 0.45);
  pointer-events: none;
  /* 取 Z_LAYER.blockLineHighlight：要压过画布内容，但不能盖住画布右侧的格式模式选择器 */
  z-index: 1008;
}

/* placement-bottom 时强调小条翻转到下缘 */
.block-handle-line-highlight.placement-bottom {
  box-shadow: inset 0 -2px 0 0 rgba(var(--v-theme-primary), 0.45);
}

body.block-handle-dragging .block-handle-popup {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
body.block-handle-dragging .block-handle-line-highlight {
  display: none !important;
}

body.canvas-panning .block-handle-popup {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
body.canvas-panning .block-handle-line-highlight {
  display: none !important;
}
</style>
