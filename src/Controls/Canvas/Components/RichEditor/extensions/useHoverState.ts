import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { Editor } from '@prosekit/core';
import {
  getBlockEl,
  getBlockRect,
  getCanvasViewportGeometry,
  getCanvasZoom,
  getScrollEl,
  getVisibleBlockRectInViewport,
  findPositionerEl,
  getPopupHeight,
  getPopupWidth,
  getView,
  layoutToViewportSize,
  layoutToViewportX,
  layoutToViewportY,
  getRealPointer,
  viewportToLayout,
} from './blockHandleUtils';
import { bindEditorGlobalEvent } from './editorGlobalEvents';

export interface HoveredBlock {
  node: unknown;
  pos: number;
}

export function useHoverState(
  editor: Editor | null,
  dir: 'ltr' | 'rtl',
  getStore: (el?: Element | null) => any,
  getOverlayStore?: (el?: Element | null) => any,
) {
  // 拖拽/keepAlive 需拿最后一次 hover 的块作拖拽源，所以 hover 离开时不清空
  const hoveredBlock = ref<HoveredBlock | null>(null);
  const activeHover = ref<HoveredBlock | null>(null);

  // ProseKit 只认布局坐标、而真实指针是视口坐标，所以 zoom≠1 时拦下真实事件，改喂换算后的合成 pointermove
  const canvasZoom = ref(1);
  const placementVersion = ref(0);
  let placementScrollEl: HTMLElement | null = null;

  // hoveredBlock 是粘滞的（拖拽源要用），只有 popup 真正显示时才需要重算 placement
  const refreshPlacement = () => {
    if (activeHover.value) placementVersion.value += 1;
  };

  // 逐块读 computed style 会在新块挂载时把整个文档的样式重算一遍，所以只读按画布缓存的 zoom
  const syncCanvasZoom = () => {
    const next = getCanvasZoom(getView(editor));
    if (next === canvasZoom.value) return;
    canvasZoom.value = next;
    if (next === 1) stopKeepAlive();
    else if (activeHover.value) startKeepAlive();
  };

  // ProseKit 只给 pointermove 套了 throttle(200)，所以 pointermove/pointerenter 都发（后者另发 document 一份），否则 popup 位置滞后 200ms
  function forwardPointerMove(clientX: number, clientY: number, jitter = 0) {
    const view = getView(editor);
    const dom = view?.dom as HTMLElement | null;
    if (!view || !dom) return;
    const init: PointerEventInit = {
      bubbles: true,
      composed: true,
      cancelable: true,
      clientX: viewportToLayout(view, clientX) + jitter,
      clientY: viewportToLayout(view, clientY) + jitter,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
    };
    dom.dispatchEvent(new PointerEvent('pointermove', init));
    const enterInit: PointerEventInit = { ...init, bubbles: false };
    dom.dispatchEvent(new PointerEvent('pointerenter', enterInit));
    document.dispatchEvent(new PointerEvent('pointerenter', enterInit));
  }

  // stateChange 在缩放环境偶发滞后，所以用事件目标 + posAtDOM 自解析；
  // 调 elementFromPoint 会变成每块×每事件的强制布局，所以复用事件目标做 O(1) 判定
  function rowAtElement(hit: HTMLElement): { row: HoveredBlock; el: HTMLElement } | null {
    const view = getView(editor);
    const dom = view?.dom as HTMLElement | null;
    if (!view || !dom) return null;
    let el: HTMLElement = hit;
    while (el.parentElement && el.parentElement !== dom) el = el.parentElement;
    if (el.parentElement !== dom) return null;
    const at = view.posAtDOM(el, 0);
    const $pos = view.state.doc.resolve(at);
    const pos = $pos.depth === 0 ? at : $pos.before($pos.depth);
    const node = view.state.doc.nodeAt(pos);
    return node ? { row: { node, pos }, el } : null;
  }

  const HOVER_UI_SELECTOR =
    '.block-handle-popup, .block-handle-positioner, .floating-handle, .side-settings, .handle';

  const storeOf = () => getStore(findPositionerEl(getView(editor)));
  const overlayOf = () => getOverlayStore?.(findPositionerEl(getView(editor)));

  let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
  let jitterFlip = false;
  const stopKeepAlive = () => {
    if (keepAliveTimer) clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  };
  const startKeepAlive = () => {
    if (canvasZoom.value === 1 || keepAliveTimer) return;
    keepAliveTimer = setInterval(() => {
      if (document.body.classList.contains('canvas-panning')) return;
      const { x, y } = getRealPointer();
      if (Number.isNaN(x)) return;
      jitterFlip = !jitterFlip;
      forwardPointerMove(x, y, jitterFlip ? 0.4 : 0.8);
    }, 150);
  };

  // autoUpdate 会自行重算矩形，所以无需每个 pointermove 重设 hover 状态
  function makeRowAnchor(el: HTMLElement) {
    const getVisibleAnchor = () => {
      const view = getView(editor);
      const rect = getVisibleBlockRectInViewport(view, el);
      if (!view || !rect) return new DOMRect(0, 0, 0, 0);
      return new DOMRect(
        viewportToLayout(view, rect.left),
        viewportToLayout(view, rect.top),
        viewportToLayout(view, rect.width),
        viewportToLayout(view, rect.height),
      );
    };
    return {
      contextElement: el,
      getBoundingClientRect: getVisibleAnchor,
    };
  }

  // stateChange 不可靠，所以独立按指针位置自解析并直接写 store（同步派发 stateChange，拖拽源稳定）
  const HOVER_CLEAR_DELAY = 150;
  let hoverClearTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelHoverClear = () => {
    if (!hoverClearTimer) return;
    clearTimeout(hoverClearTimer);
    hoverClearTimer = null;
  };

  const onPointerResolve = (event: PointerEvent) => {
    if (!event.isTrusted) return;
    const dom = getView(editor)?.dom as HTMLElement | null;
    if (!dom) return;
    const target = event.target as HTMLElement | null;
    const hit = target && dom.contains(target) ? rowAtElement(target) : null;
    if (hit) {
      cancelHoverClear();
      // 同一行内移动不重设：refs 换新对象会让 placement、hoverUi 与 block-handle 的 watch 每帧重跑并强制测量
      if (activeHover.value?.pos === hit.row.pos) {
        // 但文档编辑后同一位置会换成新节点对象，不跟着更新会让拖拽源指向旧节点、删除范围错位
        if (hoveredBlock.value?.node !== hit.row.node) {
          hoveredBlock.value = hit.row;
          activeHover.value = hit.row;
        }
        return;
      }
      hoveredBlock.value = hit.row;
      activeHover.value = hit.row;
      startKeepAlive();
      storeOf()?.hoverState?.set(hit.row);
      overlayOf()?.setAnchorElement?.(makeRowAnchor(hit.el));
      return;
    }
    // 本实例没有显示中的 hover 时浮层不可能存在，省掉每块每次 pointermove 的 closest 多类名匹配
    if (!activeHover.value) return;
    // 指针在浮层（popup/手柄）上：保持 hover
    if (target?.closest?.(HOVER_UI_SELECTOR)) {
      cancelHoverClear();
      return;
    }
    // 立即清会让 popup 变 pointer-events:none、鼠标扫到空隙就上不去，所以延迟清空
    if (hoverClearTimer) return;
    hoverClearTimer = setTimeout(() => {
      hoverClearTimer = null;
      activeHover.value = null;
      stopKeepAlive();
    }, HOVER_CLEAR_DELAY);
  };

  const onZoomPointerMove = (event: PointerEvent) => {
    // 伪 pointermove 坐标是 -9999，所以不能当作指针位置
    if (!event.isTrusted || canvasZoom.value === 1) return;
    if (!getView(editor)?.dom) return;
    // 真实事件带视口坐标、且处理在合成事件之后会覆盖 popup 位置，所以须 stopPropagation（拖拽监听同节点捕获阶段，不受影响）
    event.stopPropagation();
    forwardPointerMove(event.clientX, event.clientY);
  };

  // 一次性监听里先同步 zoom 再决定是否重放（共享派发已按归属块过滤，无需再判 dom.contains）
  const onPointerMove = (event: PointerEvent) => {
    syncCanvasZoom();
    // 平移中 popup 被全局隐藏，逐帧重算 hover 与 popup 位置都是白工
    if (document.body.classList.contains('canvas-panning')) return;
    onZoomPointerMove(event);
    onPointerResolve(event);
  };

  const onCanvasTransform = () => {
    syncCanvasZoom();
    // 平移中 popup 已隐藏，落定时才需要按新位置重算 placement
    if (document.body.classList.contains('canvas-panning')) return;
    refreshPlacement();
  };

  let unbindPointer = () => {};
  let unbindTransform = () => {};
  let unbindResize = () => {};
  let unbindScroll = () => {};

  onMounted(() => {
    const entryDom = () => getView(editor)?.dom ?? null;
    unbindPointer = bindEditorGlobalEvent(
      window,
      'pointermove',
      {
        dom: entryDom,
        isActive: () => !!activeHover.value,
        onEvent: onPointerMove as (e: Event) => void,
      },
      { capture: true },
    );
    unbindTransform = bindEditorGlobalEvent(window, 'Mindrizzle:canvas-transform', {
      dom: entryDom,
      isActive: () => !!activeHover.value,
      onEvent: onCanvasTransform,
    });
    unbindResize = bindEditorGlobalEvent(window, 'resize', {
      dom: entryDom,
      isActive: () => !!activeHover.value,
      onEvent: refreshPlacement,
    });
    const scrollEl = getScrollEl(getView(editor));
    if (scrollEl) {
      placementScrollEl = scrollEl;
      placementScrollEl.addEventListener('scroll', refreshPlacement, { passive: true });
      unbindScroll = () => placementScrollEl?.removeEventListener('scroll', refreshPlacement);
    }
  });

  onUnmounted(() => {
    unbindPointer();
    unbindTransform();
    unbindResize();
    unbindScroll();
    cancelHoverClear();
    stopKeepAlive();
  });

  function onBlockStateChange(event: Event) {
    const detail = (event as CustomEvent).detail as HoveredBlock | null;
    // 拖拽需跨编辑器全局抑制 popup/高亮
    if (document.body.classList.contains('block-handle-dragging')) {
      activeHover.value = null;
      stopKeepAlive();
      return;
    }
    // 指针可能正停在 popup/手柄上，所以空 hover 不直接清空，显隐交给 onPointerResolve 管理
    if (!detail) {
      stopKeepAlive();
      return;
    }
    // 扩展会随指针在行内移动反复派发同一行，重复写 refs 会触发逐帧重算
    if (activeHover.value?.pos === detail.pos) return;
    activeHover.value = detail;
    hoveredBlock.value = detail;
    startKeepAlive();
  }

  // 留出 4px 余量，避免空间判断被边界像素误差影响
  const POPUP_GAP = 4;

  type PopupPlacement = 'left' | 'right' | 'top' | 'bottom';
  type PlacementSpaces = Record<PopupPlacement, number>;

  const horizontalPlacementOf = (view: any, fallback: 'left' | 'right'): 'left' | 'right' => {
    const editorDom = view?.dom as HTMLElement | null;
    const widget = editorDom?.closest('.drag-wrapper') as HTMLElement | null;
    const container = editorDom?.closest('.canvas-container') as HTMLElement | null;
    if (!widget || !container) return fallback;
    const widgetRect = widget.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const left = layoutToViewportX(view, widgetRect.left);
    const right = layoutToViewportX(view, widgetRect.right);
    return (left + right) / 2 < (containerRect.left + containerRect.right) / 2 ? 'right' : 'left';
  };

  const placementOrderOf = (view: any, fallback: 'left' | 'right'): PopupPlacement[] => {
    const preferred = horizontalPlacementOf(view, fallback);
    const opposite = preferred === 'left' ? 'right' : 'left';
    return [preferred, opposite, 'top', 'bottom'];
  };

  const prioritizeVisibleEdges = (
    full: DOMRect | null,
    clip: DOMRect,
    order: PopupPlacement[],
  ): PopupPlacement[] => {
    if (!full) return order;
    const clipped: PopupPlacement[] = [];
    if (full.top < clip.top) clipped.push('bottom');
    if (full.bottom > clip.bottom) clipped.push('top');
    if (full.left < clip.left) clipped.push('right');
    if (full.right > clip.right) clipped.push('left');
    return [...new Set([...clipped, ...order])];
  };

  const choosePlacement = (
    spaces: PlacementSpaces,
    needs: PlacementSpaces,
    order: PopupPlacement[],
  ): PopupPlacement => {
    const fitting = order.find((placement) => spaces[placement] >= needs[placement]);
    if (fitting) return fitting;
    return order.reduce((best, placement) =>
      spaces[placement] / needs[placement] > spaces[best] / needs[best] ? placement : best,
    );
  };

  const fullBlockRectInViewport = (view: any, pos: number): DOMRect | null => {
    const rect = getBlockRect(view, pos);
    if (!rect) return null;
    const left = layoutToViewportX(view, rect.left);
    const top = layoutToViewportY(view, rect.top);
    return new DOMRect(
      left,
      top,
      layoutToViewportSize(view, rect.width),
      layoutToViewportSize(view, rect.height),
    );
  };

  const handlePlacement = computed<'left' | 'right' | 'top' | 'bottom'>(() => {
    void placementVersion.value;
    const fallback: 'left' | 'right' = dir === 'rtl' ? 'right' : 'left';
    if (!hoveredBlock.value) return fallback;

    const view = getView(editor);
    if (!view) return fallback;
    const pos = hoveredBlock.value.pos;
    const element = getBlockEl(view, pos);
    if (!element) return fallback;
    const geometry = getCanvasViewportGeometry(view);
    const row = getVisibleBlockRectInViewport(view, element, geometry.clip);
    if (!row) return fallback;
    const { clip, viewport: popupBounds } = geometry;
    const needX = layoutToViewportSize(view, getPopupWidth(view)) + POPUP_GAP;
    const needY = layoutToViewportSize(view, getPopupHeight(view)) + POPUP_GAP;
    const spaces: PlacementSpaces = {
      left: row.left - popupBounds.left,
      right: popupBounds.right - row.right,
      top: row.top - popupBounds.top,
      bottom: popupBounds.bottom - row.bottom,
    };
    const needs: PlacementSpaces = {
      left: needX,
      right: needX,
      top: needY,
      bottom: needY,
    };
    return choosePlacement(
      spaces,
      needs,
      prioritizeVisibleEdges(
        fullBlockRectInViewport(view, pos),
        clip,
        placementOrderOf(view, fallback),
      ),
    );
  });

  return { hoveredBlock, activeHover, handlePlacement, onBlockStateChange };
}
