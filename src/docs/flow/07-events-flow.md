<!-- 最后验证: 2026-12-19 -->

# 07 事件连锁反应

> 事件契约见 02-contracts.md，本文件回答"派发之后发生了什么"。

## 图 7.1 pan / zoom 变化的连锁反应

```mermaid
flowchart TD
  A["pan.x/y 或 zoom.value 变化"] --> B["watch 触发（flush: post）"]
  B --> C["invalidateCanvasScaleCache()"]
  C --> D["派发 Mindrizzle:canvas-transform"]
  D --> D2["editorGlobalEvents<br/>按 owner 与 activeEntries 索引派发"]
  D2 --> E["useHoverState onCanvasTransform<br/>syncCanvasZoom（读缓存）+ refreshPlacement"]
  D2 --> F["useHoverUi onCanvasTransform<br/>popup/高亮未显示则提前返回"]
  D2 --> G["RichTextEditor onCanvasTransform<br/>仅 autoHeight 或选区交互态时重测"]
  D2 --> H["block-handle 内部监听"]
  B --> I{"customDrag.active?"}
  I -->|是| J["syncDragDom()"]
  I -->|否| K["跳过"]
  B --> L["reconcileVirtualBlocks()"]
  B --> M["canvasStyle / dotsStyle 重算"]
  B --> N["edgeMarkerPath computed 重算<br/>视口外块方向段（与画布同帧）"]
```

> 视口外块提示由 `edgeMarkerPath` computed 在渲染期重算，O(N) 遍历块 + 单条 path，与 `.canvas` 的 transform 同帧落盘（见 09-perf）。
> `Mindrizzle:canvas-transform` 每帧重派，监听方全部经 `editorGlobalEvents.ts` 共享派发：
> 归属块按事件目标祖先反查，其他块通过响应式 `activeEntries` 索引，只执行活跃监听。

## 图 7.2 块选中变化的连锁反应

```mermaid
flowchart TD
  A["state.selectedIds 变化"] --> B["watch 触发"]
  B --> C["派发 Mindrizzle:block-selection"]
  C --> D["useHoverUi onBlockSelectionChange<br/>仅 hover 中或已选中的块执行"]
  D --> E["blockSelected 更新"]
  E --> F["handleVisible 重算"]
  F --> G["updateHoverUi"]
  G --> H{"blockSelected 且 activeHover 为空？"}
  H -->|是| I["reassertHoverIfPointerInside"]
  H -->|否| J["跳过"]
  A --> K["selectedOutlineItems 重算"]
  A --> L["blockZ 重算（选中提层）"]
```

## 图 7.3 拖拽开始/结束的全局信号

```mermaid
flowchart TD
  A["startCustomDrag"] --> B["document.body.classList.add('block-handle-dragging')"]
  B --> C["hideAllBlockHandles()"]
  C --> D["向所有 .ProseMirror 派发 -9999 伪事件"]
  D --> E["block-handle body 类隐藏 popup"]
  D --> F["useHoverState onBlockStateChange 清 activeHover"]
  D --> G["useHoverUi updateHoverUi 提前返回"]

  H["onCustomDragUp"] --> I["document.body.classList.remove('block-handle-dragging')"]
  I --> J["popup / highlight 恢复"]
  I --> K["hover 恢复由指针自然触发"]
```

> `document.body.classList.contains('block-handle-dragging')` 是跨编辑器抑制 UI 的**全局 lock**。
> 编辑器内行拖拽（`useBlockDrag`）的起手 `pointerdown.prevent` 不派发兼容 `mousedown`，所以先上这把锁、再派 `Mindrizzle:block-drag-start`，
> 由富文本块收起选区工具栏与触摸手柄；拖拽期间的 `selectionchange` / `pointermove` 也读这把锁，不再重开工具栏。

## 图 7.3b 平移画布时收起 popup

```mermaid
flowchart TD
  A["isPanning 变 true"] --> B["body.classList.add('canvas-panning')<br/>CSS 隐藏 .block-handle-popup / 行高亮"]
  B --> C["useHoverState 跳过 hover 重算与 pointermove 重放"]
  B --> D["useHoverUi updateHoverUi 直接清空高亮、跳过测量"]
  E["isPanning 变 false"] --> F["body.classList.remove('canvas-panning')"]
  F --> G["补派一次 Mindrizzle:canvas-transform"]
  G --> H["按落定位置重算 placement 与行高亮"]
```

