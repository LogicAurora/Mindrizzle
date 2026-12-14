<!-- 最后验证: 2026-12-14 -->

# 01 坐标系

## 三句话

1. **screen 与 viewport 是同一个东西**（clientX/Y），只是两个文件起了不同名字。
2. **content 与 layout 不是同一个东西**，但都绑定同一块 DOM；它们之间没有直接公式，只有"把块当锚点"对齐。
3. **getCanvasScale 里的 domScale 是实测修正**，不是推导，接受它是经验值。

## 图 1.1 双坐标系总图

```mermaid
flowchart LR
  subgraph CS["画布侧 canvasCoords.ts"]
    C["content 坐标<br/>layout.x / layout.y"]
    S["screen 坐标<br/>clientX / clientY"]
    V["visual 坐标<br/>取整像素"]
    C -->|"contentToScreen<br/>× zoom + origin + pan + 容器偏移"| S
    S -->|"screenToContent 逆变换"| C
    C -->|"roundToVisual / roundToPx"| V
  end

  subgraph ES["编辑器侧 blockHandleUtils.ts"]
    L["layout 坐标<br/>BCR 布局空间"]
    VP["viewport 坐标<br/>clientX / clientY"]
    K["k = zoom / domScale<br/>domScale = canvas宽/容器宽 × zoom"]
    L -->|"× k"| VP
    VP -->|"÷ k"| L
    K -.-> L
  end

  subgraph CSS[".canvas 内元素的 CSS 长度"]
    LW["层内 CSS = 视觉 ÷ zoom<br/>= layout × k ÷ zoom"]
  end

  S <-.->|"同一物"| VP
  C -.->|"经 .drag-wrapper[data-uuid]<br/>与块 DOM 对齐"| L
  L -->|"layoutToCanvasCss"| LW
```

## 图 1.2 getCanvasScale 系数推导

```mermaid
flowchart TD
  A["getCanvasScale(view)"] --> B{".canvas 元素存在？"}
  B -->|否| Z["返回 1"]
  B -->|是| C{"缓存命中<br/>且 epoch 一致？"}
  C -->|是| D["返回缓存值"]
  C -->|否| E["读 canvas 的 computed zoom"]
  E --> F["实测 canvas.width / container.width"]
  F --> G["domScale = 比值 × zoom"]
  G --> H["k = zoom / domScale"]
  H --> I["写入缓存（带 epoch）"]
  I --> D
```

**说明**：`domScale` 是为兼容"BCR 是否含 zoom"的浏览器差异而实测的，不是公式推导。

## 图 1.3 坐标系换算函数索引

```mermaid
flowchart LR
  subgraph 画布侧["canvasCoords.ts"]
    A1["contentToScreen(t, viewport, x, y)"]
    A2["screenToContent(t, viewport, x, y)"]
    A3["contentToVisual(t, x, y)"]
    A4["roundToVisual(zoom, v)"]
  end
  subgraph 编辑器侧["blockHandleUtils.ts"]
    B1["layoutToViewportX/Y/Size"]
    B2["viewportToLayout"]
    B3["layoutToCanvasCss"]
  end
  subgraph MdrCanvas["MdrCanvas.vue"]
    C1["roundToPx = roundToVisual(zoom, v)"]
    C2["visualY(v) = contentToVisual(t, 0, v).y"]
    C3["预览落点：容器矩形 + 坐标模型反解<br/>（勿用 .canvas BCR，zoom 下语义各引擎不一致）"]
    C4["canvasStyle translate 保留小数<br/>抵消 zoom 后精确等于 pan + origin"]
  end
  A2 -->|"预览 / 添加块鼠标落点"| C3
  C3 -->|"视觉像素对齐"| C1
  C4 -->|"画布位移与坐标模型一致"| A1
  A1 --> C2
  A4 --> C1
  B1 --> B2
```

## 图 1.4 视口外块提示的方向映射

```mermaid
flowchart LR
  A["块 layout（content）"] -->|"与视口 content 矩形不相交"| B["取 4 角相对视口中心的 atan2<br/>（角差折回 ±π，跨度必 < π）"]
  B -->|"角度区间"| C["方向角 → 容器描边周长参数<br/>0 = 左上角，顺时针增长"]
  C -->|"start > end 表示跨过参数 0"| D["拆成两段，绕过左上角"]
  C --> E["合并邻近区间 → 单条 path<br/>拐角用折线连接"]
```

**说明**：视口中心固定在容器中心，块方向角与 `content` 坐标下的角度一致（zoom 等比不改变角度）；描边参数只由容器像素尺寸与 `INSET` 决定，全程不读 DOM。加块预览移出视口时复用同一映射（`buildRectEdgeMarkerPath`）在描边上画副色提示，预览框已与视口相交时返回空串。

## 验收标准

你能指着图说出以下函数在哪条边上：

- `contentToScreen` / `screenToContent`
- `roundToPx` / `roundToVisual` / `visualY`
- `layoutToViewportX/Y/Size` / `viewportToLayout` / `layoutToCanvasCss`

说不出，说明还没读懂。

## 维护提示

- 新增坐标系 → 更新图 1.1
- 新增换算函数 → 更新图 1.3
- 改视口外块提示的方向/描边映射 → 更新图 1.4
- 改 getCanvasScale → 检查 11-workarounds.md
