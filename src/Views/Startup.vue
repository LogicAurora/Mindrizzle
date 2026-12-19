<script setup lang="ts">
import { onMounted } from 'vue';
import { isTauri } from '@tauri-apps/api/core';
import { error as logError } from '@tauri-apps/plugin-log';
import { useRouter } from 'vue-router';

import { getErrorMessage } from '../utils/getErrorMessage';
import { openPendingOsFile } from '../utils/osFileOpen';
import { loadStartupPage, startupPage } from '../utils/uiPreference';
import { useOpenNote } from '../utils/useOpenNote';

const router = useRouter();
const openNote = useOpenNote();

async function openStartupPage(): Promise<void> {
  if (await openPendingOsFile(openNote)) return;
  await loadStartupPage();
  if (startupPage.value === 'canvas') {
    await openNote({ kind: 'draft' });
    return;
  }
  await router.replace(startupPage.value === 'note-sets' ? '/set' : '/home');
}

onMounted(async () => {
  try {
    await openStartupPage();
  } catch (error) {
    if (isTauri()) await logError(`打开启动页面失败：${getErrorMessage(error)}`);
    await router.replace('/home');
  }
});
</script>

<template>
  <div class="startup-page" />
</template>

<style scoped>
.startup-page {
  height: 100%;
  background: rgb(var(--v-theme-surface));
}
</style>
