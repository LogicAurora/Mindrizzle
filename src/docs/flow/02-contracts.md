<!-- 最后验证: 2026-12-19 -->

# 02 跨组件契约

> 这个系统真正的接口不是函数签名，而是**事件名和 DOM 选择器**。改任何名字前先查这两张表。

## 图 2.1 CustomEvent 契约

```mermaid
flowchart LR
  subgraph 派发方
    MC["MdrCanvas"]
    RTE["RichTextEditor"]
    BH["block-handle"]
    UBD["useBlockDrag"]
    VCN["vue-component"]
  end

  MC -->|"Mindrizzle:canvas-transform"| RTE
  MC -->|"Mindrizzle:canvas-transform"| BH
  MC -->|"Mindrizzle:canvas-transform"| UHS["useHoverState"]
  MC -->|"Mindrizzle:canvas-transform"| UHU["useHoverUi"]
  MC -->|"Mindrizzle:block-selection"| UHU

  BH -->|"Mindrizzle:block-popup"| MC
  BH -->|"Mindrizzle:block-popup-top"| MC
  BH -->|"Mindrizzle:block-handle-active"| MC

  RTE -->|"Mindrizzle:scrollbar-drag"| BH
  RTE -->|"Mindrizzle:rich-text-read-only"| VCN

  UBD -->|"Mindrizzle:canvas-pan"| MC
  VCN -->|"Mindrizzle:extract-component"| MC
```

### 事件明细

| 事件名                           | 派发方         | 监听方                                                     | 目的                 |
| -------------------------------- | -------------- | ---------------------------------------------------------- | -------------------- |
| `Mindrizzle:canvas-transform`    | MdrCanvas      | RichTextEditor / block-handle / useHoverState / useHoverUi | pan/zoom 变化        |
| `Mindrizzle:block-selection`     | MdrCanvas      | useHoverUi                                                 | 块选中变化           |
| `Mindrizzle:block-popup`         | block-handle   | MdrCanvas                                                  | popup 遮挡 tm 手柄   |
| `Mindrizzle:block-popup-top`     | block-handle   | MdrCanvas                                                  | popup 上方开启       |
| `Mindrizzle:block-handle-active` | block-handle   | MdrCanvas                                                  | popup 激活           |
| `Mindrizzle:canvas-pan`          | useBlockDrag   | MdrCanvas                                                  | 拖拽贴边驱动画布平移 |
| `Mindrizzle:extract-component`   | vue-component  | MdrCanvas                                                  | 插入组件拖出成块     |
| `Mindrizzle:rich-text-read-only` | RichTextEditor | vue-component                                              | 只读态同步           |
| `Mindrizzle:scrollbar-drag`      | RichTextEditor | block-handle                                               | 滚动条拖拽时收 popup |

## 图 2.3 块 SDK 契约（`src/Controls/Canvas/Sdk/`）

```mermaid
flowchart LR
  P["块内容 / 设置组件"] -->|"ctx.setConfig(patch)"| H["PluginBlockHost"]
  H -->|"handlers.writeConfig"| MC["MdrCanvas"]
  MC -->|"snapshotHtml()"| H
  MC -->|"flushConfig()"| H
  H -->|"applyConfig(config)"| H
```

| 宿主调用                                 | 块侧实现                                                | 用途                          |
| ---------------------------------------- | ------------------------------------------------------- | ----------------------------- |
| `snapshotHtml()`                         | 按 `snapshot` 声明返回静态 HTML（函数形式可读块内 DOM） | 虚拟化                        |
| `flushConfig()`                          | 返回内存中的 config                                     | 保存与虚拟化前落库            |
| `applyConfig(config)`                    | 覆盖内存 config                                         | 载入文档                      |
| `resolveDropAtElement` / `scrollContent` | 由块组件调 `ctx.setDropHandlers` 注册                   | 接收画布拖入                  |
| `ctx.getView()`                          | 读画布视图                                              | 插件不接触 DOM 坐标与原始事件 |
| `blockUuid` prop                         | 嵌入节点自带 uuid，附件类块用它开组件目录               | 富文本内读写组件数据          |
| `onUpdateProps(patch)`                   | 一次合并多个 props                                      | 表格 / 任务等结构化块         |
| `EMBED_SETTINGS_HOST_KEY`                | 插入块设置面板的 Teleport 宿主（`Ref<HTMLElement>`）    | 块作者提供自己的设置 UI       |

- 插入命令 `insertVueComponent(At)(pos, name, props, uuid?)`：从画布块拖入时传源块 uuid，数据目录可直接复用；
  插入后光标落在节点后的文本块（没有就补一个空段落），**不建立 NodeSelection**，否则下一次输入会把组件整块替换掉。
- 粘贴/复制走节点 spec 的 `toDOM` / `parseDOM`：`data-uuid` 需过 `isValidComponentUuid`，`data-props` 解析失败退回空对象，
  宽度高度非法值退回默认值。编辑器内 Ctrl+C/V 由 `embedPasteRule` 在 `transformPasted` 阶段换新 uuid 并复制数据目录（拖拽搬家除外）；
  画布复制块时由 `remapEmbedUuids` 做同样处理。输入 `+` 触发 `PlusMenu`（同 `/`、`@` 的 Autocomplete 输入菜单），候选来自注册表声明了 `embed` 的块，选中后经 `insertVueComponent` 插入。外部富文本 / markdown 粘贴由 `clipboardPastePlugin` 的 `handlePaste` 接管：
  HTML 经 DOMPurify 清洗，`pre` / `table` / `img` 转成对应内嵌块节点，纯文本仅识别出 markdown 语法时才转富文本；
  内部复制仍靠 `data-pm-slice` 让行默认解析路径。
