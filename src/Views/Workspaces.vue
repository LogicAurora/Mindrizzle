<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { isTauri } from '@tauri-apps/api/core';
import { open as openNativeDialog } from '@tauri-apps/plugin-dialog';
import { mdiFolderOutline, mdiFolderPlus, mdiPencil, mdiTrashCanOutline } from '@mdi/js';

import { getErrorMessage } from '../utils/getErrorMessage';
import { loadNoteSetEntries, type NoteSetEntry } from '../utils/noteSetStore';
import {
  addWorkspaceDirectory,
  loadWorkspaceState,
  removeWorkspaceDirectory,
  renameWorkspaceDirectory,
  workspaceDirectories,
} from '../utils/workspaceStore';

interface WorkspaceCard {
  id: string;
  name: string;
  dir?: string;
  entries: NoteSetEntry[];
  lastUpdatedAt: number;
  recentEntries: NoteSetEntry[];
}

const RENAMED_NAME_MAX_LEN = 30;
const RECENT_PER_WORKSPACE = 3;

const router = useRouter();
const isLoading = ref(true);
const errorMessage = ref('');
const entriesByWorkspace = ref(new Map<string, NoteSetEntry[]>());

const formatRelative = (timestamp: number): string => {
  if (!timestamp) return '暂无活动';
  const minutes = Math.round((Date.now() - timestamp) / 60_000);
  const relativeTime = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' });
  if (Math.abs(minutes) < 60) return relativeTime.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relativeTime.format(hours, 'hour');
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 30) return relativeTime.format(days, 'day');
  return new Date(timestamp).toLocaleDateString('zh-CN');
};

const cards = computed<WorkspaceCard[]>(() => {
  const buildCard = (id: string, name: string, dir?: string): WorkspaceCard => {
    const entries = entriesByWorkspace.value.get(id) ?? [];
    const sorted = [...entries].sort((left, right) => right.updatedAt - left.updatedAt);
    return {
      id,
      name,
      dir,
      entries,
      lastUpdatedAt: sorted[0]?.updatedAt ?? 0,
      recentEntries: sorted.slice(0, RECENT_PER_WORKSPACE),
    };
  };
  return [
    buildCard('default', '默认工作区'),
    ...workspaceDirectories.value.map((entry) => buildCard(entry.id, entry.name, entry.dir)),
  ];
});

async function reloadCards(): Promise<void> {
  isLoading.value = true;
  errorMessage.value = '';
  try {
    await loadWorkspaceState();
    const entries = await Promise.all(
      [undefined, ...workspaceDirectories.value.map((entry) => entry.dir)].map((dir) =>
        loadNoteSetEntries(dir, true),
      ),
    );
    const next = new Map<string, NoteSetEntry[]>();
    next.set('default', entries[0] ?? []);
    workspaceDirectories.value.forEach((entry, index) => {
      next.set(entry.id, entries[index + 1] ?? []);
    });
    entriesByWorkspace.value = next;
  } catch (error) {
    errorMessage.value = `工作区加载失败：${getErrorMessage(error)}`;
  } finally {
    isLoading.value = false;
  }
}

async function addWorkspace(): Promise<void> {
  const selected = await openNativeDialog({ directory: true, multiple: false });
  if (typeof selected !== 'string') return;
  try {
    await addWorkspaceDirectory(selected);
    await reloadCards();
  } catch (error) {
    errorMessage.value = `添加工作区失败：${getErrorMessage(error)}`;
  }
}

const renameTarget = ref<WorkspaceCard | null>(null);
const renameDraft = ref('');
const isRenameOpen = ref(false);

function openRename(card: WorkspaceCard): void {
  renameTarget.value = card;
  renameDraft.value = card.name;
  isRenameOpen.value = true;
}

async function submitRename(): Promise<void> {
  const target = renameTarget.value;
  if (!target) return;
  const name = renameDraft.value.trim().slice(0, RENAMED_NAME_MAX_LEN);
  if (!name) return;
  try {
    await renameWorkspaceDirectory(target.id, name);
    isRenameOpen.value = false;
    await reloadCards();
  } catch (error) {
    errorMessage.value = `重命名失败：${getErrorMessage(error)}`;
  }
}

