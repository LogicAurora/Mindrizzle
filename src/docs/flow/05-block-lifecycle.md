<!-- 最后验证: 2026-12-13 -->

# 05 块生命周期

## 三种状态

- **Active**：真实组件实例挂载，ProseMirror 完整运行
- **Snapshot**：视口外，实例销毁，只留 sanitized DOM 快照
- **Removed**：已删除

## 图 5.1 块虚拟化状态机

```mermaid
stateDiagram-v2
  [*] --> Active: addComponent / load
  Active --> Snapshot: 退到视口宽高 + 400px 外<br/>virtualizeBlock()
  Snapshot --> Active: 进入视口宽高 + 200px / 被固定<br/>重建实例 + applyBlockScrolls
  Active --> Removed: deleteSelected
  Snapshot --> Removed: deleteSelected
  Removed --> [*]
```

## 图 5.2 isBlockPinned 判定

```mermaid
flowchart TD
  A["isBlockPinned(item)"] --> B{"state.selectedIds.has?"}
  B -->|是| Z["true 不虚拟化"]
  B -->|否| C{"customDrag.draggingUuids.has?"}
  C -->|是| Z
  C -->|否| D{"resizeSession.uuid === item.uuid?"}
  D -->|是| Z
  D -->|否| E{"popupBlockUuid / popupActiveUuid === item.uuid?"}
  E -->|是| Z
  E -->|否| F{"richTextDropTargetId === item.uuid?"}
  F -->|是| Z
  F -->|否| G{"isBlockNearViewport(item, 是否已挂载)?"}
  G -->|是| Z
  G -->|否| H["false 走虚拟化"]
```

> 以下情况永不虚拟化：选中 / 拖拽中 / resize 中 / popup 打开 / 富文本落点目标。

## 图 5.3 虚拟化任务扫描与空闲分片

```mermaid
flowchart TD
  A["reconcileVirtualBlocks"] --> B["seedVirtualPlaceholders<br/>首次渲染前标记未实例化的远端块"]
  B --> C["startVirtualPass<br/>保存 items + cursor"]
  C --> D["requestIdleCallback<br/>超时 80ms；不支持时回退 rAF"]
  D --> E["runVirtualReconcileSlice<br/>空闲预算或最多扫描 48 项"]
  E --> F{"画布正在平移？"}
  F -->|是| Z["中止本轮，平移结束后按最新视口重扫"]
  F -->|否| G{"需要 mount / release？"}
  G -->|否| H{"扫描完成？"}
  H -->|否| D
  H -->|是| I{"期间收到新调度？"}
  I -->|是| C
  I -->|否| Z["结束"]
  G -->|是| J["按当前视口与固定状态复核"]
  J --> K["每个分片最多执行一个换手"]
  K --> L["更新 virtualSnapshots"]
  L --> M["restoreScrollsSoon"]
  M --> D
```

> 新增远端块在首次渲染前只做轻量占位；视口宽高分别作为预热距离，另加 200px 安全区，挂载距离随视口尺寸变化；销毁距离再增加 200px 防止边界抖动。实例换手分到 idle slice，每片最多处理一个块；平移期间暂停挂载与销毁，继续平移会中止旧视口扫描，停下后按最新视口重新计算。
> Vue 组件与 DOM 仍必须在主线程实例化；这里通过主动让出主线程降低单次阻塞，不是 Worker 后台挂载。
> 插件配置/快照回调失败时记录块 UUID 并保留当前实例，扫描继续处理后续块，避免 idle pass 卡在活动状态。

## 图 5.4 virtualizeBlock 内部

```mermaid
flowchart TD
  A["virtualizeBlock(item)"] --> B["查 .drag-wrapper[data-uuid] .inner-component"]
  B --> C{"存在？"}
  C -->|否| Z["返回空串"]
  C -->|是| D["flushConfig() ?? saveConfig() 落回 config"]
  D --> E["scrollRecordsOf 记录滚动位置"]
  E --> F["snapshotHtml() ?? root.outerHTML"]
  F --> G["sanitizeSnapshot 去 contenteditable/tabindex"]
  G --> H["virtualSnapshots[id] = 快照"]
```

