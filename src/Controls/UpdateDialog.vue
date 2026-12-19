<script setup lang="ts">
import { mdiAlertCircleOutline, mdiDownload, mdiTagOutline } from '@mdi/js';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { computed } from 'vue';

import {
  closeUpdateDialog,
  installUpdate,
  isUpdateBusy,
  isUpdateDialogOpen,
  isUpdatePreview,
  updateError,
  updateInfo,
  updatePercent,
  updatePhase,
} from '../lib/updateStore';

const isOpen = computed({
  get: () => isUpdateDialogOpen.value,
  set: (value: boolean) => {
    if (!value) closeUpdateDialog();
  },
});

// 更新日志来自发布清单里的 Markdown，渲染后必须过滤再进 v-html
const notesHtml = computed(() => {
  const notes = updateInfo.value?.notes?.trim();
  return notes ? DOMPurify.sanitize(marked.parse(notes, { async: false })) : '';
});

const statusText = computed(() => {
  if (updatePhase.value === 'downloading') {
    return updatePercent.value === null ? '正在下载更新…' : `正在下载更新 ${updatePercent.value}%`;
  }
  if (updatePhase.value === 'installing') return '正在安装更新，完成后应用会自动重启…';
  return '';
});
</script>

<template>
  <v-dialog v-model="isOpen" max-width="600" scrollable>
    <v-card>
      <v-card-item class="pb-3">
        <template #prepend>
          <v-avatar color="primary" variant="tonal" rounded="lg">
            <v-icon :icon="mdiDownload" />
          </v-avatar>
        </template>
        <v-card-title class="d-flex align-center flex-wrap ga-2">
          <span>发现新版本</span>
          <v-chip size="small" color="primary" variant="flat">v{{ updateInfo?.version }}</v-chip>
        </v-card-title>
        <v-card-subtitle class="mt-1 d-flex align-center ga-1">
          <v-icon :icon="mdiTagOutline" size="14" />
          <span>当前版本 {{ updateInfo?.currentVersion }}</span>
        </v-card-subtitle>
      </v-card-item>

      <v-divider />

      <v-card-text class="pt-4">
        <div v-if="notesHtml" class="update-notes" v-html="notesHtml" />
        <v-alert v-else density="compact" variant="tonal" type="info">
          该版本未提供更新说明。
        </v-alert>

        <v-alert
          v-if="isUpdatePreview"
          class="mt-4"
          density="compact"
          variant="tonal"
          type="warning"
        >
          预览模式：不会真正下载安装。
        </v-alert>

        <v-alert
          v-if="updatePhase === 'failed' && updateError"
          class="mt-4"
          density="compact"
          variant="tonal"
          type="error"
          :icon="mdiAlertCircleOutline"
        >
          {{ updateError }}
        </v-alert>

        <v-card v-if="statusText" class="mt-4" variant="tonal" color="primary">
          <v-card-text class="py-3">
            <div class="update-status-text">{{ statusText }}</div>
            <v-progress-linear
              class="mt-3"
              :model-value="updatePercent ?? 0"
              :indeterminate="updatePercent === null"
              height="6"
              rounded
              color="primary"
            />
          </v-card-text>
        </v-card>
      </v-card-text>

      <v-divider />

      <v-card-actions class="pa-3">
        <v-spacer />
        <v-btn variant="text" :disabled="isUpdateBusy" @click="closeUpdateDialog">稍后</v-btn>
        <v-btn
          v-if="updatePhase === 'available'"
          color="primary"
          variant="flat"
          :prepend-icon="mdiDownload"
          :disabled="isUpdatePreview"
          @click="installUpdate"
        >
          下载并安装
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.update-notes {
  line-height: 1.65;
  font-size: 0.875rem;
  color: rgba(var(--v-theme-on-surface), 0.85);
}

.update-notes :deep(h1),
.update-notes :deep(h2),
.update-notes :deep(h3) {
  margin: 14px 0 6px;
  font-size: 0.9rem;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: rgb(var(--v-theme-on-surface));
}

.update-notes :deep(h1:first-child),
.update-notes :deep(h2:first-child),
.update-notes :deep(h3:first-child) {
  margin-top: 0;
}

.update-notes :deep(p) {
  margin: 6px 0;
}

.update-notes :deep(ul),
.update-notes :deep(ol) {
  margin: 6px 0;
  padding-left: 20px;
}

.update-notes :deep(ul) {
  list-style: disc;
}

.update-notes :deep(ol) {
  list-style: decimal;
}

.update-notes :deep(li) {
  margin: 2px 0;
}

.update-notes :deep(a) {
  color: rgb(var(--v-theme-primary));
  text-decoration: none;
}

.update-notes :deep(a:hover) {
  text-decoration: underline;
}

.update-notes :deep(code) {
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(var(--v-theme-on-surface), 0.08);
  font-size: 0.85em;
}

.update-notes :deep(hr) {
  margin: 12px 0;
  border: none;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.08);
}

.update-status-text {
  font-size: 0.85rem;
  font-weight: 500;
  color: rgb(var(--v-theme-on-primary));
  opacity: 0.9;
}
</style>
