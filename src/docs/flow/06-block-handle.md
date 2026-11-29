<!-- 最后验证: 2026-11-29 -->

# 06 悬浮手柄与 popup

## 图 6.1 hover 状态解析流程

```mermaid
flowchart TD
  A["真实 pointermove"] --> B["共享派发：只到归属块与 hover 中的块"] --> B2["useHoverState onPointerResolve"]
  B2 --> C{"event.isTrusted?"}
  C -->|否| Z["忽略"]
  C -->|是| D["rowAtElement(target)"]
  D --> E{"命中块内？"}
  E -->|是| F["cancelHoverClear"]
  F --> G["设置 hoveredBlock / activeHover"]
  G --> H["startKeepAlive()"]
  H --> I["storeOf().hoverState.set(row)"]
  I --> J["overlayOf().setAnchorElement(makeRowAnchor)"]
  E -->|否| K0{"activeHover 为空？"}
  K0 -->|是| Z2["提前返回（本块无浮层，省掉 closest 匹配）"]
  K0 -->|否| K{"target.closest HOVER_UI_SELECTOR?"}
  K -->|是| F
  K -->|否| L["延迟 150ms 清空 activeHover"]
```

## 图 6.2 zoom≠1 时的 pointermove 转发

```mermaid
flowchart TD
  A["真实 pointermove"] --> B["onPointerMove（共享派发）"]
  B --> C{"canvasZoom === 1?"}
  C -->|是| Z["忽略"]
  C -->|否| D["event.stopPropagation()"]
  D --> E["forwardPointerMove(clientX, clientY)"]
  E --> F["viewportToLayout 折算为布局坐标"]
  F --> G["派发合成 pointermove"]
  G --> H["派发合成 pointerenter（dom + document）"]
  H --> I["ProseKit hover 扩展解析"]
```

> ProseKit 只认布局坐标、真实指针是视口坐标，所以 zoom≠1 时拦下真实事件、改喂换算后的合成 pointermove。
> zoom 取按画布缓存的 `getCanvasZoom`（与坐标换算共用一份缓存），不再逐块 `getComputedStyle`。
> 事件已由共享派发过滤到归属块/交互块，不再需要逐块判 `dom.contains`。

## 图 6.3 popup 定位选择 handlePlacement

```mermaid
flowchart TD
  A["handlePlacement computed"] --> B{"hoveredBlock?"}
  B -->|否| Z["返回 fallback（ltr=left, rtl=right）"]
  B -->|是| C["getVisibleBlockRectInViewport"]
  C --> D["getClipRect 计算可用空间"]
  D --> E["spaces = {left, right, top, bottom}"]
  E --> F["needs = popupWidth/Height + 4"]
  F --> G["prioritizeVisibleEdges 裁剪边优先"]
  G --> H["choosePlacement 找适配"]
  H --> I{"有 fitting？"}
  I -->|是| J["返回该 placement"]
  I -->|否| K["返回空间/需求比最大者"]
```

popup 优先放在块的左右侧，空间不足时再退化到上下侧；不会按视口断点切换紧凑布局。

## 图 6.4 popup 桥接与滚动条 hover

```mermaid
flowchart TD
  A["popup 显示"] --> B["syncBridgeGap()"]
  B --> C["量四侧空隙：popup−块边缘 / 行矩形"]
  C --> D["写 --block-handle-bridge / -left / -y"]
  D --> E["popup::before 只跨过空隙（+2px）"]

  F["popup pointermove"] --> G["onPopupPointerMove"]
  G --> H["syncScrollbarHover(x, y)"]
  H --> I{"barAt 命中滚动条？"}
  I -->|是| J["加 force-hover"]
  I -->|否| K["清 force-hover"]

  L["popup 关闭 / 滚动条拖拽"] --> M["clearScrollbarHover()"]
```

> 四侧桥接区都必须按实测空隙自适应：写死 48px 会盖住紧贴 popup 的文字（左/上/下）或文本右缘的滚动条（右）。
> 实测（桌面 placement-left，popup 130–184 / 行左缘 194）：桥接 6px 时行内 x=197、x=206 均命中文本，空隙中点仍命中 popup。
>
> `getClipRect` 先把块内滚动容器的布局矩形经 `layoutToViewportX/Y` 折到视觉空间，再与容器视觉矩形求交；
> 行高亮层挂在 body、用视觉坐标 `position: fixed`，所以 `getVisibleBlockRectInViewport` 的四个边必须全部乘过 k——
> 混算两个坐标空间会让 popup 在上/下侧时的行高亮整体偏移（zoom≠1 才暴露）。

## 图 6.5 activeHandleUuid 仲裁

```mermaid
flowchart TD
  A["块 A showPopup = true"] --> B["watch(showPopup)"]
  B --> C["activeHandleUuid.value = A.uuid"]
  C --> D["块 B watch(activeHandleUuid)"]
  D --> E{"ownerUuid !== B.uuid?"}
  E -->|是| F["B.suppressUI()"]
  E -->|否| G["保持"]
  H["块 A 卸载"] --> I["清空 activeHandleUuid"]
```

> 多选时 keepAlive 会让已激活 popup 残留、互相"折叠"，用模块级 `activeHandleUuid` 仲裁。

## 图 6.6 popup 遮挡 tm 手柄检测

```mermaid
flowchart TD
  A["syncTmOverlap()"] --> B["双 rAF"]
  B --> C["查 .block-handle-popup"]
  C --> D["查 .drag-wrapper .handle-tm"]
  D --> E["取两者 BCR"]
  E --> F{"矩形相交？"}
  F -->|是| G["派发 Mindrizzle:block-popup<br/>{open: true, uuid}"]
  F -->|否| H["派发 open: false"]
```

## 图 6.7 手势期间收起 popup

`body.canvas-panning` 与 `body.block-handle-dragging` 都会全局隐藏 `.block-handle-popup` 与行高亮；
平移期间 `useHoverState` 跳过 hover 重算与 pointermove 重放、`useHoverUi` 跳过几何测量，
`isPanning` 落定时额外补派一次 `Mindrizzle:canvas-transform` 让位置立即归位（见图 7.3b）。

## 维护提示

- 改 popup 放置策略 → 更新图 6.3
- 改桥接区 → 更新图 6.4 + 检查 11-workarounds.md
- 改 owner 仲裁 → 更新图 6.5
- 拖拽栏/设置栏由 `MdrCanvasComponentBase` 渲染并 Teleport 到 `.canvas`；命中测试仍归 MdrCanvas（`resolvePointerHit`），几何统一取 `blockFloatGeometry.ts`
- 块设置菜单挂 body、用 `layoutToViewportX/Y` 把按钮矩形换算成视觉坐标后 `position: fixed`（v-menu 读 zoom 内的布局矩形会整体错位）；底部放不下时 nextTick 量高上翻