> 平移中 popup 与行高亮会跟着画布漂移、视觉抖动，所以整段平移都收起，落定后立刻回到最终位置。
> 同一套 body 类机制也用于拖块（`block-handle-dragging`），消费方只需读 `document.body.classList`。
> 右侧三个选择器（添加块 / 格式模式 / 格式详情）的 `pointerenter` 展开 WheelPicker 图标网格前也要查这把锁（`isCanvasGestureLocked`），
> 否则平移或拖块时指针扫过锚点就会弹出图标网格挡住画布。

## 图 7.4 右侧三态轮盘的滚轮切换

```mermaid
flowchart TD
  A["window wheel（捕获）"] --> B["AddBlockPicker.onWheel"]
  B --> C{"无选中且在 .canvas-container 内？"}
  C -->|否| Z["忽略"]
  C -->|是| D["preventDefault + 展开轮盘并切一格"]
  D --> D2["900ms 无滚动自动收起（悬浮不展开）"]

  F["window wheel（捕获）"] --> G["WheelPicker.onWheel"]
  G --> H{"轮盘已展开且指针在画布内？"}
  H -->|否| Z
  H -->|是| I["preventDefault + stopPropagation（不滚内容/滚动条）"]
  I --> I2{"距上次切换 < 40ms（同一手势残余）？"}
  I2 -->|是| Z
  I2 -->|否| I3["循环切换，弹窗三行滚动一格"]

  P["window pointerdown（捕获）"] --> Q{"Alt 弹窗正展开？"}
  Q -->|是| Q2["收起弹窗，直到重新按 Alt"]
  Q -->|否| Z

  K["window mouseup"] --> L["RichTextEditor.onSelectionMouseUp"]
  L --> M{"本轮按过 Alt 且选区在本文块内？"}
  M -->|否| Z
  M -->|是| N["v-overlay 确认：左键应用、右键取消"]
  N --> N2["确认层打开时隐藏选区工具栏<br/>关闭前禁止工具栏重现"]
```

> 富文本格式模式与添加块共用 `WheelPicker`（内部合成三态轮盘、图标网格与锚点），选择器统一 Teleport 到 `.canvas-container` 右侧中部。富文本锚点按住 Alt 展开轮盘；添加块锚点滚轮展开轮盘并切一格，停手 900ms 自动收起；两者悬浮都只展开图标网格，点击才切换，悬浮本身不改选中值。标题/字体颜色/背景高亮在下方挂详情轮盘：Alt+Ctrl+滚轮切换，悬浮展开网格；颜色详情为 12 色板 + 自定义取色器，Alt+Ctrl 时主轮盘让位。轮盘宽度按画布容器可用宽度封顶，超长选项文案走省略；展开/收起用盒体宽高从锚点生长以保持边框圆角清晰，内容层固定最终尺寸贴右裁切以避免逐帧重排列表，锚点底色描边阴影与图标延迟到收起结束再恢复以防闪烁。画布宽度 ≥960px 时锚点变成贴右边缘的竖向标签页（图标、当前项名称、展开箭头），悬浮或点击在右侧贴边展开选项清单（图标、标题、说明、选中勾与滚轮/Alt+滚轮/Alt+Ctrl+滚轮/Alt 选中应用等操作提示），再次点锚点、选中或点外部收起；原滚轮与 Alt 组合键操作完全保留，窄屏仍用三态滚轮与图标网格；选项清单/图标网格展开期间通过 wheelShortcutLock 冻结滚轮快捷切换，滚轮只滚动列表，避免展开后误切换。只有本轮按过 Alt 的选区才弹应用确认；选区上右键则直接应用当前 WheelPicker 模式并取消画布平移；普通滚轮不再切格式，否则会与块内滚动冲突。

## 图 7.7 触摸画布手势

