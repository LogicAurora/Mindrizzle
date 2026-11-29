import { onMounted, onUnmounted, ref } from "vue";
import type { Ref } from "vue";
import type { Editor } from "@prosekit/core";
import { TextSelection } from "prosekit/pm/state";

import { getView, layoutToCanvasCss } from "./blockHandleUtils";
import { bindEditorGlobalEvent } from "./editorGlobalEvents";
import { uniqueClientRects } from "./textSelectionRects";
import type { TextRect } from "./textSelectionRects";

export type TextSelectionRect = TextRect;

const EMBED_SELECTOR = "[data-node-view-root]";
const EMBED_SPANNING_CLASS = "is-embed-spanning";

interface TextSelectionHighlightOptions {
  editor: Editor;
  scrollRef: Ref<HTMLElement | null | undefined>;
  isToolbarInteractionActive: () => boolean;
}

// 原生 ::selection 只能方角，所以按行取矩形、在编辑器外层自绘圆角高亮
export function useTextSelectionHighlight(options: TextSelectionHighlightOptions) {
  const { editor, scrollRef, isToolbarInteractionActive } = options;
  const rects = ref<TextSelectionRect[]>([]);
  let frame = 0;

  const elementOf = (node: Node): HTMLElement | null =>
    node instanceof HTMLElement ? node : node.parentElement;

  const isEmbeddedSelection = (range: Range): boolean =>
    !!elementOf(range.commonAncestorContainer)?.closest(EMBED_SELECTOR);

  // 节点视图根是 display:contents，自身没有盒子，只能按子元素并集取真实包围盒
  const boxOf = (el: HTMLElement): TextRect | null => {
    const boxes = Array.from(el.children)
      .map((child) => (child as HTMLElement).getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0);
    if (!boxes.length) return null;
    const left = Math.min(...boxes.map((rect) => rect.left));
    const top = Math.min(...boxes.map((rect) => rect.top));
    const right = Math.max(...boxes.map((rect) => rect.right));
    const bottom = Math.max(...boxes.map((rect) => rect.bottom));
    return { left, top, width: right - left, height: bottom - top };
  };

  // 只认被选区跨越的内嵌块：选区完全落在块内时仍交给块自己的原生选区
  const embedRectsInRange = (view: any, range: Range): TextRect[] =>
    Array.from((view.dom as HTMLElement).querySelectorAll<HTMLElement>(EMBED_SELECTOR))
      .filter((el) => range.intersectsNode(el) && !el.contains(range.commonAncestorContainer))
      .map(boxOf)
      .filter((rect): rect is TextRect => rect !== null);

  const isRectInside = (inner: TextRect, outer: TextRect): boolean => {
    const centerX = inner.left + inner.width / 2;
    const centerY = inner.top + inner.height / 2;
    return (
      centerX >= outer.left &&
      centerX <= outer.left + outer.width &&
      centerY >= outer.top &&
      centerY <= outer.top + outer.height
    );
  };

  const rangeFromEditorSelection = (view: any): Range | null => {
    const selection = view.state.selection;
    if (!(selection instanceof TextSelection) || selection.empty) return null;
    const start = view.domAtPos(selection.from);
    const end = view.domAtPos(selection.to);
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    if (!view.dom.contains(range.commonAncestorContainer) || isEmbeddedSelection(range))
      return null;
    return range;
  };

  const rangeOfSelection = (view: any): Range | null => {
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      if (view.dom.contains(range.commonAncestorContainer)) {
        // 嵌入块内部是原生控件，选区由浏览器自己画，再叠一层自绘会重影
        return isEmbeddedSelection(range) ? null : range;
      }
      return null;
    }
    // 焦点在工具栏时原生选区已折叠，才需要回退到编辑器内部选区；此分支会查全局取色弹层，放到后面省掉热路径
    const activeElement = document.activeElement;
    const isToolbarFocused =
      activeElement instanceof Element && !!activeElement.closest(".text-selection-toolbar");
    if (!isToolbarFocused && !isToolbarInteractionActive()) return null;
    return rangeFromEditorSelection(view);
  };

  // 矩形与滚动原点同在 BCR 布局空间，而高亮层在 .canvas 的 zoom 空间内，所以按 zoom 折成层内 CSS 长度
  const toLayerRects = (view: any, source: TextRect[], origin: DOMRect): TextRect[] =>
    source.map((rect) => ({
      left: layoutToCanvasCss(view, rect.left - origin.left),
      top: layoutToCanvasCss(view, rect.top - origin.top),
      width: layoutToCanvasCss(view, rect.width),
      height: layoutToCanvasCss(view, rect.height),
    }));

  const update = () => {
    frame = 0;
    const view = getView(editor);
    const scroll = scrollRef.value;
    const range = view && scroll ? rangeOfSelection(view) : null;
    if (!view || !scroll || !range) {
      if (rects.value.length) rects.value = [];
      view?.dom.classList.remove(EMBED_SPANNING_CLASS);
      return;
    }
    const embeds = embedRectsInRange(view, range);
    view.dom.classList.toggle(EMBED_SPANNING_CLASS, embeds.length > 0);
    const textRects = uniqueClientRects(range).filter(
      (rect) => !embeds.some((embed) => isRectInside(rect, embed)),
    );
    const merged = [...embeds, ...textRects].sort((a, b) => a.top - b.top || a.left - b.left);
    rects.value = toLayerRects(view, merged, scroll.getBoundingClientRect());
  };

  // selectionchange / scroll / resize 常同帧连发，合并到一帧只做一次 getClientRects
  const scheduleUpdate = () => {
    if (frame) return;
    frame = requestAnimationFrame(update);
  };

  let unbindSelection = () => {};
  let unbindResize = () => {};
  onMounted(() => {
    const entryDom = () => getView(editor)?.dom ?? null;
    // 选区/尺寸事件全局只挂一份，归属块按选区锚点反查；本块还留着高亮时需要跟着清掉
    const entry = {
      dom: entryDom,
      isActive: () => rects.value.length > 0,
      onEvent: scheduleUpdate,
    };
    unbindSelection = bindEditorGlobalEvent(document, "selectionchange", entry);
    unbindResize = bindEditorGlobalEvent(window, "resize", entry, { passive: true });
    // 块内滚动不冒泡，所以直接挂滚动容器；画布平移时选区与滚动原点同步位移、相对位置不变，无需全局 scroll
    scrollRef.value?.addEventListener("scroll", scheduleUpdate, { passive: true });
  });

  onUnmounted(() => {
    unbindSelection();
    unbindResize();
    scrollRef.value?.removeEventListener("scroll", scheduleUpdate);
    getView(editor)?.dom.classList.remove(EMBED_SPANNING_CLASS);
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  });

  return { rects, refresh: scheduleUpdate };
}
