// 平移与拖块期间 body 带全局锁（block-handle-popup 也靠同一套类隐藏），右侧浮层的悬停展开必须一起让路，
// 否则拖拽路径扫过锚点就会弹出 WheelPicker 图标网格挡在画布上
export const isCanvasGestureLocked = (): boolean =>
  document.body.classList.contains('canvas-panning') ||
  document.body.classList.contains('block-handle-dragging');
