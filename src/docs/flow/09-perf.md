<!-- 最后验证: 2026-12-02 -->

# 09 性能：节流与缓存

## 图 9.1 rAF 节流点汇总

```mermaid
flowchart TB
  subgraph 节流点
    A["panRafId<br/>updatePan → applyPan<br/>每帧插值追赶目标位移"]
    B["customDragRafId<br/>onCustomDragMove → applyCustomDrag"]
    C["geometryRafId<br/>scheduleGeometryRefresh → recomputeMasks"]
    D["virtualRafId<br/>scheduleVirtualReconcile → runVirtualReconcileFrame<br/>每帧按批挂载/销毁块"]
    E["metricsFrame<br/>scheduleScrollMetrics"]
    F["previewRafId<br/>updateAddPreview → applyAddPreview"]
    G["contentResizeFrame<br/>onContentResize → syncAutoHeight"]
    H["tmSyncRaf / bridgeRaf<br/>block-handle 内"]
    I["rtTargetFrame / rtVisibleFrame<br/>帧内缓存"]
    J["toolbarRefreshFrame / selectionRefreshFrame / handlesRefreshFrame<br/>富文本选区与工具栏"]
    K["fingerDragFrame / handleDragFrame<br/>触摸选文拖动合并"]
    L["hoverUiFrame<br/>scroll → updateHoverUi"]
  end
```

## 图 9.1b 富文本全局事件的共享派发

```mermaid
flowchart TB
  A["useHoverState / useHoverUi / useTextSelectionHighlight / RichTextEditor"] --> B["bindEditorGlobalEvent(target, type, entry)"]
  B --> C["同类事件全局仅一份 addEventListener<br/>（按 target+type+capture 去重）"]
  D["浏览器派发事件"] --> C
  C --> E["按事件目标祖先反查归属块<br/>owners: WeakMap<Element, entry[]>"]
  E --> F["归属块的全部 entry 执行"]
  E --> G["其余 entry 仅 isActive() 为真时执行"]
```

> 每个富文本块各挂十几份 `window/document` 监听时，一次 pointermove / selectionchange / pan 帧都要跑 N 遍；
> 共享派发后事件总数与块数无关，非交互块只付一次 `isActive` 判读。
> 归属 DOM 在 `onMounted` 时可能还没建立（子组件先于父级 `editor.mount`），所以未解析的 entry 留到首次事件再登记。

## 图 9.2 缓存表汇总

```mermaid
flowchart TB
  subgraph WeakMap 缓存
    A["componentRefHandlers<br/>按 CanvasItem 缓存 ref 回调"]
    B["resizeCallbackCache<br/>按 CanvasItem 缓存 resize 回调"]
    C["interactionHandlerCache<br/>按 CanvasItem 缓存 controller 回调"]
    D["canvasScaleCache<br/>按 .canvas 元素缓存换算系数"]
  end
  subgraph 显式缓存
    F["edgeMasksMap / cornerHitsMap<br/>shallowRef + recomputeMasks"]
    G["paperclipCandidates<br/>shallowRef"]
    H["virtualSnapshots<br/>shallowRef"]
    I["dragDom / dragHandleEl / dragSettingsEl<br/>会话开始时缓存"]
    J["cachedScrollRect<br/>触摸选文手势内缓存 editor-scroll 矩形"]
    K["snapTargets / richTextDropTargets<br/>拖拽会话开始时快照"]
  end
```

## 图 9.3 命令式 vs 响应式渲染路径

```mermaid
flowchart LR
  subgraph 响应式路径
    A["layout 变化"] --> B["markLayoutDirty()"]
    B --> C["layoutVersion.value++"]
    C --> D["触发依赖它的 computed 重算"]
    D --> E["Vue 渲染 patch"]
  end
  subgraph 命令式路径
    F["layout 变化"] --> G["syncDragDom()"]
    G --> H["applyElStyle 直接写 DOM"]
    H --> I["不触发 patch"]
  end
  J["拖拽期间"] --> F
  K["非拖拽期间"] --> A
```

## 性能三原则

1. **逐帧路径不读 DOM**：用公式换算而不是 getBoundingClientRect
2. **高频路径合并到每帧一次**：rAF 节流
3. **回调与 props 按块缓存**：WeakMap，避免子组件重渲染

## 维护提示

- 新增逐帧路径 → 检查是否走 rAF + 是否读 DOM
- 视口外块提示（ViewportEdgeMarkers）只读 `viewRect` 缓存尺寸与 `layout`，方向段合并后写单条 `path`，不要改成逐块 DOM 节点；path 是 O(N) 字符串重建，所以在 pan 的 `flush: 'post'` watch 里按 `EDGE_MARKER_REFRESH_PX` 位移阈值降频、平移落定（`panRafId === 0`）补齐，不要挪进独立 rAF（会落后画布一帧）
- 拖拽热路径禁止每帧重扫 `state.items`：吸附候选与落点目标在会话开始时快照，松手即清空（见 `04-drag-resize.md`）
- 新增缓存 → 更新图 9.2，并说明失效条件（如 `cachedScrollRect` 仅在手势内有效，起止必清）
- 新增全局事件监听 → 用 `bindEditorGlobalEvent`，不要 `window.addEventListener`；`isActive` 只写「本块浮层/工具栏正显示」这类真需要无归属派发的条件，别拿粘滞的 `hoveredBlock` 当判据
- 每块的富文本扩展描述已在 `extension.ts` 里构建一次（`richTextExtension`），不要改回组件内 `defineExtension()`
