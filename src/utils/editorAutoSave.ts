import { ref } from 'vue';

import { getSetting, setSetting } from './settingsStore';

const AUTO_SAVE_SETTING_KEY = 'editor:auto-save';

export const isEditorAutoSaveEnabled = ref(false);

let isLoaded = false;
let loadingPromise: Promise<void> | null = null;

export async function loadEditorAutoSavePreference(force = false): Promise<void> {
  if (isLoaded && !force) return;
  loadingPromise ??= getSetting<unknown>(AUTO_SAVE_SETTING_KEY)
    .then((saved) => {
      isEditorAutoSaveEnabled.value = saved === true;
      isLoaded = true;
    })
    .finally(() => {
      loadingPromise = null;
    });
  return loadingPromise;
}

export async function saveEditorAutoSavePreference(enabled: boolean): Promise<void> {
  const previous = isEditorAutoSaveEnabled.value;
  isEditorAutoSaveEnabled.value = enabled;
  isLoaded = true;
  try {
    await setSetting(AUTO_SAVE_SETTING_KEY, enabled);
  } catch (error) {
    isEditorAutoSaveEnabled.value = previous;
    throw error;
  }
}
