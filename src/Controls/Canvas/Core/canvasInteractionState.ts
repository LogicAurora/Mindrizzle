// 画布会话状态只用于状态条等只读展示，与真实会话变量解耦
export type CanvasInteractionState =
  'annotation' | 'dragging' | 'resizing' | 'selecting' | 'panning' | 'idle';
