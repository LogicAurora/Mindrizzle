<!-- 最后验证: 2026-12-19 -->

# 08 序列化与加载

## 图 8.1 save 数据流

```mermaid
flowchart TD
  A["save()"] --> B["syncComponentData 拉取各组件 saveConfig（跳过虚拟化块）"]
  B --> C["计算块群包围盒中心 cx, cy"]
  C --> D["toSaveRect 相对 origin + pan - 中心"]
  D --> E["序列化 items（单一 layout）"]
  E --> F["序列化 origin + links + annotations"]
  F --> G["返回 JSON 字符串"]
```

## 图 8.2 load 数据流

```mermaid
flowchart TD
  A["load(raw)"] --> R["resetDocumentState：中止会话、清选择/浮层/批注/链接/z/虚拟任务，重置 pan/zoom，documentEpoch++"]
  R --> B{"raw 为空或 JSON 损坏？"}
  B -->|是| Z["保留重置后的空画布"]
  B -->|否| C{"格式？"}
  C -->|数组| D["state.items = map(normalizeLoadedItem)"]
  C -->|含 items| E["读取 origin + items"]
  E --> F["map(normalizeLoadedItem)"]
  D --> G["pan = 0"]
  F --> G
  G --> H["清 virtualSnapshots / virtualScrolls"]
  H --> I["reconcileVirtualBlocks 首次定虚拟集"]
  I --> J["linkedPairs + annotations 恢复"]
  J --> K["nextTick × 2"]
  K --> L["autoArrange"]
  L --> M["reconcileVirtualBlocks 二次定虚拟集"]
  M --> N["loadConfig 各组件"]
  N --> O["recomputeMasks"]
```

- `documentEpoch` 参与块 key：复制出的笔记与原笔记 uuid 可能相同，切文档时仍能强制卸载重建块实例。
- 标签切换在同一 `Editor` / `MdrCanvas` 实例内完成：旧标签用 `MdrCanvas.save()` 写入内存快照（含未保存改动），目标标签优先用快照经 `MdrCanvas.load()` 恢复；不触发路由过渡、不弹保存确认，也不强制落盘。

## 图 8.8 打开前的块预加载

```mermaid
flowchart TD
  A["便签卡片 / 外部文件打开"] --> B["getNoteBody 并行启动"]
  B --> C["loadEditorComponent 预载编辑页 chunk"]
  B --> D["preloadEditorBlocks 等正文返回"]
  D --> E["JSON.parse 收集 items[*].component"]
  E --> F["blockDefinitionOf 校验已知块"]
  F --> G["preloadBlockComponent 触发记忆化异步 loader"]
  G --> H["块组件 chunk 与 richTextExtension 在过渡帘内就绪"]
  H --> I["MdrCanvas.load 挂载时直接命中已解析组件"]
```

- 非 raw 块在 `canvasComponents.ts` 注册时用记忆化 loader（同一 loading Promise 共享预加载与 `defineAsyncComponent`），避免挂载时二次 import。
- 预加载只是提速：`preloadEditorBlocks` 内部吞掉失败，不阻断打开；`Editor.vue` 直接进入（无 pending body）时也会并行调用 `preloadNoteBlocks`。

## 图 8.6 自动保存与离开保护

```mermaid
flowchart TD
  A["load 完成"] --> B["MdrCanvas.save 建立已保存快照，isLoaded = true"]
  C["输入 / 指针 / 组合输入事件"] --> D["1.2s 防抖触发"]
  D --> E{"序列化内容与快照不同？"}
  E -->|否| F["保持已保存"]
  E -->|是| G["setNoteBody(recordActivity: false)"]
  G -->|成功| H["更新快照，工具栏显示 已保存"]
  G -->|失败| I["状态显示 保存失败，保留快照"]
  J["离开编辑页 / 关闭当前标签 / 关闭窗口"] --> K["cancelAutoSave + flushActiveEditor / 路由守卫"]
  K --> L{"仍有未保存改动？"}
  L -->|否| M["允许导航或退出"]
  L -->|是| N["立即 persistContent"]
  N -->|成功| M
  N -->|失败| O["弹窗：继续编辑 / 不保存 / 重试保存并离开"]
```