```mermaid
flowchart TD
  A["画布 pointerdown（touch）"] --> B{"触点数"}
  B -->|2 个及以上| C["以触点中心位移平移画布"]
  B -->|1 个| D["等待手势判定"]
  D --> E{"超出移动阈值？"}
  E -->|是| F["单指滑动滚动画布"]
  E -->|否，长按到时| G{"起点在富文本？"}
  G -->|是| H["捕获指针到编辑器根节点<br/>caretPositionFromPoint → posAtDOM<br/>长按词语并建立 TextSelection"]
  H --> H0["手指按住继续滑动"]
  H0 --> H0a["活动端跟随手指<br/>pointermove 合并到 rAF + 亚像素位移过滤<br/>整词锚点不收缩"]
  H --> H1["显示左右两个选区手柄"]
  H1 --> H2["拖动手柄调整固定端与活动端"]
  H2 --> H3{"手柄/手指进入 editor-scroll 边缘？"}
  H3 -->|是| H4["rAF 滚动 editor-scroll<br/>手势内缓存滚动矩形<br/>继续更新活动端"]
  H3 -->|否| H5["按手柄位置更新活动端"]
  H4 --> H6["手指松开后显示选区工具栏"]
  H5 --> H6
  H6 --> H7{"再点同块？"}
  H7 -->|点在选区内| H8["保留选区并重新显示工具栏"]
  H7 -->|点在选区外| H9["折叠到光标并聚焦编辑"]
  G -->|否| I["启动块框选"]
  I --> J["单指滑动更新框选矩形"]

  K["收起态小图标收到 touch pointer"] --> K2["上下位移超过步长<br/>展开并切换一项"]
  K2 --> K3["剩余位移交给展开态 WheelPicker"]
  K3 --> L["捕获触点，持续接收位移"]
  L --> L2["按手势内 modelValue 累积滚动步数"]
  L2 --> M["循环更新 modelValue<br/>不传给画布平移"]
```

> 画布容器关闭浏览器默认触摸平移；短按不触发画布手势，单指滑动画布、双指按中心点平移。长按富文本时将触点捕获到编辑器根节点并选中命中的词语，随后显示起止手柄；按住继续滑动时活动端跟随手指，整词一侧不收缩，拖动手柄则只移动对应端；手柄或手指触及 `.editor-scroll` 边缘会 rAF 自动滚动并继续更新选区，松手后再显示工具栏，之后点在选区内保留选区、点在选区外才折叠到光标。长按选词不聚焦编辑器（移动端聚焦会弹键盘压缩视口），只有短按落光标才聚焦；手指按住期间给 ProseMirror 元素写内联 `user-select: none` / `-webkit-touch-callout: none` 并关闭原生长按菜单，避免浏览器原生选区与自绘手柄同时出现（内联样式只改目标元素，避免类选择器重算整棵编辑子树）；拖动与手柄调整都合并到 rAF 并过滤亚像素位移，收尾用最终坐标补一帧，滚动边缘判定在手势内缓存 `editor-scroll` 矩形。手柄位置与高亮都由 ProseMirror 文档选区计算，避免浏览器原生选区因触点捕获而滞后。长按前容忍少量手指漂移，块手柄弹层不进入画布平移手势；链接与嵌入组件（`[data-node-view-root]`）不接管触摸手势，保留其原生交互；手势被 `pointercancel`/失焦打断时统一清理触点与鼠标事件屏蔽，但系统长按接管时会把已建立的文本选区按「松手」收尾保留（否则选区刚出现就被取消清理抹掉）。长按代码输入区沿用原生选择；长按富文本但没有命中文字（内边距/空行）时退回选中整块，否则触屏没有入口能选中富文本块去移动或缩放；长按其它画布位置后移动则框选块，长按块后不移动会选中起始块。添加块小图标上的上下滑动首步即展开并切换，滑动跟踪挂在 window 捕获阶段（`setPointerCapture` 在画布缩放 ≠100% 时会被丢弃，手势会退化成点按），因此手指移出 36px 锚点也能继续累计；剩余位移由展开态 WheelPicker 捕获并消费；轮盘覆盖透明锚点，保证右侧触摸也能开始手势；同一手势的滚动步数按当前模式累积，避免连续触摸事件丢步。触屏没有 hover，点按锚点同样能展开/收起图标网格作为备用切换入口；滚轮只有在块内滚动容器还能朝该方向滚动时才被它消费，滚到顶/底后交还轮盘。添加块预览只在可悬停的指针下显示（按 `(hover: hover)` 能力判定，窄桌面窗口照常显示）；预览框移出视口时不画鼠标旁的箭头，改由 `ViewportEdgeMarkers` 的副色描边提示方向（`buildRectEdgeMarkerPath`，与视口外块提示同一套几何）。

## 图 7.6 富文本选区工具栏与右键格式应用

