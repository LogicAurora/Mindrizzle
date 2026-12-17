type EditorLeaveGuard = () => Promise<boolean>;

let activeGuard: EditorLeaveGuard | null = null;

export function registerEditorLeaveGuard(guard: EditorLeaveGuard): () => void {
  activeGuard = guard;
  return () => {
    if (activeGuard === guard) activeGuard = null;
  };
}

// 编辑器之间切换是同一路由记录的参数更新，组件又被 key 重建，onBeforeRouteUpdate 不可靠，所以走全局守卫
export async function confirmEditorRouteLeave(): Promise<boolean> {
  if (!activeGuard) return true;
  return activeGuard();
}