- 拖出成块（`Mindrizzle:extract-component`）携带 `detail.uuid`，画布直接沿用该 uuid 新建块，组件数据目录无需搬迁；
  仅当 uuid 已被占用（节点被复制过）时才新起 uuid 并 `copyComponentFiles` 复制目录。

- 块组件根是 `BlockShell`（`MdrCanvasComponentBase` 的自动属性版），设置面板写 `#settings` 插槽；`useBlockContext()` 取 ctx。
- 虚拟化由壳统一：`virtualized` / `snapshot` 经 `BlockShell` 传给 `MdrCanvasComponentBase`，块内不再写 `v-if`。
- `titleOf` / `iconOf` 让拖拽栏标题随 config 变化，缺省用注册项的 `title` / `icon`。
- `statusHintOf` 提供单选该块时的状态条提示，缺省走通用提示。
- 富文本内嵌组件按 `embed.nodeName` 反查同一注册表（`embeddedBlockOf`），不再有第二份组件映射。
- 块定义经 `import.meta.glob('../Components/**/*.block.ts')` 自动注册，组件按同名 `.vue` 异步加载。
- `devOnly: true` 的块（测试台）照常注册与渲染，但不进添加轮盘，只有开启开发者模式后才出现；该开关存在设置里，与构建环境无关。

## 图 2.2 DOM 选择器契约

```mermaid
flowchart TB
  subgraph 定义方
    MC["MdrCanvas 定义<br/>.canvas-container<br/>.canvas<br/>.handle-tm<br/>.selected-outline<br/>.selected-outline-union<br/>.outline-band-outer<br/>.outline-band-inner"]
    MCB["MdrCanvasComponentBase 定义<br/>.floating-handle<br/>.side-settings<br/>.block-container"]
    RB["ResizeBox 定义<br/>.drag-wrapper[data-uuid]"]
    RTE["RichTextEditor 定义<br/>.editor-wrapper<br/>.editor-scroll<br/>.editor-scroll-shell<br/>.custom-scrollbar"]
    PK["ProseKit 定义<br/>.ProseMirror"]
    BH["block-handle 定义<br/>.block-handle-popup[data-uuid]<br/>.block-handle-positioner[data-owner]"]
  end

  subgraph 读取方
    UBD["useBlockDrag"]
    UHS["useHoverState"]
    UHU["useHoverUi"]
    BHU["blockHandleUtils"]
    BH2["block-handle"]
    MC2["MdrCanvas"]
  end

  MC --> UBD
  MC --> BHU
  RB --> UBD
  RB --> UHS
  RB --> UHU
  RB --> BHU
  RTE --> UBD
  RTE --> UHU
  RTE --> BHU
  PK --> UBD
  PK --> UHS
  PK --> UHU
  BH --> BHU
  BH --> BH2
  BH --> MC2
```

> `Mindrizzle:canvas-transform` 与 `Mindrizzle:block-selection` 都在每次 pan/zoom 帧重派，
> 富文本侧的监听统一走 `editorGlobalEvents.ts` 的共享派发（同类事件全局只挂一份，按事件目标反查归属块，只有归属块或处于交互态的块会执行），
> 不要再往组件里加 `window.addEventListener`，否则开销随块数线性增长。

### 选择器明细

| 选择器                                                                    | 定义处                                                    | 读取方                                                                           |
| ------------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `.canvas-container`                                                       | MdrCanvas                                                 | useBlockDrag / blockHandleUtils / useHoverState                                  |
| `.canvas`                                                                 | MdrCanvas                                                 | block-handle（Teleport 目标） / blockHandleUtils                                 |
| `.drag-wrapper[data-uuid]`                                                | ResizeBox                                                 | 几乎全部                                                                         |
| `.component-settings-menu`                                                | MdrCanvasComponentBase                                    | 块设置菜单（挂 body、视觉坐标）                                                  |
| `.editor-wrapper`                                                         | RichTextEditor                                            | useBlockDrag / useHoverUi                                                        |
| `.editor-scroll`                                                          | RichTextEditor                                            | blockHandleUtils / useHoverUi                                                    |
| `.ProseMirror`                                                            | ProseKit                                                  | 所有 hook                                                                        |
| `.block-handle-popup[data-uuid]`                                          | block-handle                                              | block-handle / useBlockDrag                                                      |
| `.block-handle-positioner[data-owner]`                                    | block-handle                                              | blockHandleUtils                                                                 |
| `.handle-tm` / `.floating-handle` / `.side-settings`                      | MdrCanvas（`.handle-tm`）/ MdrCanvasComponentBase（浮层） | useHoverState / useHoverUi                                                       |
| `.selected-outline[data-uuid]`                                            | MdrCanvas                                                 | MdrCanvas（单选描边环、拖拽期命令式跟随）                                        |
| `.selected-outline-union` / `.outline-band-outer` / `.outline-band-inner` | MdrCanvas                                                 | MdrCanvas（多选并集轮廓、拖拽期命令式跟随；整层画不出归属块，故 z 恒低于拖拽栏） |
| `.custom-scrollbar` / `.editor-scroll-shell`                              | RichTextEditor                                            | block-handle                                                                     |

## 维护提示

- **改任何事件名或选择器名 → 先查这两张表**，再 grep 确认
- 新增事件 / 选择器 → 同步更新图与表
- 块内组件经 `COMPONENT_CONTROLLER_KEY` / `CANVAS_CONTROLLER_KEY` 申请移动、改尺寸、平移、缩放或读视图数据，不再直接触碰画布状态；自动高度经 `resizeTo`，光标跟随经 `getViewData` + `panBy`