```mermaid
flowchart TD
  A["鼠标选中文字<br/>selectionchange"] --> B["useTextSelectionHighlight<br/>绘制圆角选区"]
  B --> C{"指针位于选区文字？"}
  C -->|否| Z["隐藏工具栏"]
  C -->|是| D["选区上方显示两个菜单"]
  D --> E["格式菜单：段落 / 对齐 / 加粗 / 斜体 / 字号 / 颜色"]
  E --> P["段落格式触发重排<br/>下一帧重测选区并同步工具栏位置"]
  D --> F["链接菜单：填写地址 / 移除"]
  D --> F0["剪贴板菜单：复制 / 粘贴纯文本"]
  D --> G{"画布内按键？"}
  G -->|左键到别处| H["ProseMirror 折叠选区<br/>selectionchange 隐藏菜单"]
  G -->|右键按下| I["MdrCanvas 记录选区右键候选<br/>并启动平移会话"]
  I --> J{"位移超过拖拽阈值？"}
  J -->|是| L["继续画布平移<br/>松手不应用格式"]
  J -->|否，右键松手| K["派发 Mindrizzle:rich-text-context-format"]
  K --> M["RichTextEditor 校验选区归属"]
  M --> N["应用当前 WheelPicker 模式<br/>停止平移会话"]
```

> 工具栏 Teleport 到 `.canvas-floating-layer`，该层与 `.canvas` 同步 pan/zoom，并用 `position: fixed` 叠在视口层、额外补偿 `.canvas-container` 相对视口的偏移：`.canvas-container` 的 `overflow: clip` 会裁掉超出容器的内容，不脱离的话近顶部/边缘的工具栏会被裁在 v-toolbar 或容器工具栏下面；位置由选区和视口空间计算，优先放在不遮挡选区的一侧，一侧放不下时才换到另一侧，并在视口边缘约束水平位置。`selectionchange`、块内滚动、`visualViewport`/window resize、内容重排、画布 zoom 变化都合并到 rAF 后再刷新工具栏与手柄；手势拖动与只读态直接短路隐藏，`hideTextSelectionToolbar` 幂等以免逐事件写 reactive。菜单（标题下拉、字号、字体/背景取色器）展开、指针停在工具栏上，或取色弹层仍挂载时，工具栏一律不收起——工具栏一卸载，取色器会跟着消失。触摸端没有 hover，交互态由 window 捕获阶段的 `pointerdown` 维护：目标落在 `.text-selection-toolbar` / `.text-selection-color-picker` / 选区手柄（含 Teleport 到 `.v-overlay-container` 的弹层）时置为交互中并直接返回，否则点取色弹窗会被当成"点外部"而收起整条工具栏并重置触摸选区。共享派发会把归属块的 `pointermove` 派进来，无文本选区或拖选建立选区期间直接短路，工具栏未展开时也不写位置状态，避免每次悬停都触发重渲染；收起只在指针悬停移开时发生：松手点常落在选区外一像素、选区/内容刷新时指针也可能在矩形外，这两类刷新都不触发收起；`isTextSelectionDragging` 在 window 捕获阶段的 `pointerup`/`pointercancel` 兜底复位，避免编辑器内 DOM 被选区更新替换、mouseup 冒泡不到 window 时标记永久为 true 而让工具栏再也弹不出来。段落样式改变后等待渲染及下一帧重新测量选区，避免标题/正文重排后工具栏仍停留在旧位置；工具栏交互期间以 ProseMirror 文档选区作为定位来源，防止控件焦点切换让原生选区矩形过期。画布平移按住指针期间跳过选区几何测量，工具栏随同步变换层合成移动，松手后再刷新定位。入场/离场有淡入缩放过渡，菜单与选区之间有透明 hover 桥接并延迟收起。浮动工具栏按 Office 功能区分组：段落样式、字体切换、字号、颜色与剪贴板各自成组，使用 Vuetify 的紧凑密度和组件布局；字体颜色、背景颜色的名称与其它组一样放在控件下方，取色器弹层打开或应用颜色期间保持工具栏可见。颜色控件保留各自的清除按钮，功能区按可用宽度换行防止溢出。输入控件获得焦点时，选区高亮回退到 ProseMirror 文档选区绘制，避免原生焦点选区替换导致高亮消失。浮动工具栏与右侧 WheelPicker 的「字号」详情菜单共用 `fontSize` mark；右侧详情首项可移除自定义字号。工具栏新增「对齐」组与「链接」输入行：对齐与右侧 WheelPicker 的「对齐」详情共用 `textAlign` 属性（左/中/右/两端）；链接只放行 http/https/mailto/tel，裸域名补 `https://`，`javascript:` 等其它协议一律拒绝，编辑态需 Ctrl/Cmd 点击才打开、只读态单击即打开，避免影响落光标。`@` 触发 `MentionMenu`，候选来自标签库与当前工作区便签（便签列表在首次打开菜单时才拉取，排除当前笔记），插入行内原子 `mention` 节点并随文档 JSON 保存；Ctrl/Cmd 点击标签跳到便签集筛选、点击便签经 `useOpenNote` 打开。选区右键按下先进入平移候选，只有松手位移未超过阈值才应用当前 WheelPicker 样式；拖拽超过阈值时保持原有画布平移行为。左键点击其它位置仍走 ProseMirror 默认折叠选区；但拖选文字时松手落在块外会以起止目标的公共祖先派发 `click`，这不是点空白，MdrCanvas 按 mousedown 起点是否在 `.editor-mount.ProseMirror` 内区分，保留块选中与文本选区。

