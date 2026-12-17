import type { TourStep } from '../useTourKit';

export const homeTourSteps: TourStep[] = [
  {
    id: 'welcome',
    title: '欢迎使用 Mindrizzle',
    content: '这是首页导航与回退页。启动时会直接打开默认画布，随时可以从侧栏回到这里。',
    placement: 'center',
  },
  {
    id: 'continue',
    target: '[data-tour="home-continue"]',
    title: '继续默认画布',
    content: '默认草稿会自动保存，另存为后才进入工作区文件。',
    placement: 'bottom',
  },
  {
    id: 'new',
    target: '[data-tour="home-new"]',
    title: '新建空白笔记',
    content: '一键进入空白画布，标题与标签可以稍后补齐。',
    placement: 'bottom',
  },
  {
    id: 'organize',
    target: '[data-tour="home-organize"]',
    title: '整理入口',
    content: '便签集、工作区与回顾统计都在这里进入。',
    placement: 'top',
  },
  {
    id: 'done',
    title: '准备好了',
    content: '开始记录吧！随时可以从左上角的“引导”按钮重新打开。',
    placement: 'center',
  },
];