async function removeWorkspace(card: WorkspaceCard): Promise<void> {
  try {
    await removeWorkspaceDirectory(card.id);
    await reloadCards();
  } catch (error) {
    errorMessage.value = `移除工作区失败：${getErrorMessage(error)}`;
  }
}

function openEntries(card: WorkspaceCard): void {
  void router.push(card.dir ? { path: '/set', query: { workspace: card.dir } } : { path: '/set' });
}

onMounted(() => {
  void reloadCards();
});
</script>

<template>
  <v-sheet class="workspaces-page" elevation="0">
    <v-snackbar v-if="errorMessage" color="error" timeout="4000" location="bottom">
      {{ errorMessage }}
    </v-snackbar>
    <v-container fluid class="workspaces-container pa-4 pa-md-6">
      <div class="d-flex align-center justify-space-between mb-4">
        <h1 class="text-h5 font-weight-bold">工作区</h1>
        <v-btn
          v-if="isTauri()"
          :prepend-icon="mdiFolderPlus"
          color="primary"
          variant="tonal"
          @click="addWorkspace"
        >
          添加工作区
        </v-btn>
      </div>

      <div v-if="isLoading" class="workspaces-grid">
        <v-skeleton-loader v-for="index in 3" :key="index" type="card" />
      </div>
      <div v-else class="workspaces-grid">
        <v-card
          v-for="card in cards"
          :key="card.id"
          variant="flat"
          border
          rounded="lg"
          class="workspaces-card"
        >
          <v-card-item>
            <template #prepend>
              <v-avatar color="primary" variant="tonal" rounded="lg">
                <v-icon :icon="mdiFolderOutline" />
              </v-avatar>
            </template>
            <v-card-title>{{ card.name }}</v-card-title>
            <v-card-subtitle :title="card.dir ?? '应用文档目录'">
              {{ card.dir ?? 'Documents/Mindrizzle' }}
            </v-card-subtitle>
            <template #append>
              <v-menu v-if="card.dir">
                <template #activator="{ props: menuProps }">
                  <v-btn v-bind="menuProps" icon="mdi-dots-vertical" variant="text" size="small" />
                </template>
                <v-list density="compact">
                  <v-list-item :prepend-icon="mdiPencil" @click="openRename(card)">
                    <v-list-item-title>重命名</v-list-item-title>
                  </v-list-item>
                  <v-list-item :prepend-icon="mdiTrashCanOutline" @click="removeWorkspace(card)">
                    <v-list-item-title>移出列表</v-list-item-title>
                  </v-list-item>
                </v-list>
              </v-menu>
            </template>
          </v-card-item>
          <v-card-text class="pt-0">
            <div class="text-caption text-medium-emphasis mb-2">
              {{ card.entries.length }} 篇笔记 · 最近活动 {{ formatRelative(card.lastUpdatedAt) }}
            </div>
            <v-list v-if="card.recentEntries.length" density="compact" class="pa-0">
              <v-list-item
                v-for="entry in card.recentEntries"
                :key="entry.fileName"
                rounded="lg"
                @click="openEntries(card)"
              >
                <v-list-item-title>{{ entry.name }}</v-list-item-title>
                <v-list-item-subtitle>{{ entry.fileName }}.mdrf</v-list-item-subtitle>
              </v-list-item>
            </v-list>
            <div v-else class="text-caption text-medium-emphasis py-2">还没有笔记</div>
            <v-btn
              variant="tonal"
              color="primary"
              size="small"
              block
              class="mt-3"
              @click="openEntries(card)"
            >
              打开便签集
            </v-btn>
          </v-card-text>
        </v-card>
      </div>
    </v-container>

    <v-dialog v-model="isRenameOpen" max-width="420">
      <v-card>
        <v-card-title>重命名工作区</v-card-title>
        <v-card-text>
          <v-text-field
            v-model="renameDraft"
            label="工作区名称"
            :counter="RENAMED_NAME_MAX_LEN"
            autofocus
            @keyup.enter="submitRename"
          />
        </v-card-text>
        <v-card-actions>
          <v-btn color="error" variant="text" @click="isRenameOpen = false">取消</v-btn>
          <v-spacer />
          <v-btn color="primary" variant="text" @click="submitRename">保存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-sheet>
</template>

<style scoped>
.workspaces-container {
  max-width: 1200px;
  margin: 0 auto;
}

.workspaces-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 16px;
}
</style>