## 图 7.5 富文本原子块（插入组件 / 公式块）的键盘与选区

```mermaid
flowchart TD
  A["插入组件：insertVueComponent(At)"] --> B["placeCaretAfterEmbed<br/>节点后补空段落 + TextSelection"]
  B --> C["用户继续打字落在组件之后<br/>组件与数据不被替换"]

  D["组件被 NodeSelection 选中<br/>（工具条点击 / 拖拽 / 粘贴后）"] --> E["atom-block-keyboard.handleKeyDown"]
  E --> F{"可打印字符？"}
  F -->|是| G["光标让到节点后，交给默认输入处理"]
  F -->|否| H{"方向键？"}
  H -->|是| I["光标越到节点前/后，阻止默认行为"]
  H -->|否| J["交给 baseKeymap<br/>Delete/Backspace 仍可显式删除"]

  K["点击组件工具条"] --> L["selectBlock()<br/>NodeSelection + view.focus()"]
  L --> M["Ctrl+C 走 toDOM 序列化<br/>粘贴经 parseDOM 校验 uuid / props / 尺寸"]

  N["点击嵌入块左右/上下的空隙"] --> O["GapCursor<br/>原生光标被 hideselection 隐藏"]
  O --> P["selectionStyles.css 画块间隙光标<br/>（不带样式时完全不可见）"]
  O --> Q["可打印字符 → caretFromGap<br/>补空段落把光标接进去"]

  R["鼠标拖拽选中文字<br/>selectionchange / 滚动 / 内容尺寸变化"] --> R0["useTextSelectionHighlight.scheduleUpdate<br/>同帧合并为一次（不再监听全局 scroll 捕获）"]
  R0 --> S["按行取 getClientRects<br/>减滚动原点后经 layoutToCanvasCss 折成层内 CSS 长度"]
  S --> S1{"选区跨越嵌入块？"}
  S1 -->|是| S2["整块取子元素并集包围盒<br/>丢弃块内逐行矩形"]
  S1 -->|否| T["原生 .ProseMirror ::selection 置透明<br/>嵌入块内部仍用浏览器原生高亮"]
  S2 --> T2["编辑器根加 is-embed-spanning<br/>块内原生高亮一并透明"]

  U["代码块 textarea 选区<br/>pointerdown 拖拽 / select / keyup / scroll"] --> V["selectionStart/End 在高亮层上取 Range<br/>拖拽期 rAF 合并量算，自绘 .selection-rect"]
```

> 插入组件与公式块都是 atom block：被 NodeSelection 选中时，ProseMirror 的默认输入语义是「替换选区」，一次按键就会连组件带数据一起删掉。因此插入命令不建立 NodeSelection，键盘入口统一经 `atom-block-keyboard.ts` 把光标让到节点之外；组件内容区继续 `stopPropagation` 保留业务输入，工具条承担「选中整块」的选择把手。
>
> 嵌入块底栏的「拖出成画布块 / 拖动改变大小」同样只能吃 `pointerdown`：工具条在 ProseMirror 内、触屏不会补发可用的 `mousemove`，所以起手与拖动全程走 pointer 事件（window 捕获 + `pointercancel` 收尾），按钮再加 `touch-action: none` 以免手指拖动被块内滚动吃掉。
>
> 原子块以 `inline-flex` 参与行内排版，块左右会留出可点击的空隙，PM 在那里只能放 GapCursor，而 `defineGapCursor()` 只带插件不带样式（`::selection`/`.ProseMirror-selectednode` 默认值也不随主题），三类选区样式统一收在 `selectionStyles.css`，它由 `RichTextEditor.vue` 随懒加载块一同引入。
>
> 文字选区要圆角只能自绘：`::selection` 不支持圆角，所以原生高亮置透明、按行铺圆角块；高亮层在 `.editor-scroll-shell` 里（不在 `.ProseMirror` 内，否则会被当成文档变更），坐标是 `.canvas` zoom 空间内的 CSS 长度，所以量到的 BCR 差值需先折回视觉、再除以 zoom（`layoutToCanvasCss`）。`selectionchange` / 块内滚动 / resize 统一走 `scheduleUpdate` 合并到一帧；不监听全局 `scroll` 捕获，因为画布平移时块内选区与滚动原点同步位移、相对位置不变。选区跨过嵌入块时整块当一个选区：只取被 `intersectsNode` 命中、且不包含选区公共祖先的 `[data-node-view-root]`（其 `display: contents` 没有盒子，包围盒按子元素并集算），丢掉落在这块包围盒里的逐行矩形，并给编辑器根加 `is-embed-spanning` 把块内文字的原生高亮一并置透明，否则会露出块内逐行文本选区。选区完全落在嵌入块内部（如任务行 textarea）时不接管，仍用浏览器原生选区。
>
> 嵌入块自己要接管选区时，用比 `:where(.editor-mount.ProseMirror) ::selection` 更高的优先级把原生高亮关掉：代码块就是按 `selectionStart/End` 在高亮层 `code` 上取 Range，再画到 textarea 上的 `.selection-layer`（两层同字体、滚动同步，坐标同样折回布局像素）。

