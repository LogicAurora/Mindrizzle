<script setup lang="ts">
import { onMounted } from 'vue';
import { isTauri } from '@tauri-apps/api/core';
import { error as logError } from '@tauri-apps/plugin-log';
import { useRouter } from 'vue-router';

import { getErrorMessage } from '../utils/getErrorMessage';
import { openPendingOsFile } from '../utils/osFileOpen';
import { useOpenNote } from '../utils/useOpenNote';

const router = useRouter();
const openNote = useOpenNote();

onMounted(async () => {
  try {
    if (await openPendingOsFile(openNote)) return;
    await openNote({ kind: 'draft' });
  } catch (error) {
    if (isTauri()) await logError(`打开默认画布失败：${getErrorMessage(error)}`);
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
