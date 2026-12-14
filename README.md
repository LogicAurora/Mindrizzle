<div align="center">

<h1 align="center"><img src="./src-tauri/icons/source/app-icon.png" alt="" width="64" valign="middle"> Mindrizzle</h1>

**Catch your mind drizzle.**<br>
**让想法有处可落，让笔记自然成形。**<br>
不想安装？可以直接试用[网页版](https://mindrizzle.pages.dev/)。<br>
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB.svg)](https://tauri.app/)
[![Vue](https://img.shields.io/badge/Vue-3-42B883.svg)](https://vuejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6.svg)](https://www.typescriptlang.org/)
[![Bun](https://img.shields.io/badge/Bun-runtime-000000.svg)](https://bun.sh/)
[![Version](https://img.shields.io/badge/version-alpha_0.0.1-orange.svg)](package.json)
[![Top Language](https://img.shields.io/github/languages/top/LogicAurora/Mindrizzle.svg)](https://github.com/LogicAurora/Mindrizzle)
[![GitHub Stars](https://img.shields.io/github/stars/LogicAurora/Mindrizzle.svg?style=flat)](https://github.com/LogicAurora/Mindrizzle/stargazers)
[![Commit Activity](https://img.shields.io/github/commit-activity/y/LogicAurora/Mindrizzle.svg)](https://github.com/LogicAurora/Mindrizzle/commits/main/)
[![Visitors](https://komarev.com/ghpvc/?username=LogicAurora&repo=Mindrizzle&label=visitors&color=blue)](https://github.com/LogicAurora/Mindrizzle)
[![FOSSA Status](https://app.fossa.com/api/projects/git%2Bgithub.com%2FLogicAurora%2FMindrizzle.svg?type=shield)](https://app.fossa.com/projects/git%2Bgithub.com%2FLogicAurora%2FMindrizzle?ref=badge_shield)

</div>

Mindrizzle 是一款画布式桌面笔记应用：文字、代码与零散的念头，都能铺展在同一张无限画布上，自由落位、彼此连接，在梳理中渐渐成形。与必须从标题一路写到结尾的长文档不同，Mindrizzle 把笔记拆成可以独立编辑和移动的内容块，让记录顺序不必等于最终结构。

你可以先写下一个问题，再补上相关解释、代码片段或数学公式；当它们之间的联系逐渐清晰时，再把内容块移动、缩放、排列或联结起来。画布本身可以平移和缩放，因此笔记既能从一个局部开始，也能逐步展开成更大的思路图。无需先想好完整提纲，整理本身就是记录过程的一部分。

它可以用于课程与阅读笔记：把概念、例子、公式放在一起对照；也可以用于项目探索：在同一画布上并排记录问题、实现片段和待确认的想法；还可以用来收集灵感：先把零散念头放下来，等有空时再重新组织。Mindrizzle 更适合开放式草稿和可视化整理，而不是替代需要严格章节结构的正式文档。

Mindrizzle 目前处于 alpha 阶段，界面、交互与文件格式可能继续调整。欢迎试用、反馈问题，或通过 Issue 和 Pull Request 参与改进。

## 功能概览

### 画布

- **自由布局**：块可创建、移动、缩放和排列，支持框选、多选、吸附对齐与桌面端瀑布流整理；移动端自动改为竖直堆叠。
- **联结与批注**：块与块之间可建立带方向的连接线，端点自动贴边并随块移动；批注模式支持画笔、文本和连线。
- **编辑控制**：编辑/只读模式、删除选中块、画布平移与 0.5×–3× 缩放，并可预览移动端布局。
- **流畅性**：视口外块虚拟化、拖拽期命令式渲染，块多时仍保持可交互。

### 内容块

| 块类型   | 说明                                                                    |
| -------- | ----------------------------------------------------------------------- |
| 富文本   | 标题、列表、引用、粗斜体、下划线、行内/块级公式，支持段落拖拽与格式模式 |
| 代码块   | CodeMirror 编辑、语法高亮、复制，支持纯文本及 12 种常用语言             |
| 图片     | 本地图片，支持适应 / 拉伸 / 平铺等填充方式                              |
| 附件     | 任意文件随笔记归档，可另存到本地                                        |
| 链接     | 记录网址并抓取标题与描述                                                |
| 表格     | vxe-table 编辑、行列增删、合并单元格、TSV 复制粘贴                      |
| 任务清单 | 可勾选任务，支持标题                                                    |
| Mermaid  | 源码编辑与图表预览                                                      |
| 测试台   | 开发调试用块，不属于普通用户功能                                        |

富文本块内可直接嵌入上述内容块（表格、图片、代码等），也可以从嵌入状态拖出成独立块；附件等私有文件跟随块 UUID 存放。

### 组织与检索

- **首页**：最近打开 / 最近更新、置顶笔记、标签云、90 天创作热力图与统计，并提供首次使用引导。
- **便签集**：创建、搜索、按标签与工作区筛选、排序；支持多选后批量复制、删除、重命名与移动，卡片可导出 HTML。
- **工作区**：默认工作区之外可添加自定义目录，也能直接打开外部 `.mdrf` 文件并从外部列表管理。
- **最近编辑时间**：列表显示的时间来自归档文件 mtime，保存正文后自动刷新。

### 导出与外观

- **导出**：把画布导出为可独立打开的 HTML 查看器，或按 A4 分页打印 / 另存为 PDF；导出固定浅色主题并内联样式、图片与 Mermaid。
- **主题**：浅色、深色、跟随系统，可自定义主题主色。
- **设置**：外观、界面、高级（含 Linux WebKit 渲染兼容项）、关于（版本、更新通道、开源鸣谢、诊断信息）。

### 存档与更新

- **本地优先**：桌面版在本机读写 `.mdrf` 归档，不需要云端账号；安装后关联 `.mdrf`，双击即可打开。
- **网页预览**：浏览器端使用 `IndexedDB`，支持导入 / 导出 `.mdrf` 副本。
- **更新通道**：应用内更新支持 `stable` / `beta` / `alpha` 三档，安装包经签名校验后安装；Arch 包由包管理器升级。

## 界面导航

| 页面   | 说明                                         |
| ------ | -------------------------------------------- |
| 首页   | 最近笔记、置顶、标签云、创作热力图与统计     |
| 便签集 | 便签列表、筛选、多选文件操作与导出           |
| 记事板 | 开发占位页，尚未提供完整功能                 |
| 编辑器 | 无限画布与各类内容块                         |
| 设置   | 外观、界面、高级、关于                       |
| 调试   | 开发者模式下的隐藏入口，含存储与性能测试工具 |

## 使用方式

1. 在首页查看最近笔记，或到便签集页面新建笔记；填写标题、描述、标签和文件名，文件名留空时会自动生成。
2. 进入笔记后，在画布空白处添加内容块，编辑内容并按需拖动、缩放、联结或批注。
3. 选中富文本块可使用格式操作；把图片、表格等块拖入富文本，可变成内嵌内容。
4. 选中块后可切换只读、删除、调整缩放或预览移动端布局。
5. 点击工具栏保存按钮写回归档；需要分享时从便签集卡片或编辑器导出 HTML / PDF。

## 数据与文件

桌面版的 `.mdrf` 是 Mindrizzle 使用的本地笔记归档，内部包含：

```text
<笔记>.mdrf
├── meta.json            # 标题、描述、标签
├── body.json            # 画布块、布局、批注与连接线
└── ComponentsData/
    └── <块 UUID>/       # 附件、图片等块私有文件
```

保存时 Rust 文件层先写临时文件再替换原文件，以降低写入中断导致损坏的风险；归档读写会经过命名缓存，避免同一笔记反复解包。解包缓存放在系统缓存目录，可随时丢弃。

在浏览器中通过 `bun run dev` 预览时，文件层命令由浏览器端存储实现，笔记保存在当前浏览器站点的 `IndexedDB` 中。浏览器预览数据与桌面版 `.mdrf` 文件彼此独立；清理浏览器站点数据会影响预览笔记。网页端支持导入 / 导出 `.mdrf` 副本，但导入的副本单独存放，不进入默认工作区索引。

## 技术栈

- **前端**：Vue 3、TypeScript、Vite、Vuetify
- **富文本编辑器**：ProseKit、ProseMirror、KaTeX、DOMPurify
- **代码与图表**：CodeMirror、highlight.js、Mermaid、ECharts
- **表格**：vxe-table
- **桌面应用**：Tauri 2
- **文件层**：Rust、Tokio、quick-xml、tar、flate2

## 开始开发

### 环境要求

- [Bun](https://bun.sh/)
- [Rust 工具链](https://www.rust-lang.org/tools/install)
- Tauri 2 所需的系统依赖。Linux 依赖因发行版而异，请参考 [Tauri 前置要求](https://v2.tauri.app/start/prerequisites/)。

### 安装依赖

```bash
bun install
```

### 浏览器预览

```bash
bun run dev
```

`bun run dev` 会先编译 WASM，再启动 RSW 热重载与 Vite。首次使用需执行：

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
cargo install rsw
```

Vite 默认在 `http://localhost:1420` 启动。浏览器模式下笔记写入 `IndexedDB`，不会创建桌面 `.mdrf` 文件。

### 启动桌面应用

```bash
bun run tauri dev
```

### 检查与构建

```bash
# TypeScript 类型检查
bunx tsc --noEmit

# 完整前端检查与构建（vue-tsc + Vite）
bun run build

# Rust 编译检查
cd src-tauri && cargo check
```

`bun run build` 会先用 `wasm-pack` 编译几何模块，再运行 Vue/TypeScript 检查和 Vite 构建。项目使用 TypeScript 7，同时安装 TypeScript 6 以兼容当前 `vue-tsc` 使用的编译器入口；升级 TypeScript 时也需要确认 `vue-tsc` 支持对应版本。Tauri 打包配置同样会调用 `bun run build`。

修改 Rust 文件归档逻辑后，运行 Rust 测试：

```bash
cd src-tauri && cargo test
```

### Arch Linux 打包

发布工作流会在 `archlinux:base-devel` 容器内用 [packaging/arch](./packaging/arch) 产出 `.pkg.tar.zst` 并附到草稿 Release；本机验证请运行：

```bash
packaging/arch/build-local.sh
```

Arch 包不能用应用内更新：updater 靠 tauri bundler 写进二进制的 bundle 标记挑安装器，makepkg 装的是裸二进制，更新面板会提示改用 `pacman -Syu`。

## 项目结构

| 路径                              | 职责                                                   |
| --------------------------------- | ------------------------------------------------------ |
| `src/Controls/Canvas/Core/`       | 画布本体、块壳、缩放手柄、浮层几何与 z-index           |
| `src/Controls/Canvas/Components/` | 内置块，每块一对 `Xxx.block.ts` + `Xxx.vue`            |
| `src/Controls/Canvas/Sdk/`        | 块 SDK：`BlockShell`、`useBlockContext`、`defineBlock` |
| `src/Controls/Canvas/Registry/`   | 块定义自动收集与尺寸约束                               |
| `src/Views/`                      | 首页、便签集、编辑器、设置等路由页面                   |
| `src/utils/`                      | 坐标换算、工作区、标签、导出等前端工具                 |
| `src-tauri/src/`                  | `.mdrf` 归档读写、缓存目录与 IPC 命令                  |
| `src/docs/`                       | 画布流程图与块开发文档                                 |

## 文档

- 画布、坐标系、拖拽与保存流程：[`src/docs/flow/`](./src/docs/flow/)
- 新增块类型指南：[`src/docs/components/`](./src/docs/components/)
- 仓库约定与验证清单：[`AGENTS.md`](./AGENTS.md)

## 发布与更新

- `Release` 工作流按 `stable` / `beta` / `alpha` 通道构建桌面安装包、Linux 包与 Arch 包，并生成草稿 Release。
- `Channel manifest` 工作流在 Release 发布后写入 `channel/*-latest.json`，同时同步 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`Cargo.lock`、`packaging/arch/PKGBUILD` 与 `.SRCINFO` 的版本号。
- Arch 的 `pkgver` 不允许连字符，工作流会把预发布号写成点号分隔（例 `0.0.1.alpha.5`）。

## 参与贡献

欢迎通过 [Issues](https://github.com/LogicAurora/Mindrizzle/issues) 报告问题或提出想法，也欢迎提交 Pull Request。提交前请根据改动范围运行前端类型检查、Vite 构建或 Rust 检查；涉及画布与编辑器交互时，也请同步维护 `src/docs/flow` 中的流程文档。

## 许可证

Mindrizzle 采用 [GNU General Public License v3.0](LICENSE)（SPDX：`GPL-3.0-only`）。

画布、批注与富文本使用以下字体：

- [Excalifont](https://github.com/excalidraw/excalidraw)：Copyright © 2024 Excalidraw，采用 [SIL Open Font License 1.1](license/Excalifont/OFL.txt)。
- [小赖字体](https://github.com/lxgw/kose-font)：Copyright © 2020–2024 LXGW、Copyright © 2014 Nozomi Seto，采用 [SIL Open Font License 1.1](license/小赖字体/OFL.txt)。

[![FOSSA Status](https://app.fossa.com/api/projects/git%2Bgithub.com%2FLogicAurora%2FMindrizzle.svg?type=large&issueType=license)](https://app.fossa.com/projects/git%2Bgithub.com%2FLogicAurora%2FMindrizzle?ref=badge_large&issueType=license)

<h2 align="center">贡献者</h2>

<p align="center">
    <a href="https://github.com/LogicAurora/Mindrizzle/graphs/contributors">
        <img src="https://contrib.rocks/image?repo=LogicAurora/Mindrizzle" alt="Mindrizzle contributors" />
    </a>
</p>

<p align="center">
    <a href="https://github.com/LogicAurora/Mindrizzle">
        &#9733; 给 Mindrizzle 点个 Star
    </a>
</p>

Copyright © 2026 胡刘嘉毅 and the LogicAurora Authors.
