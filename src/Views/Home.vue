<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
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
  mdiHistory,
  mdiNoteTextOutline,
} from '@mdi/js';

import { getErrorMessage } from '../utils/getErrorMessage';
import { createBlankNoteLocation } from '../utils/blankNote';
import { useOpenNote } from '../utils/useOpenNote';
import { useTourKit, TourKitLayer } from '../utils/tour-kit';
import { homeTourSteps } from '../utils/tour-kit/tours/homeTour';
import { loadRecentNotes } from '../utils/homeActivity';
import { fetchNoteSetEntry, type NoteSetEntry } from '../utils/noteSetStore';
import { noteFileLocationOf } from '../fileOperations';
import appIconUrl from '../../src-tauri/icons/source/app-icon.png';

const openNote = useOpenNote();
const tour = useTourKit({ steps: homeTourSteps });
const isErrorOpen = ref(false);
const errorMessage = ref('');
const isBusy = ref(false);
const recentEntries = ref<NoteSetEntry[]>([]);
const containerRef = ref<unknown>(null);
const drawerToggleRef = ref<unknown>(null);
const isGutterNeeded = ref(false);
let layoutObserver: ResizeObserver | null = null;

const recentKeyOf = (entry: NoteSetEntry): string =>
  `${entry.draft ? 'draft' : ''}\u0000${entry.filePath ?? ''}\u0000${entry.dir ?? ''}\u0000${entry.fileName}`;

function elementOf(target: unknown): HTMLElement | null {
  if (target instanceof HTMLElement) return target;
  const el = (target as { $el?: unknown } | null)?.$el;
  return el instanceof HTMLElement ? el : null;
}

const CONTENT_INSET = 16;

// 容器边框盒不随右内边距变化，用固定内边距还原内容右缘，避免测量结果反复切换
function measureGutter(): void {
  const container = elementOf(containerRef.value);
  const toggle = elementOf(drawerToggleRef.value);
  if (!container || !toggle) return;
  const contentRight = container.getBoundingClientRect().right - CONTENT_INSET;
  isGutterNeeded.value = contentRight > toggle.getBoundingClientRect().left;
}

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

async function loadRecentEntries(): Promise<void> {
  const records = loadRecentNotes();
  const entries = await Promise.all(
    records.map(async (record) => {
      try {
        return await fetchNoteSetEntry(record.fileName, record.dir, record.filePath, record.draft);
      } catch (error) {
        console.warn(`最近打开的笔记不可用：${record.fileName}`, error);
        return null;
      }
    }),
  );
  recentEntries.value = entries.filter((entry): entry is NoteSetEntry => entry !== null);
}

async function openRecentEntry(entry: NoteSetEntry): Promise<void> {
  await runAction(async () => {
    await openNote(
      noteFileLocationOf({
        fileName: entry.fileName,
        ...(entry.dir ? { dir: entry.dir } : {}),
        ...(entry.filePath ? { filePath: entry.filePath } : {}),
        ...(entry.draft ? { draft: true } : {}),
      }),
    );
  });
}

onMounted(() => {
  void loadRecentEntries();
  measureGutter();
  const container = elementOf(containerRef.value);
  const toggle = elementOf(drawerToggleRef.value);
  if (!container || !toggle) return;
  layoutObserver = new ResizeObserver(measureGutter);
  layoutObserver.observe(container);
  layoutObserver.observe(toggle);
  window.addEventListener('resize', measureGutter);
});

onBeforeUnmount(() => {
  layoutObserver?.disconnect();
  layoutObserver = null;
  window.removeEventListener('resize', measureGutter);
});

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
    <v-container
      ref="containerRef"
      class="home-container"
      :class="{ 'home-container--gutter': isGutterNeeded }"
    >
      <div class="home-body">
        <div class="home-main">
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
        </div>

        <aside class="recent-drawer" aria-label="最近打开">
          <div class="recent-drawer-panel">
            <v-list v-if="recentEntries.length" density="compact" class="pa-2">
              <v-list-item
                v-for="entry in recentEntries"
                :key="recentKeyOf(entry)"
                :title="entry.draft ? '默认画布' : entry.name || entry.fileName"
                :subtitle="entry.draft ? '自动保存的本地草稿' : `${entry.fileName}.mdrf`"
                rounded="lg"
                @click="openRecentEntry(entry)"
              />
            </v-list>
            <div v-else class="recent-drawer-empty text-body-2 text-medium-emphasis">
              还没有最近打开
            </div>
          </div>
          <div ref="drawerToggleRef" class="recent-drawer-toggle">
            <v-icon :icon="mdiHistory" size="20" />
            <span class="recent-drawer-label">最近打开</span>
          </div>
        </aside>
      </div>
    </v-container>
    <TourKitLayer :tour="tour" />
  </v-sheet>
</template>

<style scoped>
.home-page {
  position: relative;
  min-height: 100%;
}

.home-container {
  max-width: 560px;
  margin: 0 auto;
  padding: 16px;
}

.home-container--gutter {
  padding-right: 56px;
}

.home-body {
  display: flex;
  align-items: center;
  justify-content: center;
}

.home-main {
  flex: 0 1 560px;
  min-width: 0;
  max-width: 100%;
}

.home-actions {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.home-action-card {
  cursor: pointer;
}

.recent-drawer {
  position: absolute;
  top: 50%;
  right: 0;
  transform: translateY(-50%);
  display: flex;
  align-items: stretch;
  max-height: 60vh;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-right: none;
  border-radius: 14px 0 0 14px;
  background: rgb(var(--v-theme-surface));
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
  overflow: hidden;
  z-index: 1;
}

.recent-drawer-panel {
  width: 0;
  max-height: 0;
  opacity: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  transition:
    width 0.2s ease,
    max-height 0.2s ease,
    opacity 0.2s ease;
}

.recent-drawer:hover .recent-drawer-panel,
.recent-drawer:focus-within .recent-drawer-panel {
  width: min(280px, 70vw);
  max-height: 60vh;
  opacity: 1;
}

.recent-drawer-empty {
  padding: 20px;
  white-space: nowrap;
}

.recent-drawer-toggle {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 16px 8px;
  color: rgb(var(--v-theme-on-surface-variant));
  cursor: pointer;
}

.recent-drawer-label {
  writing-mode: vertical-rl;
  letter-spacing: 4px;
  font-size: 13px;
}
</style>
