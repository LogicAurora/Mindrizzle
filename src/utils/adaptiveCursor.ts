import { ref } from 'vue';

import { getSetting, setSetting } from './settingsStore';

export const ADAPTIVE_CURSOR_SETTING_KEY = 'adaptive-cursor-enabled';

export const isAdaptiveCursorEnabled = ref(true);

export async function loadAdaptiveCursorPreference(): Promise<void> {
  const saved = await getSetting<unknown>(ADAPTIVE_CURSOR_SETTING_KEY);
  if (typeof saved === 'boolean') isAdaptiveCursorEnabled.value = saved;
}

export async function saveAdaptiveCursorPreference(enabled: boolean): Promise<void> {
  isAdaptiveCursorEnabled.value = enabled;
  await setSetting(ADAPTIVE_CURSOR_SETTING_KEY, enabled);
}
