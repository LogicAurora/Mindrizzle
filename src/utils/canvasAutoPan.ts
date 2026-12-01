import { ref } from "vue";

import { getSetting, setSetting } from "./settingsStore";

export const CANVAS_AUTO_PAN_SETTING_KEY = "canvas-auto-pan";

export interface CanvasAutoPanPreference {
  // 边缘触发宽度：指针进入画布边缘多少像素内开始平移，越大越早触发
  edge: number;
  // 每帧最大平移像素
  speed: number;
}

export const CANVAS_AUTO_PAN_RANGE = {
  edge: { min: 8, max: 120, step: 4 },
  speed: { min: 1, max: 16, step: 1 },
} as const;

// 每帧 8px 会被感知为突然滚动，所以默认取 6px
export const DEFAULT_CANVAS_AUTO_PAN: CanvasAutoPanPreference = { edge: 32, speed: 6 };

export const canvasAutoPan = ref<CanvasAutoPanPreference>({ ...DEFAULT_CANVAS_AUTO_PAN });

function clampToRange(value: number, range: { min: number; max: number }) {
  return Math.min(Math.max(Math.round(value), range.min), range.max);
}

// 设置可能来自旧版本或被手改，读回时统一钳制，避免极端值让画布无法停在边缘
function normalizeCanvasAutoPan(value: unknown): CanvasAutoPanPreference | null {
  if (!value || typeof value !== "object") return null;
  const { edge, speed } = value as Partial<CanvasAutoPanPreference>;
  if (typeof edge !== "number" || typeof speed !== "number") return null;
  if (!Number.isFinite(edge) || !Number.isFinite(speed)) return null;
  return {
    edge: clampToRange(edge, CANVAS_AUTO_PAN_RANGE.edge),
    speed: clampToRange(speed, CANVAS_AUTO_PAN_RANGE.speed),
  };
}

export async function loadCanvasAutoPan(): Promise<void> {
  const saved = normalizeCanvasAutoPan(await getSetting<unknown>(CANVAS_AUTO_PAN_SETTING_KEY));
  if (saved) canvasAutoPan.value = saved;
}

// 滑块拖动期间只改内存值让画布即时生效，落盘由调用方合并
export function applyCanvasAutoPan(patch: Partial<CanvasAutoPanPreference>): void {
  const next = normalizeCanvasAutoPan({ ...canvasAutoPan.value, ...patch });
  if (next) canvasAutoPan.value = next;
}

export async function saveCanvasAutoPan(): Promise<void> {
  await setSetting(CANVAS_AUTO_PAN_SETTING_KEY, canvasAutoPan.value);
}
