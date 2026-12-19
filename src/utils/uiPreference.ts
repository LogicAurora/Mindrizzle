import { ref } from 'vue';

import { getSetting, setSetting } from './settingsStore';

export const TITLE_ROLL_SETTING_KEY = 'title-roll-direction';

export type TitleRollDirection = 'top-down' | 'bottom-up';

export const DEFAULT_TITLE_ROLL_DIRECTION: TitleRollDirection = 'top-down';

export const titleRollDirection = ref<TitleRollDirection>(DEFAULT_TITLE_ROLL_DIRECTION);

export function isTitleRollDirection(value: unknown): value is TitleRollDirection {
  return value === 'top-down' || value === 'bottom-up';
}

export async function loadTitleRollDirection(): Promise<void> {
  const saved = await getSetting<unknown>(TITLE_ROLL_SETTING_KEY);
  if (isTitleRollDirection(saved)) titleRollDirection.value = saved;
}

export async function saveTitleRollDirection(direction: TitleRollDirection): Promise<void> {
  titleRollDirection.value = direction;
  await setSetting(TITLE_ROLL_SETTING_KEY, direction);
}

export const STARTUP_PAGE_SETTING_KEY = 'startup-page';

export type StartupPage = 'home' | 'canvas' | 'note-sets';

export const DEFAULT_STARTUP_PAGE: StartupPage = 'home';

export const startupPage = ref<StartupPage>(DEFAULT_STARTUP_PAGE);

export function isStartupPage(value: unknown): value is StartupPage {
  return value === 'home' || value === 'canvas' || value === 'note-sets';
}

export async function loadStartupPage(): Promise<void> {
  const saved = await getSetting<unknown>(STARTUP_PAGE_SETTING_KEY);
  if (isStartupPage(saved)) startupPage.value = saved;
}

export async function saveStartupPage(page: StartupPage): Promise<void> {
  startupPage.value = page;
  await setSetting(STARTUP_PAGE_SETTING_KEY, page);
}