- 标签切换改为在同一编辑器实例内保存/加载内存快照，未保存改动随标签保留，不经过离开守卫；关闭任意未保存标签页、离开编辑页或退出应用才触发保存确认。选择「不保存」离开时会把该标签快照退回上次落盘内容，避免再次打开时复原已放弃的改动。
- 标签页控件通过 `unsavedTabKeys` 展示未保存圆点：当前标签在编辑事件、失焦、自动保存比对后同步，非当前标签由切走时快照的 `body !== savedBody` 决定；关闭非当前未保存标签会直接保存其快照正文，无需切回该标签。

- 自动保存只比对 `MdrCanvas.save()` 的序列化结果，纯浏览、平移不会写盘；1.2s 防抖仅在交互事件后触发一次比对。
- 默认画布始终自动保存；工作区/外部文件默认关闭自动保存，需在设置「界面 → 笔记自动保存」开启（设置键 `editor:auto-save`，默认关）。关闭时工具栏显示「未保存」，离开编辑页会弹「保存并离开 / 不保存 / 继续编辑」确认框。
- 自动保存传 `recordActivity: false`，避免每次防抖写盘污染热力图与连续创作统计；手动保存仍记录活动。
- 离开编辑页路由守卫与关闭当前标签在自动保存开启时先尝试立即刷盘，失败才弹确认框；窗口 blur、`visibilitychange=hidden` 仅在允许自动保存时写盘。`editorFlush.ts` 把当前编辑器刷盘句柄暴露给 `App.vue`：退出应用时自动保存开启则静默刷盘，关闭时若未保存则弹「保存并离开 / 不保存 / 继续编辑」，取消会中止退出；浏览器 `beforeunload` 对关闭自动保存的未保存改动触发原生确认。
- 新建空白笔记在 `blankNote.ts` 记入待定集合；首次成功写盘（正文、元信息、另存为或手动保存）即清除标记。离开编辑页、关闭标签或退出应用时若标记仍在，说明文件从未写入内容，直接删除该 `.mdrf` 并清掉最近打开记录。
- 路由守卫取消导航时，编辑器过渡流程必须识别 `router.push` 返回的导航失败并结束，不能继续等待新编辑页的加载完成信号。
- 多标签页由 `editorTabs.ts` 维护同会话打开列表与正文快照（`body` 当前内存内容 + `savedBody` 最近落盘内容）；标签切换在同一 `Editor` 实例内串行执行：取消自动保存 → 等 `saveChain` → 保存当前 `MdrCanvas.save()` 快照 → 更新笔记上下文 → `MdrCanvas.load()` 目标快照或磁盘正文，随后 `router.replace` 同步当前路由。路由监听负责处理外部 `useOpenNote` 的编辑页内打开，并在切换完成后结束过渡帘；`App.vue` 的编辑页 key 固定为 `editor`，路由变更不再重建编辑页。
- 关闭任意未保存标签都会弹「继续编辑 / 不保存 / 保存并关闭」确认；关闭当前标签切到相邻标签或 `/home`，关闭最后一个标签时跳过路由离开守卫避免重复确认；关闭非当前标签在未保存时保存其快照正文后移除。进入/离开编辑页仍由 `App.vue` 的 `<Transition mode="out-in">` 处理，避免 `.canvas-container` 内 Teleport 浮层挂到旧容器后在卸载时消失。

## 图 8.3 normalizeLoadedItem 数据分支

```mermaid
flowchart TD
  A["normalizeLoadedItem(it)"] --> B["component 未知则回落 RichTextEditor"]
  B --> C["读取 it.layout 并补默认尺寸"]
  C --> D["坐标类型兜底归 0"]
  D --> E["读取布尔 arranged"]
  E --> F["markRaw 返回"]
```

## 组件私有文件（ComponentsData）

- 归档内固定结构：`meta.json`、`body.json`、`ComponentsData/<组件 UUID>/<相对路径>`，随 `.mdrf` 一起打包。
- 前端唯一入口 `src/utils/componentDataStore.ts`，URL 形如 `mdrfcd://<笔记名>/<组件 UUID>/<相对路径>`。
- 写入/删除：与正文共用同一份命名缓存（命中则不解包）→ 改文件 → 原子重打包，不再额外失效暂存区。
- 读取/list/exists 直接从归档流里找条目，不落盘。

## 图 8.5 归档读写与缓存