- SDK 宿主块的 `snapshotHtml()` 按注册项的 `snapshot` 声明产出：`'html'` 取块内 DOM、`'none'` 留占位、
  函数则自绘（canvas / WebGL / iframe 类必须自绘，DOM 克隆是空白）。
- 无论哪条路线，快照都仍过一遍 `sanitizeSnapshot`，并保留 `.inner-component` 类的交接约束。

> 顺序很重要：**先 saveConfig → 再记录滚动 → 最后克隆 HTML**。实例一去，doc 与 DOM 都取不到。
> 虚拟化后的占位实例没有可信状态，代码块等也可能只剩快照或占位内容，所以 `syncComponentData` 统一跳过所有虚拟化块，避免默认状态覆盖已落库的 config。富文本未挂载时还会让 `saveConfig` 返回 `undefined`。

## 图 5.5 自动高度与光标跟随（组件内实现）

```mermaid
flowchart TD
  A["useDocChange / RO 回调"] --> B["RichTextEditor.syncAutoHeight()"]
  B --> C["测 .editor-scroll.offsetHeight + 10"]
  C --> D["componentController.resizeTo({ height })"]
  D --> E["MdrCanvas resizeBlockTo → applyBlockSize"]
  E --> F["propagateLinkedEdges 联结群<br/>heightChangable=false 的块不改高"]
  F --> G["pushOverlapped<br/>按起始方位：右侧推右 / 下方推下"]
  G --> G2["pruneDetachedLinks<br/>剔除已不贴合的链接"]
  G2 --> H["scheduleGeometryRefresh + markLayoutDirty"]
  C --> I["canvasController.getViewData()"]
  I --> J["光标超出视口底部 → panBy(0, -over)"]
```

> `heightChangable` 由块组件注册项声明（富文本 autoHeight 时不可改高），画布与 base 共用同一判定；`isPanning` 由 `getViewData` 提供，拖拽平移期间组件不跟随光标。
> 拖宽度手柄期间内容的 `resizeTo({ height })` 会被画布每帧重算覆盖，所以 `applyResizeLayout` 对不可改高的块改用当前 `layout.h`（内容刚回填的值），会话结束后块高才不会被拉回起始高度。
> 组件自己调用 `resizeTo` 不受 changable 拦截；自动大小（如图片块）在尺寸落定后把两轴都置为不可变，手柄随之收掉。
>
> `pushOverlapped` 按**变更前**的起始矩形判断方位：原本贴在右侧的块横向右推（横向联结群跟随），原本在下方/底边贴合的块纵向推下；变宽后新产生的横向重叠不会再被误判成「下方块」，也不会把侧边块推到下面。
> 尺寸传播落定后 `pruneDetachedLinks` 会按 `isAdjacent` 复查所有链接；受 min/max 钳制或推挤而不再贴合的链接会被剔除，避免出现「看不到链接线但拖拽仍联动」。

## 图 5.6 Mermaid 块预览、平移与导出

```mermaid
flowchart TD
  A["编辑 Mermaid 源码"] --> B["异步渲染 SVG"]
  B --> C{"渲染成功？"}
  C -->|否| D["块内显示语法错误"]
  C -->|是| E["预览区按视口适配 SVG"]
  E --> F["缩放按钮调整比例"]
  E --> G["指针拖动平移"]
  E --> H["导出按钮"]
  H --> I["克隆 SVG 并读取 viewBox"]
  I --> J["Canvas 栅格化为 PNG"]
  J --> K["下载完整图表"]
```

- 缩放与平移只改变块内预览，不修改 Mermaid 源码；导出使用完整 SVG，不受预览缩放和平移影响。
- 虚拟化快照保留渲染后的 SVG；渲染失败时回退为转义后的源码。

## 维护提示

- 新增"固定块"条件 → 更新图 5.2
- 改虚拟化顺序 → 更新图 5.4
- 改虚拟化边距或分批策略 → 更新图 5.1 / 5.3
- 改 autoHeight 推挤 → 更新图 5.5，并补充相关回归验证
- 自动高度的测量、`resizeTo` 与光标跟随都在 `RichTextEditor.vue` 内，画布只保留通用 `applyBlockSize`
