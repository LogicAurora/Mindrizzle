import type { CanvasTransform } from '../../../utils/canvasCoords.ts';

// 视口外块方向提示的纯几何：content 矩形 → 容器描边上的弧长区间，不依赖 DOM

export interface EdgeMarkerRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EdgeMarkerViewport {
  width: number;
  height: number;
}

export interface EdgeFrame {
  width: number;
  height: number;
  rectW: number;
  rectH: number;
  perimeter: number;
  view: { left: number; top: number; right: number; bottom: number };
  centerX: number;
  centerY: number;
}

interface Span {
  start: number;
  end: number;
}

// 描边贴容器边缘，内缩避免线宽被裁成半像素
export const EDGE_MARKER_INSET = 2;
// 相邻提示过近时并成一段，减少碎线并控制 path 节点数
const MERGE_GAP = 6;
// 短于该值的夹角映射到周长后几乎不可见，直接丢弃
const MIN_SPAN_PX = 0.5;

const TAU = Math.PI * 2;

// 视口内容范围由 pan/zoom/origin 反解，块的可见性判定与角度计算全在此坐标系
export const createEdgeFrame = (
  transform: CanvasTransform,
  viewport: EdgeMarkerViewport,
): EdgeFrame => {
  const left = (-transform.pan.x - transform.origin.x) / transform.zoom;
  const top = (-transform.pan.y - transform.origin.y) / transform.zoom;
  const right = left + viewport.width / transform.zoom;
  const bottom = top + viewport.height / transform.zoom;
  const rectW = viewport.width - EDGE_MARKER_INSET * 2;
  const rectH = viewport.height - EDGE_MARKER_INSET * 2;
  return {
    width: viewport.width,
    height: viewport.height,
    rectW,
    rectH,
    perimeter: 2 * (rectW + rectH),
    view: { left, top, right, bottom },
    centerX: (left + right) / 2,
    centerY: (top + bottom) / 2,
  };
};

const isBlockOnScreen = (block: EdgeMarkerRect, view: EdgeFrame['view']): boolean =>
  block.x < view.right &&
  block.x + block.w > view.left &&
  block.y < view.bottom &&
  block.y + block.h > view.top;

// atan2 的值域在 ±π 处断裂，块跨过该方向时需先把角差折回 (-π, π]
const unwrapDelta = (angle: number, base: number): number => {
  const delta = angle - base;
  if (delta > Math.PI) return delta - TAU;
  if (delta <= -Math.PI) return delta + TAU;
  return delta;
};

// 视口外的矩形必落在中心的某一半平面内，张角小于 π，故取各角相对基准角的最小/最大偏移即可
const blockAngleRange = (
  block: EdgeMarkerRect,
  centerX: number,
  centerY: number,
): [number, number] => {
  const right = block.x + block.w;
  const bottom = block.y + block.h;
  const base = Math.atan2(block.y - centerY, block.x - centerX);
  const deltas = [
    0,
    unwrapDelta(Math.atan2(block.y - centerY, right - centerX), base),
    unwrapDelta(Math.atan2(bottom - centerY, right - centerX), base),
    unwrapDelta(Math.atan2(bottom - centerY, block.x - centerX), base),
  ];
  let low = 0;
  let high = 0;
  for (const delta of deltas) {
    if (delta < low) low = delta;
    if (delta > high) high = delta;
  }
  return [base + low, base + high];
};

// 以容器中心为极点把方向角解到描边上：0 = 左上角，顺时针增长
const perimeterParam = (angle: number, frame: EdgeFrame): number => {
  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);
  const halfW = frame.rectW / 2;
  const halfH = frame.rectH / 2;
  const scaleX = dirX !== 0 ? (dirX > 0 ? halfW / dirX : -halfW / dirX) : Infinity;
  const scaleY = dirY !== 0 ? (dirY > 0 ? halfH / dirY : -halfH / dirY) : Infinity;
  if (scaleX <= scaleY) {
    const y = frame.height / 2 + dirY * scaleX;
    if (dirX > 0) return frame.rectW + (y - EDGE_MARKER_INSET);
    return frame.rectW * 2 + frame.rectH + (frame.height - EDGE_MARKER_INSET - y);
  }
  const x = frame.width / 2 + dirX * scaleY;
  if (dirY > 0) return frame.rectW + frame.rectH + (frame.width - EDGE_MARKER_INSET - x);
  return x - EDGE_MARKER_INSET;
};

