<!-- 最后验证: 2026-12-14 -->

# 03 交互会话状态机（MdrCanvas 内部）

> 这个文件里有 5 个会话变量互相抢鼠标，是 bug 高发区。

## 五个会话

| 会话     | 变量             | 启动               | 结束                      |
| -------- | ---------------- | ------------------ | ------------------------- |
| 手动平移 | `panSession`     | 右键 mousedown     | mouseup → stopPan         |
| 框选     | `selectionState` | 左键空白 mousedown | mouseup → finishSelection |
| 拖块     | `customDrag`     | 左键块/拖拽栏      | mouseup → onCustomDragUp  |
| 缩放     | `resizeSession`  | 手柄 mousedown     | mouseup → onResizeStop    |
| 自动平移 | `autoPan`        | 任何会话贴边       | 会话结束 → stopAutoPan    |

> 批注绘制（`AnnotationLayer` 内的 `isDrawing`）是第 6 个会话，但它挂在 `.annotation-catcher` 上并 `stopPropagation`，
> 不参与上面五个会话的优先级判定；批注模式开启时 `startSelection` 直接短路。详见 12-annotation。
>
> 手动/触摸平移的 `applyPan` 每帧只追赶目标位移的 60%（`PAN_FOLLOW_RATIO`），残差 ≤1px 时吸齐：掉帧时画布不会一帧瞬移，松手后插值继续收敛到目标（`stopPan` 只结束会话）。收敛期间虚拟化视同平移中，只挂载不销毁。

## 图 3.1 五大交互会话总状态机

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Pan: 右键 mousedown<br/>startPan()
  Idle --> Selection: 左键空白 mousedown<br/>startSelection()
  Idle --> CustomDrag: 左键块/拖拽栏<br/>startCustomDrag()
  Idle --> Resize: 手柄 mousedown<br/>onResizeStart()

  Pan --> Idle: mouseup<br/>stopPan()
  Selection --> Idle: mouseup<br/>finishSelection()
  CustomDrag --> Idle: mouseup<br/>onCustomDragUp()
  Resize --> Idle: mouseup<br/>onResizeStop()

  Pan --> AutoPan: 鼠标贴边
  Selection --> AutoPan: 框选拖出
  CustomDrag --> AutoPan: 拖块贴边
  Resize --> AutoPan: 缩块贴边
  AutoPan --> Idle: 会话结束 stopAutoPan()

  Idle --> Idle: abortSessions()<br/>blur / pointercancel
```

## 图 3.2 会话变量与监听器位置

```mermaid
flowchart TB
  subgraph 会话变量
    P["panSession<br/>active, startClientX/Y, startPanX/Y"]
    S["selectionState<br/>active, startX/Y, currentX/Y, extend"]
    D["customDrag<br/>active, sourceUuid, draggingUuids, placementLocked"]
    R["resizeSession<br/>uuid, handle, starts, lastBase"]
    A["autoPan<br/>active"]
  end
  subgraph 监听器
    W1["window mousedown capture<br/>onGlobalMouseDownCapture"]
    W2["container mousedown capture<br/>handleCanvasMouseDownCapture"]
    W3["window mousemove capture<br/>updateSelection / updatePan"]
    W4["window mouseup<br/>finishSelection / stopPan"]
    W5["window pointermove capture<br/>onCustomDragMove"]
    W6["window mouseup<br/>onCustomDragUp"]
    W7["window blur / pointercancel<br/>abortSessions"]
  end
  W1 --> P
  W2 --> P
  W3 --> S
  W3 --> P
  W4 --> S
  W4 --> P
  W5 --> D
  W6 --> D
  W7 --> P
  W7 --> S
  W7 --> D
  A -.->|"rAF 循环"| A
```

## 图 3.3 自动平移 autoPanTick 循环

```mermaid
flowchart TD
  A["startAutoPan()"] --> B{"autoPan.active?"}
  B -->|否| Z["结束"]
  B -->|是| C["restrictedPanVelocity()"]
  C --> D["计算 vx / vy"]
  D --> E{"shouldPrioritizeRichText?"}
  E -->|是| F["跳过画布平移"]
  E -->|否| G["pan += 取整速度"]
  G --> H["panCompAcc 补偿被拖块坐标"]
  H --> I["flushDragLayout()"]
  I --> J["compensateResizeAutoPan()"]
  J --> K{"selectionState.active?"}
  K -->|是| L["updateSelectionAt(最近鼠标)"]
  K -->|否| M["跳过"]
  L --> N{"customDrag.active?"}
  M --> N
  F --> N
  N -->|是| O["updateRichTextDrop()"]
  N -->|否| P["跳过"]
  O --> Q["requestAnimationFrame(autoPanTick)"]
  P --> Q
  Q --> B
```

> resize 会话下 `compensateResizeAutoPan()` 每帧按累计 pan 重算被拖块，并同步做联结传播，
> 联结块不会等到松手才补尺寸（详见 04 图 4.3）。
>
> 贴边速度来自 `lastMouse`，它只接受可信指针事件：缩放下 hover 转发会派发布局坐标的合成 `pointermove`，
> 混入后贴边方向与速度都会错（详见 04 图 4.1 的说明）。

## 派生交互状态（状态条）

`MdrCanvas` 额外把上面五个会话汇总成只读的 `interactionState`（`annotation | dragging | resizing | selecting | panning | idle`），
只供 `Editor.vue` 底部的 `CanvasStatusBar` 渲染提示，不参与任何守卫或会话判定。

- 优先级：批注模式 > 拖块 > 缩放 > 框选 > 平移 > 待机。
- `resizeSession` 是普通变量、不带响应式，所以另设 `isResizing` 标志位给状态条用，在 `onResizeStart` / `onResizeStop` 成对切换。
- 单选块时状态条追加块自定义的 `statusHintOf`（见 [../components/03-definition](../components/03-definition.md)），缺省走通用提示。
- 状态条固定单行高度；完整提示放不下时只显示第一条并追加「全部」，单击状态条弹出完整提示。溢出判定用隐藏的最大宽度测量行，不靠换行或截断 CSS。

## abortSessions

`window` 的 `blur` / `pointercancel` 会触发 `abortSessions()`，统一重置：

- `customDrag.active` → `onCustomDragUp()`
- `selectionState.active` → `finishSelection()`
- `panSession.active` → `stopPan()`
- `leftButtonDown = false`

**mouseup 丢失会让会话残留、守卫永久禁用**，所以这个函数很关键。

## 维护提示

- 新增会话 → 更新图 3.1、3.2，并加进 abortSessions
- 改监听器位置 → 更新图 3.2
- 改自动平移逻辑 → 更新图 3.3，并检查 04-drag-resize.md