```mermaid
flowchart TD
  subgraph 读路径
    L["fetch_file_list（目录扫描）"] --> M["get_mdr_file_meta"]
    M --> M1{"缓存签名匹配？"}
    M1 -->|是| M2["直读缓存 meta.json"]
    M1 -->|否| M3["extract_meta 流式扫描到 meta.json"]
    D["get_mdr_file_body"] --> D1{"缓存签名匹配？"}
    D1 -->|是| D2["直读缓存 body.json"]
    D1 -->|否| D3["整包解包到命名缓存 + 写签名"]
  end
  subgraph 写路径
    W["set_mdr_file_body / set_mdr_file_meta / 组件数据写删"] --> W1["open_note_cache"]
    W1 --> W2["改缓存内文件"]
    W2 --> W3["pack_cache_atomic 整包重写"]
    W3 --> W4["刷新缓存签名"]
  end
```

- 缓存目录 `Mindrizzle_<pid>_<归档路径>` 跨调用存活；签名文件 `<目录>.synced` 记录归档大小与 mtime，
  放在目录外避免被 `pack_cache` 打进 `.mdrf`。归档被外部改写时签名不匹配，自动整包重解。
- **打包不可省**：`.mdrf` 是整包 tar(+gzip)，任何写入都要全量重写；优化点只在「不重复解包」——
  打开→保存→关闭→再打开只需一次解包。
- 失效点：`move_*` / `delete_mdrf_file` 调 `invalidate_named`；`rename_mdrf_file` 把缓存目录一起改名（签名不变，继续可用），
  需要同时改标题时在改名前后的同一份缓存上再打包一次。
- 重命名只在「标题 == 旧文件名」时才传 `mdrFileInfo`，用户自定义过标题的笔记纯改名不会整包重写。

## 笔记定位（工作区 / 外部文件）

- 前端文件接口集中在 `src/fileOperations/`：`types.ts` 定义请求类型，`index.ts` 路由到 Tauri IPC 或浏览器端 `browserStore.ts`；界面层使用命名方法，不直接传命令名和参数对象。
- 默认工作区：只传 `fileName`，后端拼到用户文档目录 `Mindrizzle/`。
- 自定义工作区：额外传 `dir`（绝对目录），归档为 `dir/<fileName>.mdrf`。
- 外部文件：传 `filePath`（绝对路径），后端直接读写该归档，保存写回原文件。
- 默认草稿：`NoteFileLocation` 新增 `draft`，后端固定指向应用配置目录的 `default.mdrf`（与 `settings.json` 同目录），不在任何工作区列表中；首次读取或写入时自动初始化空归档，不进入工作区文件扫描。
- 启动路由 `/` 由 `Startup.vue` 占据：先消费系统关联文件待处理请求，没有再按「设置 → 界面 → 启动页面」打开首页（`/home`，默认）、默认画布（`useOpenNote({ kind: 'draft' })`）或便签集（`/set`）；首页同时作为导航与异常回退页。
- 另存为通过 `save_mdr_file_as` 把当前归档复制到目标工作区并重写元信息，默认草稿保留；成功后路由替换到新文件并重命名当前标签。
- 概览、最近打开、统计与工作区分别由 `/home`、`/set?workspace=recent`、`/stats`、`/workspaces` 承担；`fetch_file_list` 逻辑不变。
- 文件 IPC 统一收 `request` 结构体；`WorkspaceLocation` 用 `default` / `custom { dir }` 区分工作区，`NoteFileLocation` 用 `workspace { fileName, workspace }` / `externalFile { fileName, filePath }` 区分归档来源，互斥位置不再由多个可空字段表达。缓存键改用归档绝对路径，避免不同工作区同名笔记互相覆盖。
- 网页端上传的 `.mdrf` 解包后只作为**外部文件副本**存进 IndexedDB（不写文件索引），打开与保存都按副本名读写。
- 「移动到工作区」入口在便签卡片的更多操作菜单：工作区内的笔记与外部文件共用 `move_mdr_file`，由 `NoteFileLocation` 区分来源；网页端副本由 `moveLocalNoteToWorkspace` 把副本名补进文件索引。

## 图 8.7 操作系统关联打开

```mermaid
flowchart TD
  A["双击 .mdrf / 命令行参数"] --> B["Rust mdrf_open 解析路径"]
  B --> C{"应用已运行？"}
  C -->|否| D["setup 读取启动参数"]
  C -->|是| E["single-instance 回调收到 argv"]
  F["macOS RunEvent::Opened"] --> B
  D --> G["登记待取请求 + 发送 mdrf-open-file"]
  E --> G
  G --> H["App.vue watchOsOpenFile（按 id 去重）"]
  H --> I{"事件未被接收？"}
  I -->|是| J["前端启动时 take_pending_open_file 兜底"]
  I -->|否| K["useOpenNote(externalFile)"]
  J --> K
  K --> L["编辑器路由 ?path=<绝对路径>"]
  L --> M["保存写回原 .mdrf"]
```

