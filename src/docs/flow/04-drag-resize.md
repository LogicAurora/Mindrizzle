<!-- 最后验证: 2026-12-11 -->

# 04 拖拽与缩放

## 图 4.1 拖拽主流程

```mermaid
flowchart TD
  A["MdrCanvasComponentBase 拖拽栏 pointerdown"] --> A2["emit dragstart"]
  A2 --> B["MdrCanvas startCustomDrag(item, e)"]
  B --> C["selectForDrag 选中"]
  C --> C2["收集 customDragGroup"]
  C2 --> D["collectLinkedUuids 联结块"]
  D --> E["cacheDragDom 缓存 DOM 引用"]
  E --> F["挂 window pointermove/mousemove 捕获"]
  F --> G["startAutoPan()"]
  G --> H["onCustomDragMove（rAF 节流）"]
  H --> I["applyCustomDrag"]
  I --> J["按 dx/dy/pan 改 layout"]
  J --> K["applyGroupSnap 组包围盒吸附"]
  K --> L["findRichTextDropTarget（仅扫缓存目标）"]
  L --> M["updateRichTextDrop 落点线"]
  M --> N["flushDragLayout 命令式写 DOM"]
  N --> H
  H --> O["onCustomDragUp"]
  O --> P{"落在富文本块上？"}
  P -->|是| Q["insertDraggedComponent"]
  P -->|否| R["resolveDragConflict 冲突回退"]
  Q --> S["清理会话 + recomputeMasks"]
  R --> S
  S --> T["markLayoutDirty()"]
```

## 图 4.2 命令式 DOM 同步路径

```mermaid
flowchart LR
  A["customDragItems<br/>Map(id → CanvasItem)"] --> B["cacheDragDom()"]
  B --> C["dragDom: Map(id → {wrapper, outline})"]
  B --> D["dragHandleEl"]
  B --> E["dragSettingsEl"]
  C --> F["syncDragDom()"]
  D --> F
  E --> F
  F --> G["applyElStyle 直接写 style"]
  G --> H{"dragNeedsRender?"}
  H -->|是| I["markLayoutDirty()"]
  H -->|否| J["仅命令式同步"]
```

> 拖拽期间 layout 不触发渲染，块本体与跟随浮层靠命令式写 DOM。只有存在链接时 `dragNeedsRender = true` 退回逐帧重渲染。
>
> 吸附候选（`snapTargets`）与富文本落点目标（`richTextDropTargets`）在 `startCustomDrag` 时快照一次：逐帧重扫 `state.items` 会让开销随块数线性增长。吸附按**拖拽组包围盒**求一次偏移整组平移，逐块吸附会让组内块各自贴边、破坏相对位置。
>
> 拖拽栏与缩放手柄的起手事件统一用 `pointerdown`（鼠标同样派发）：触屏不保证为拖动补发兼容 `mousemove`，只认 `mousedown` 会让平板彻底无法移动/缩放块。缩放手柄仅 8px，`@media (pointer: coarse)` 下用 `::before` 外扩 8px 命中区，视觉尺寸不变。
>
> autoPan 的速度取自 `lastMouse`，所以它必须同时由 `mousemove` 与 `pointermove`（捕获）更新：起手改成 `pointerdown` 后 `preventDefault` 会掐掉触屏的兼容鼠标事件，只挂 `mousemove` 时触屏拖到边缘不会自动滚动。
>
> `lastMouse` 只接受 `isTrusted` 事件：缩放下 `useHoverState` 会转发带**布局坐标**的合成 `pointermove`（keepAlive 每 150ms 重发），`hideAllBlockHandles` 还会派发 `-9999`；这些坐标与容器的视觉矩形不同尺度，混进去会让贴边判定方向反转、速度直接拉满。鼠标/触屏起手使用 `pointerdown` 且会阻止默认行为，因此 mouse `pointermove` 也必须更新位置，不能只依赖兼容 `mousemove`。拖拽起手时还要用按下点对齐 `lastMouse`，否则首帧按上一会话的旧位置滚动。
> 画布 `ResizeBox` 与富文本内嵌组件的 resize/抽出监听都运行在 window 捕获阶段；更新尺寸或 ghost 前必须拒绝非可信 `pointermove`，并校验会话 `pointerId`，否则 block-handle 的伪 hover 事件（`pointerId: 1`）会被误认成真实拖动。联结传播会把 ResizeBox 的异常尺寸扩散到相邻块。
>
> 边缘触发宽度与每帧速度取设置 `canvas-auto-pan`（设置 → 界面 → 画布自动平移），段落拖拽的 `Mindrizzle:canvas-pan` 共用同一组值。

## 图 4.3 Resize 与联结传播

```mermaid
flowchart TD
  A["onResizeStart(item, handle)"] --> B["captureLinkedStarts<br/>收集联结块起始 Rect"]
  B --> C["resizeSession = {uuid, handle, starts, lastBase, panStart}"]
  C --> D["onResizing(item, x, y, w, h)"]
  D --> E["rs.lastBase = {x, y, w, h}"]
  E --> G["applyResizeLayout(item)"]
  G --> H["applyPanCorrection<br/>按 dpX/dpY 补偿"]
  H --> I["snapResizeEdges<br/>吸附未联结块的边/中线"]
  I --> J["写 layout + markLayoutDirty"]
  J --> L["syncLinkedEdges（每帧）"]
  L --> N["propagateLinkedEdges BFS"]
  N --> O["分维传播（seenX / seenY）"]
  O --> P["写回 layout"]
  P --> Q["onResizeStop"]
  Q --> R["stopAutoPan()"]
  R --> S["applyResizeLayout(item)"]
  S --> T["resizeSession = null"]
  T --> U["pruneDetachedLinks<br/>剔除已不贴合的链接"]
  U --> V["recomputeMasks()"]
```