## 图 7.7 输入 + 打开内联块菜单与外部富文本 / markdown 粘贴

```mermaid
flowchart TD
  A["输入 + 或 +关键字"] --> B["AutocompleteRoot 按正则匹配<br/>空白/行首后的 +，菜单项来自 blockDefinitions 的 embed 块"]
  B --> C["选择项 → insertVueComponent(nodeName, defaultProps)"]
  C --> D["删除 +匹配文本<br/>光标按 placeCaretAfterEmbed 落在节点后"]

  F["编辑器 paste 事件"] --> G{"剪贴板 HTML 含 data-pm-slice？"}
  G -->|是| H["走默认 parseFromClipboard<br/>embedPasteRule 换 uuid 并复制资产"]
  G -->|否| I["clipboard-paste.handlePaste 接管"]
  I --> J["HTML 经 DOMPurify 清洗后剥掉伪造嵌入标记<br/>markdown 由 marked 转 HTML"]
  J --> K["pre → CodeBlock、table → TableBlock<br/>img 下载/解码写入组件目录 → ImageBlock"]
  K --> L["DOMParser.parseSlice 插入<br/>标题 / 列表 / 引用 / 行内格式沿用 schema"]
  L --> M["末尾非文本块时补空段落<br/>光标落到段内，拖出后文档仍合法"]
```

> 与 `/`（SlashMenu）、`@`（MentionMenu）一致，`+` 触发 `PlusMenu` 输入菜单：只在行首或空白后的 `+` 匹配，避免 C++、a+b 误弹，`+` 后可继续输入关键字过滤；菜单项动态来自注册表里声明了 `embed` 的非 devOnly 块，默认 props 由 `defaultConfig()` 经 `embed.toProps()` 生成，因此新增可嵌入块无需改菜单。外部粘贴由 `clipboardPastePlugin` 的 `handlePaste` 统一接管：内部复制（HTML 带 `data-pm-slice`）仍走 ProseMirror 默认解析与 `embedPasteRule`；外部内容先清洗再转成标准 DOM，代码块 / 表格 / 图片直接生成对应内嵌节点，图片文件或可下载图片写入该节点 uuid 的 `ComponentsData` 目录，失败退化为链接文本；纯文本仅在 `looksLikeMarkdown` 判定含 markdown 语法时才转富文本，否则保持默认纯文本粘贴；若剪贴板同时带语法高亮用的浅层 HTML（如从 VS Code 复制 markdown），仍优先按纯文本 markdown 转换。粘贴结束后若文档末尾不是文本块，会补一个空段落并放置光标，避免只剩嵌入块时既没有光标落点、拖出成块删掉节点后文档也非法；拖出成块本身在文档仅剩一个节点时也会用空段落替换。富文本内容只在挂载与 `loadConfig` 时外部加载，`syncComponentData` 回写 `config.content` 不再触发回灌，否则拖出删除节点前保存的旧内容会在 Vue 下一帧把已删节点重新套回来。为此 schema 新增 `code` mark 与 `hardBreak` 节点。

## 维护提示

- 新增事件 → 更新 02-contracts + 本文件对应图
- 改事件监听顺序 → 更新图
