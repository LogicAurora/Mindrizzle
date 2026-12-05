import { ref } from 'vue';

import { getSetting, removeSetting, setSetting } from './settingsStore';

export const FIRST_RUN_SETUP_SETTING_KEY = 'first-run-setup-done';

// 老用户早就走完首页教程，加上新指引后不该被当成首次启动
const HOME_TOUR_SETTING_KEY = 'tour-home-done';

export const isFirstRunSetupOpen = ref(false);

let checkPromise: Promise<boolean> | null = null;
const finishedHandlers = new Set<() => void>();

// 初始设置与首页教程都要判断首次启动，只查一次，避免两边读到不同状态
export function checkFirstRunSetup(): Promise<boolean> {
  checkPromise ??= Promise.all([
    getSetting<unknown>(FIRST_RUN_SETUP_SETTING_KEY),
    getSetting<unknown>(HOME_TOUR_SETTING_KEY),
  ]).then(([setupDone, tourDone]) => {
    isFirstRunSetupOpen.value = setupDone !== true && tourDone !== true;
    return isFirstRunSetupOpen.value;
  });
  return checkPromise;
}

// 完成与跳过都算看过引导，否则每次启动都会重弹
export function finishFirstRunSetup(): void {
  if (!isFirstRunSetupOpen.value) return;
  isFirstRunSetupOpen.value = false;
  void setSetting(FIRST_RUN_SETUP_SETTING_KEY, true).catch((error: unknown) => {
    console.warn('记录初始设置完成状态失败', error);
  });
  for (const handler of finishedHandlers) handler();
  finishedHandlers.clear();
}

export function onFirstRunSetupFinished(handler: () => void): () => void {
  // 注册时弹窗已关闭就不再等待，避免错过一次性事件
  if (!isFirstRunSetupOpen.value) {
    handler();
    return () => undefined;
  }
  finishedHandlers.add(handler);
  return () => finishedHandlers.delete(handler);
}

// 调试用：清掉标记并把首次启动判断恢复成未检查状态
export async function resetFirstRunSetup(): Promise<void> {
  checkPromise = null;
  isFirstRunSetupOpen.value = false;
  await removeSetting(FIRST_RUN_SETUP_SETTING_KEY);
}

export function openFirstRunSetup(): void {
  isFirstRunSetupOpen.value = true;
}