- 关联声明在 `src-tauri/tauri.conf.json` 的 `bundle.fileAssociations`，扩展名 `mdrf`，MIME `application/x-mindrizzle-mdrf`。
- Linux 打包额外安装 shared-mime-info 定义与 `application-x-mindrizzle-mdrf` 图标（源自 `file-icon.svg`），deb/rpm 的 postinst/postrm 刷新 MIME、图标与 desktop 数据库。
- Windows 由 NSIS 钩子把 `.mdrf` 的 `DefaultIcon` 指向随包分发的 `mdrf.ico`；macOS 用 `macos-info.plist` 覆写文档类型并指定 `CFBundleTypeIconFile=mdrf.icns`。
- 启动早期前端监听尚未挂载，因此请求同时留在 `PENDING_OPEN_FILE`，由 `take_pending_open_file` 兜底；事件与兜底拉取共用请求 id，避免同一次打开执行两遍。

## 图 8.4 跨画布剪贴板

```mermaid
flowchart TD
  A["copySelection()"] --> B["flushConfig 拉实时内容<br/>选中块快照 + 选中集内的 links"]
  B --> C["pushClipboardEntry 补 source/createdAt"]
  C --> D["localStorage 持久化，最多 20 条"]
  D --> E["pasteBlocks(entry)"]
  E --> F{"来源笔记 == 当前笔记？"}
  F -->|是| G["原坐标起步，与现有块重叠则 +32 递推"]
  F -->|否| H["落到当前视口中心"]
  G --> I["新 uuid 建块"]
  H --> I
  I --> I1["行内组件节点换新 uuid"]
  I1 --> J["copyComponentFiles 按 source 搬块与行内组件资产"]
  J --> K["links 映射到新 uuid"]
  K --> L["选中新块 + recomputeMasks"]
```

- 剪贴板是应用级共享数据（`src/utils/blockClipboard.ts`），跨便签保留历史；内容相同的复制只刷新时间并提到最前。
- 块只看 `config` / `layout` / `arranged`，不依赖原块实例；粘贴后原块再改不会影响已复制内容。
- 复制前先走 `flushedConfigOf`（`flushConfig() ?? saveConfig()`），否则仍在编辑的富文本块会复制到上次保存时的旧正文。
- 富文本里的行内组件（`vueComponent` 节点的 `attrs.uuid`）在粘贴时统一换新 uuid，并按来源笔记把组件数据目录复制到新 uuid；同一次粘贴内重复引用的同一 uuid 共用一个新目录。
- 编辑器内 Ctrl+C/V 由 `embedPasteRule`（`transformPasted`）处理：复制/剪切时 `embedCopySourcePlugin` 按 uuid 记下来源笔记，粘贴时从来源笔记搬到新 uuid，跨笔记也能取到资产；编辑器内拖拽移动沿用原 uuid，不复制目录。
- 资产文件按 `NoteFileLocation` 定位：`ComponentDataStore` 支持显式传入来源笔记，`copyComponentFiles` 从源笔记读、写入当前笔记。

## 兼容规则速查

- 块标识字段为 `uuid`（放置时生成、持久化），不做旧 `id` 字段兼容
- `origin` 坐标归一化：保存时减去块群中心，加载时归零 pan；批注笔画点与文本框 `x/y` 走同一偏移
- 批注 `annotations` 缺失时视为空数组；连接线两端块不存在时丢弃；颜色/锚点/弯曲/字号等可选字段非法时回退默认
- 画布文件只使用单一 `layout` 与布尔 `arranged`；不兼容旧扁平块数据或双布局数据
- 旧剪贴板条目不含单一布局时直接丢弃

## 维护提示

- 新增字段 → 更新图 8.1、8.3
- 改兼容规则 → 更新图 8.3 + 加测试
- 改复制/粘贴语义 → 更新图 8.4
- 改批注结构 → 更新图 8.1、8.2 与 12-annotation
- 改编辑器保存或离开保护 → 更新图 8.6
- 改打开前的块预加载 → 更新图 8.8
