<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { isTauri } from '@tauri-apps/api/core';
import { mdiCameraOutline } from '@mdi/js';

import MdrSettingsPageBase from './MdrSettingsPageBase.vue';
import { invokeCommand } from '../../utils/invoke';
import { getSetting, setSetting } from '../../utils/settingsStore';

const SHORTCUT_KEY = 'screenshot:shortcut';
const shortcut = ref('Alt+Shift+S');
const isLoaded = ref(false);
const isSaving = ref(false);
const settingsError = ref('');
const saved = ref(false);

onMounted(async () => {
  try {
    shortcut.value = (await getSetting<string>(SHORTCUT_KEY)) ?? shortcut.value;
  } catch (error) {
    settingsError.value = String(error);
  } finally {
    isLoaded.value = true;
  }
});

const saveShortcut = async () => {
  if (!isTauri() || !shortcut.value.trim()) return;
  isSaving.value = true;
  settingsError.value = '';
  saved.value = false;
  try {
    await invokeCommand<void>('set_screenshot_shortcut', { accelerator: shortcut.value.trim() });
    await setSetting(SHORTCUT_KEY, shortcut.value.trim());
    saved.value = true;
  } catch (error) {
    settingsError.value = String(error);
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <MdrSettingsPageBase
    title="截图速记"
    subtitle="系统级快捷入口与截图目标。"
    :icon="mdiCameraOutline"
  >
    <section class="settings-section">
      <div class="settings-section-head">
        <div>
          <div class="settings-section-title">系统快捷键</div>
          <div class="settings-section-caption">
            快捷键会在 Mindrizzle 运行期间生效；冲突时会保留原设置。
          </div>
        </div>
      </div>
      <div class="shortcut-row">
        <v-text-field
          v-model="shortcut"
          label="组合键"
          placeholder="Alt+Shift+S"
          hint="例如 Alt+Shift+S、Ctrl+Alt+S"
          persistent-hint
          :disabled="!isTauri() || !isLoaded"
          class="shortcut-input"
          @keyup.enter="saveShortcut"
        />
        <v-btn
          color="primary"
          :loading="isSaving"
          :disabled="!isTauri() || !isLoaded"
          @click="saveShortcut"
          >应用</v-btn
        >
      </div>
      <div v-if="saved" class="text-success text-caption mt-3">快捷键已更新</div>
      <div v-if="settingsError" class="text-error text-caption mt-3">{{ settingsError }}</div>
      <div v-if="!isTauri()" class="text-caption mt-3">系统快捷键仅在桌面版可用。</div>
    </section>
    <section class="settings-section">
      <div class="settings-section-head">
        <div>
          <div class="settings-section-title">截图流程</div>
          <div class="settings-section-caption">
            悬浮球单击截取区域；Shift 单击全屏；Alt 单击复用上次区域。插入后截图窗口自动关闭。
          </div>
        </div>
      </div>
      <div class="text-caption">
        截图会离线写入目标笔记；若笔记正在编辑，系统会拦截本次写入。关闭主窗口时可选择缩小到悬浮球或退出应用。
      </div>
    </section>
  </MdrSettingsPageBase>
</template>

<style scoped>
.shortcut-row {
  display: flex;
  max-width: 560px;
  align-items: flex-start;
  gap: 12px;
}
.shortcut-input {
  flex: 1;
}
</style>
