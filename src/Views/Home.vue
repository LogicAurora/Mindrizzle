<script setup lang="ts">
import { ref } from 'vue';
import { isTauri } from '@tauri-apps/api/core';
import { error as logError } from '@tauri-apps/plugin-log';
import {
  mdiArrowRight,
  mdiChartTimelineVariant,
  mdiCompassOutline,
  mdiDotsVertical,
  mdiFilePlusOutline,
  mdiFolderMultipleOutline,
  mdiFormatListBulleted,
  mdiNoteTextOutline,
} from '@mdi/js';

import { getErrorMessage } from '../utils/getErrorMessage';
import { createBlankNoteLocation } from '../utils/blankNote';
import { useOpenNote } from '../utils/useOpenNote';
import { useTourKit, TourKitLayer } from '../utils/tour-kit';
import { homeTourSteps } from '../utils/tour-kit/tours/homeTour';
import appIconUrl from '../../src-tauri/icons/source/app-icon.png';

const openNote = useOpenNote();
const tour = useTourKit({ steps: homeTourSteps });
const isErrorOpen = ref(false);
const errorMessage = ref('');
const isBusy = ref(false);

async function runAction(action: () => Promise<void>): Promise<void> {
  if (isBusy.value) return;
  isBusy.value = true;
  errorMessage.value = '';
  try {
    await action();
  } catch (error) {
    errorMessage.value = getErrorMessage(error);
    isErrorOpen.value = true;
    if (isTauri()) await logError(`首页操作失败：${errorMessage.value}`);
  } finally {
    isBusy.value = false;
  }
}

async function continueDraft(): Promise<void> {
  await runAction(async () => {
    await openNote({ kind: 'draft' });
  });
}

async function createBlankNote(): Promise<void> {
  await runAction(async () => {
    const location = await createBlankNoteLocation();
    await openNote(location);
  });
}

const organizeEntries = [
  {
    title: '便签集',
    subtitle: '筛选、排序与管理全部笔记',
    icon: mdiFormatListBulleted,
    to: '/set',
  },
  {
    title: '工作区',
    subtitle: '按目录组织笔记与查看最近活动',
    icon: mdiFolderMultipleOutline,
    to: '/workspaces',
  },
  {
    title: '回顾与统计',
    subtitle: '热力图、标签分布与创作趋势',
    icon: mdiChartTimelineVariant,
    to: '/stats',
  },
];
</script>

<template>
  <v-sheet class="home-page d-flex align-center justify-center" elevation="0">
    <v-snackbar v-model="isErrorOpen" color="error" timeout="4000" location="bottom">
      {{ errorMessage }}
    </v-snackbar>
    <v-container class="home-container pa-4">
      <header class="d-flex align-center justify-space-between mb-8">
        <div class="d-flex align-center ga-3">
          <v-avatar size="40" rounded="lg">
            <v-img :src="appIconUrl" alt="" />
          </v-avatar>
          <span class="text-h6 font-weight-medium">Mindrizzle</span>
        </div>
        <v-menu location="bottom end">
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              variant="text"
              :icon="mdiDotsVertical"
              aria-label="更多"
              data-tour="home-organize"
            />
          </template>
          <v-list density="comfortable" rounded="lg" min-width="240">
            <v-list-item
              :prepend-icon="mdiCompassOutline"
              title="引导"
              rounded="lg"
              @click="tour.start()"
            />
            <v-divider class="my-1" />
            <v-list-item
              v-for="entry in organizeEntries"
              :key="entry.to"
              :to="entry.to"
              :prepend-icon="entry.icon"
              :title="entry.title"
              :subtitle="entry.subtitle"
              rounded="lg"
            />
          </v-list>
        </v-menu>
      </header>

      <section class="home-actions" data-tour="home-actions">
        <v-card
          data-tour="home-continue"
          variant="tonal"
          color="primary"
          rounded="lg"
          class="home-action-card"
          :loading="isBusy"
          @click="continueDraft"
        >
          <div class="d-flex align-center ga-4 pa-4">
            <v-avatar color="primary" variant="flat" rounded="lg" size="44">
              <v-icon :icon="mdiNoteTextOutline" size="22" />
            </v-avatar>
            <div class="flex-grow-1">
              <div class="text-subtitle-1 font-weight-medium">继续默认画布</div>
              <div class="text-body-2 text-medium-emphasis">打开即用的本地草稿，自动保存</div>
            </div>
            <v-icon :icon="mdiArrowRight" />
          </div>
        </v-card>

        <v-card
          data-tour="home-new"
          variant="tonal"
          rounded="lg"
          class="home-action-card"
          :loading="isBusy"
          @click="createBlankNote"
        >
          <div class="d-flex align-center ga-4 pa-4">
            <v-avatar color="secondary" variant="tonal" rounded="lg" size="44">
              <v-icon :icon="mdiFilePlusOutline" size="22" />
            </v-avatar>
            <div class="flex-grow-1">
              <div class="text-subtitle-1 font-weight-medium">新建空白笔记</div>
              <div class="text-body-2 text-medium-emphasis">
                直接进入画布，标题与标签可在编辑时填写
              </div>
            </div>
            <v-icon :icon="mdiArrowRight" />
          </div>
        </v-card>
      </section>
    </v-container>
    <TourKitLayer :tour="tour" />
  </v-sheet>
</template>

<style scoped>
.home-page {
  min-height: 100%;
}

.home-container {
  max-width: 560px;
  margin: 0 auto;
}

.home-actions {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.home-action-card {
  cursor: pointer;
}
</style>
