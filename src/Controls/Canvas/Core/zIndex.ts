// 画布叠加层 z-index 体系（全项目唯一事实来源）。
// CSS（scoped）无法引用 TS 常量，各处硬编码的 z-index 必须与本表一致，改动需同步：
// settingsDropdown 2110 > settingsMenu 2100 > editorTabs 1016 > textSelectionHandles 1015 > textSelectionToolbar 1014 > formatDetailPicker 1013 > formatModePicker 1012 > viewportEdgeMarkers 1011 > annotationEditor = annotationSelectionHandles 1010 > annotationCatcher 1009 > blockLineHighlight 1008 > popup 1007 > 曲别针 1006 > 缩放手柄 1005 > 归属描边环 1004 > 拖拽栏 1003 > 其他描边环 1002 > 批注 1001 > 选中块 1000 > itemZLimit 500
export const Z_LAYER = {
  popup: 1007,
  // 批注必须覆盖选中块，但不越过专用交互浮层
  annotation: 1001,
  // 批注模式的绘制捕捉层挂在 .canvas-container，需盖住块但不能盖住左侧工具栏
  annotationCatcher: 1009,
  annotationSelectionHandles: 1010,
  // 文本框编辑器要压过捕捉层，否则输入框收不到指针、点击还会穿透到画布触发其它操作
  annotationEditor: 1010,
  paperclip: 1006,
  resizeHandle: 1005,
  outlineUnderDrag: 1002,
  outline: 1004,
  dragHandle: 1003,
  selectedBlock: 1000,
  itemZLimit: 500,
  // 块设置菜单挂在 body 上（zoom 容器外），需压过所有画布浮层
  settingsMenu: 2100,
  // 设置项里的下拉菜单也挂在 body，必须高于设置菜单卡片，否则选项被卡片盖住点不到
  settingsDropdown: 2110,
  // 格式模式选择器挂在画布容器右侧，只需压过画布浮层
  formatModePicker: 1012,
  // 格式详情选择器的弹窗要压在主选择器之上，展开时才能完整可见
  formatDetailPicker: 1013,
  // 编辑器标签浮层贴在画布左上角，需压过画布同步变换浮层
  editorTabs: 1016,
  // 富文本选区工具栏使用画布同步变换浮层，需压过 SideToolbar 和块内浮层
  textSelectionToolbar: 1014,
  textSelectionHandles: 1015,
  // 视口边缘的视口外块提示贴在容器边缘，需盖住块内容但不能盖住右侧选择器与设置菜单
  viewportEdgeMarkers: 1011,
  // 富文本 hover 行高亮挂在 body，须压过画布内容但不能盖住右侧的选择器
  blockLineHighlight: 1008,
  appLoadingCurtain: 10002,
} as const;
