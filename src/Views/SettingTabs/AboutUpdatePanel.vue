<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiCheckCircle,
  mdiDownload,
  mdiRefresh,
  mdiTagOutline,
  mdiUpdate,
} from '@mdi/js';
import { isTauri } from '@tauri-apps/api/core';
import { computed, onMounted, ref } from 'vue';

import {
  ensureUpdateSupport,
  installUpdate,
  isUpdateBusy,
  isUpdateSupported,
  resetUpdateState,
  runCheck,
  updateError,
  updateInfo,
  updatePhase,
} from '../../lib/updateStore';
import { readUpdateChannel, saveUpdateChannel, type UpdateChannel } from '../../lib/updater';

const CHANNEL_OPTIONS: { value: UpdateChannel; title: string }[] = [
  { value: 'stable', title: '稳定版' },
  { value: 'beta', title: '测试版' },
  { value: 'alpha', title: '预览版' },
];

const isDesktop = isTauri();
const channel = ref<UpdateChannel>(readUpdateChannel());

onMounted(() => {
  void ensureUpdateSupport();
});

const statusText = computed(() => {
  switch (updatePhase.value) {
    case 'checking':
      return '正在检查更新…';
    case 'latest':
      return '当前已是最新版本。';
    case 'available':
      return `发现新版本 ${updateInfo.value?.version ?? ''}`;
    case 'downloading':
      return '正在下载更新…';
    case 'installing':
      return '正在安装更新，完成后应用会自动重启。';
    case 'failed':
      return updateError.value;
    default:
      if (!isDesktop) return '更新仅在桌面版可用。';
      if (isUpdateSupported.value) return '点击检查更新获取最新版本。';
      return import.meta.env.DEV
        ? '开发模式下不检查更新。'
        : '当前安装包不支持应用内更新，请用系统包管理器升级。';
  }
});

const statusTone = computed<'idle' | 'active' | 'success' | 'error'>(() => {
  if (updatePhase.value === 'failed') return 'error';
  if (updatePhase.value === 'latest') return 'success';
  if (
    updatePhase.value === 'checking' ||
    updatePhase.value === 'downloading' ||
    updatePhase.value === 'installing' ||
    updatePhase.value === 'available'
  ) {
    return 'active';
  }
  return 'idle';
});

function handleChannelChange(value: unknown) {
  const matched = CHANNEL_OPTIONS.find((item) => item.value === value);
  if (!matched) return;
  channel.value = matched.value;
  saveUpdateChannel(matched.value);
  resetUpdateState();
}
</script>

<template>
  <v-card class="about-update" variant="tonal" rounded="lg">
    <v-card-text class="pa-4">
      <div class="update-head">
        <div class="update-heading">
          <div class="update-title">
            <v-icon :icon="mdiUpdate" size="18" class="update-title-icon" />
            <span>应用更新</span>
          </div>
          <p class="update-caption">从官方发布渠道获取新版本，安装后应用会自动重启。</p>
        </div>
        <v-chip
          v-if="updatePhase === 'available' && updateInfo?.version"
          size="small"
          color="primary"
          variant="flat"
          :prepend-icon="mdiTagOutline"
        >
          v{{ updateInfo.version }}
        </v-chip>
      </div>

      <v-divider class="my-3" />

      <div class="update-controls">
        <v-select
          :model-value="channel"
          :items="CHANNEL_OPTIONS"
          item-title="title"
          item-value="value"
          :disabled="!isDesktop || !isUpdateSupported || isUpdateBusy"
          class="update-channel"
          density="compact"
          variant="outlined"
          label="更新渠道"
          hide-details
          @update:model-value="handleChannelChange"
        />
        <v-btn
          v-if="
            updatePhase === 'available' ||
            updatePhase === 'downloading' ||
            updatePhase === 'installing'
          "
          size="small"
          :prepend-icon="mdiDownload"
          color="primary"
          variant="flat"
          :loading="updatePhase === 'downloading' || updatePhase === 'installing'"
          :disabled="!isDesktop || !isUpdateSupported"
          @click="installUpdate"
        >
          下载并安装
        </v-btn>
        <v-btn
          v-else
          size="small"
          :prepend-icon="mdiRefresh"
          color="primary"
          variant="tonal"
          :loading="updatePhase === 'checking'"
          :disabled="!isDesktop || !isUpdateSupported || isUpdateBusy"
          @click="runCheck()"
        >
          检查更新
        </v-btn>
      </div>

      <div class="update-status" :class="`update-status--${statusTone}`">
        <v-icon v-if="statusTone === 'success'" :icon="mdiCheckCircle" size="14" />
        <v-icon v-else-if="statusTone === 'error'" :icon="mdiAlertCircleOutline" size="14" />
        <span>{{ statusText }}</span>
      </div>
    </v-card-text>
  </v-card>
</template>

<style scoped>
.about-update {
  margin-top: 20px;
}

.update-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.update-heading {
  min-width: 0;
}

.update-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.92rem;
  font-weight: 600;
  line-height: 1.4;
  color: rgb(var(--v-theme-on-surface));
}

.update-title-icon {
  color: rgb(var(--v-theme-primary));
}

.update-caption {
  margin: 4px 0 0 26px;
  font-size: 0.78rem;
  line-height: 1.5;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.update-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.update-channel {
  flex: 0 1 200px;
  min-width: 160px;
}

.update-status {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 0.78rem;
  line-height: 1.4;
  background: rgba(var(--v-theme-on-surface), 0.04);
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.update-status--active {
  background: rgba(var(--v-theme-primary), 0.1);
  color: rgb(var(--v-theme-primary));
}

.update-status--success {
  background: rgba(var(--v-theme-success), 0.12);
  color: rgb(var(--v-theme-success));
}

.update-status--error {
  background: rgba(var(--v-theme-error), 0.12);
  color: rgb(var(--v-theme-error));
}
</style>