## 图 4.4 propagateLinkedEdges 分维 BFS

```mermaid
flowchart TD
  A["propagateLinkedEdges(item, rect, starts)"] --> B["positions 用当前 layout 初始化"]
  B --> C["queue = [item.uuid]"]
  C --> D{"queue 非空？"}
  D -->|是| E["取 pid, pRect, pStart"]
  E --> F["遍历 neighborMap.get(pid)"]
  F --> G{"xTouching / yTouching?"}
  G --> H{"N 在 P 右且未处理 x？"}
  H -->|是| I["nNew.x = pRect.x + pRect.w<br/>nNew.w 重算"]
  H -->|否| J{"N 在 P 左且未处理 x？"}
  J -->|是| K["nNew.w 重算<br/>nNew.x 贴合 P 左缘"]
  J -->|否| L{"N 在 P 下且未处理 y？"}
  L -->|是| M["nNew.y = pRect.y + pRect.h<br/>nNew.h 重算"]
  L -->|否| N{"N 在 P 上且未处理 y？"}
  N -->|是| O["nNew.h 重算<br/>nNew.y 贴合 P 上缘"]
  N -->|否| P["跳过"]
  I --> Q["seenX/seenY 标记 + enqueue"]
  K --> Q
  M --> Q
  O --> Q
  P --> D
  Q --> D
  D -->|否| R["写回 positions 到 layout"]
  R --> S["返回 changedIds"]
```

> `snapResizeEdges` 必须跳过联结群：它们的共享边每帧被传播跟随被拖边，纳入吸附会把被拖边每帧拉回上一帧（zoom 越大容差折算的视觉距离越大，越拖不动）。
> 联结传播每帧都做（含 autoPan 的 rAF 补偿帧），冻结会让联结块在自动平移期间脱离贴合、松手才补跳。
>
> 分维 BFS 的关键：`seenX` / `seenY` 独立标记，避免交叉轴被反复拉走。
> 不可变轴（`widthChangableOf` / `heightChangableOf` 为 `false`）的块在该轴只平移贴合，尺寸重算会被冻结；但内容驱动的块高在缩放手柄会话中必须沿用内容刚回填的当前 `layout.h`，否则改宽后内容重排出的新高度会被会话起始高覆盖回去。

## 图 4.5 useBlockDrag 行拖拽

```mermaid
flowchart TD
  A["onDragPointerDown"] --> A2["body 加 block-handle-dragging + 派发 Mindrizzle:block-drag-start"]
  A2 --> B["NodeSelection.create + dispatch"]
  B --> C["source = {editor, node, from, to}"]
  C --> D["createGhost 跟随鼠标"]
  D --> E["挂 pointermove/mouseup（捕获）"]
  E --> F["dragLoop（rAF + 定时器兜底）"]
  F --> G["resolveEditorHit(x, y)"]
  G --> H["autoScroll 块内滚动"]
  H --> I["panCanvas 画布平移"]
  I --> J{"needsIndicator / scrolled / panned?"}
  J -->|是| K["resolveDropAnchor + updateIndicator"]
  J -->|否| L["跳过"]
  K --> M["ensureDragLoop()"]
  L --> M
  F --> N["onDragUp"]
  N --> O{"同一编辑器？"}
  O -->|是| P["moveInSameEditor"]
  O -->|否| Q["moveAcrossEditors"]
  P --> R["cleanup()"]
  Q --> R
```

> 这是编辑器内的行级拖拽，与画布级块拖拽（4.1）完全不同。**Tauri Linux 的 WebKitGTK 不派发 HTML5 DnD**，所以用 pointerdown + window 级事件自实现。
> 拖拽起手的 `pointerdown.prevent` 会吞掉兼容 `mousedown`，所以选区工具栏由 `Mindrizzle:block-drag-start` 主动收起；
> 仅收起一次不够：`selectionchange` 与拖拽中的 `pointermove` 会把工具栏重新打开，故整个拖拽期间靠 body 的 `block-handle-dragging` 全局锁拦住所有重开路径；
> `resolveEditorHit` / `resolveDropAnchor` 用 `elementsFromPoint` 穿透工具栏、选区手柄等浮层取下方元素，否则落点会停在浮层上并退回文档末尾。
> 帧循环不能只靠 rAF：嵌入型浏览器（VS Code 内置预览）不派发 rAF，循环会停摆、落点线永不更新且自动滚动/平移失效，故用 `FRAME_FALLBACK_MS` 定时器兜底，rAF 正常时由它抢先并清掉定时器。

## 维护提示

- 改拖拽主流程 → 更新图 4.1
- 改联结传播 → 更新图 4.4
- 组件声明尺寸可变性 → 改 `canvasComponents.ts` 注册项的 `widthChangableOf` / `heightChangableOf`，画布与 base 都只读注册结果
- 改拖拽吸附逻辑 → 更新图 4.1，并补充相关回归验证
- 改 propagateLinkedEdges → 更新图 4.4 + 加特征测试
- 改命令式同步 → 更新图 4.2