const mergeSpans = (spans: Span[]): Span[] => {
  if (spans.length < 2) return spans;
  spans.sort((first, second) => first.start - second.start);
  const merged: Span[] = [spans[0]];
  for (let i = 1; i < spans.length; i++) {
    const last = merged[merged.length - 1];
    const span = spans[i];
    if (span.start <= last.end + MERGE_GAP) {
      last.end = Math.max(last.end, span.end);
    } else {
      merged.push(span);
    }
  }
  return merged;
};

const collectSpans = (blocks: readonly EdgeMarkerRect[], frame: EdgeFrame): Span[] => {
  const spans: Span[] = [];
  for (const block of blocks) {
    if (isBlockOnScreen(block, frame.view)) continue;
    const [low, high] = blockAngleRange(block, frame.centerX, frame.centerY);
    const start = perimeterParam(low, frame);
    const end = perimeterParam(high, frame);
    // 角度区间跨过参数 0（左上角）会得到 start>end，拆成两段让折线绕过角落
    if (end >= start) {
      spans.push({ start, end });
    } else {
      spans.push({ start, end: frame.perimeter }, { start: 0, end });
    }
  }
  return mergeSpans(spans);
};

const paramPoint = (param: number, frame: EdgeFrame): { x: number; y: number } => {
  const { rectW, rectH, width, height } = frame;
  const inset = EDGE_MARKER_INSET;
  if (param <= rectW) return { x: inset + param, y: inset };
  if (param <= rectW + rectH) return { x: width - inset, y: inset + param - rectW };
  if (param <= rectW * 2 + rectH) {
    return { x: width - inset - (param - rectW - rectH), y: height - inset };
  }
  return { x: inset, y: height - inset - (param - rectW * 2 - rectH) };
};

const pointText = (point: { x: number; y: number }): string =>
  `${point.x.toFixed(1)} ${point.y.toFixed(1)}`;

const spanPath = (start: number, end: number, frame: EdgeFrame): string => {
  const corners = [frame.rectW, frame.rectW + frame.rectH, frame.rectW * 2 + frame.rectH];
  let path = `M${pointText(paramPoint(start, frame))}`;
  for (const corner of corners) {
    if (corner > start && corner < end) path += `L${pointText(paramPoint(corner, frame))}`;
  }
  return `${path}L${pointText(paramPoint(end, frame))}`;
};

const spansToPath = (spans: Span[], frame: EdgeFrame): string => {
  const parts: string[] = [];
  for (const span of spans) {
    const start = Math.max(span.start, 0);
    const end = Math.min(span.end, frame.perimeter);
    if (end - start < MIN_SPAN_PX) continue;
    parts.push(spanPath(start, end, frame));
  }
  return parts.join('');
};

/** 把所有视口外块的方向区间合并后转成一条 SVG path（多段折线用 M 分隔） */
export const buildEdgeMarkerPath = (
  blocks: readonly EdgeMarkerRect[],
  frame: EdgeFrame,
): string => {
  if (frame.rectW <= 0 || frame.rectH <= 0) return '';
  return spansToPath(collectSpans(blocks, frame), frame);
};

/** 单个矩形（加块预览）在描边上的方向提示，矩形已与视口相交时为空串 */
export const buildRectEdgeMarkerPath = (rect: EdgeMarkerRect, frame: EdgeFrame): string => {
  if (frame.rectW <= 0 || frame.rectH <= 0) return '';
  return spansToPath(collectSpans([rect], frame), frame);
};
