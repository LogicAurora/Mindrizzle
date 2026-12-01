<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { mdiNoteTextOutline, mdiTagOutline } from '@mdi/js';
import { isTauri } from '@tauri-apps/api/core';
import { error as logError } from '@tauri-apps/plugin-log';
import { useRoute } from 'vue-router';
import {
  AutocompleteEmpty,
  AutocompleteItem,
  AutocompletePopup,
  AutocompletePositioner,
  AutocompleteRoot,
} from 'prosekit/vue/autocomplete';

import { getErrorMessage } from '../../../../../utils/getErrorMessage.ts';
import { loadNoteSetEntries } from '../../../../../utils/noteSetStore.ts';
import { loadTagLibrary, tagLibrary } from '../../../../../utils/tagStore.ts';
import type { EditorCommands } from '../extension.ts';
import type { MentionKind } from './mention.ts';

interface MentionItem {
  key: string;
  kind: MentionKind;
  label: string;
  description: string;
  icon: string;
  color: string;
  target: string;
  keywords: string;
}

const props = defineProps<{ commands: EditorCommands }>();

// 邮箱里的 @ 不能触发，所以要求 @ 前不是字母数字；90 字符上限防止长输入回溯
const MENTION_REGEX = /(?<![\w])@(\S{0,90})$/u;
const MENTION_LIMIT = 24;
// 没输入关键字时两类各露几条，否则标签多的工作区会把便签全挤出首屏
const TAG_PREVIEW_LIMIT = 8;
const NOTE_PREVIEW_LIMIT = 8;

const route = useRoute();
const currentFileName = Array.isArray(route.params.fileName)
  ? String(route.params.fileName[0] ?? '')
  : String(route.params.fileName ?? '');
const currentDir = typeof route.query.dir === 'string' ? route.query.dir : undefined;
const currentFilePath = typeof route.query.path === 'string' ? route.query.path : undefined;

const query = ref('');
const noteItems = ref<MentionItem[]>([]);
let isNotesLoaded = false;

const normalizeQueryText = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const tagItems = computed<MentionItem[]>(() =>
  tagLibrary.value.map((entry) => ({
    key: `tag:${entry.name}`,
    kind: 'tag',
    label: entry.name,
    description: '标签',
    icon: mdiTagOutline,
    color: entry.color,
    target: entry.name,
    keywords: normalizeQueryText(`${entry.name} 标签 biaoqian`),
  })),
);

const visibleMentions = computed(() => {
  const keyword = normalizeQueryText(query.value);
  if (!keyword) {
    return [
      ...tagItems.value.slice(0, TAG_PREVIEW_LIMIT),
      ...noteItems.value.slice(0, NOTE_PREVIEW_LIMIT),
    ];
  }
  return [...tagItems.value, ...noteItems.value]
    .filter((item) => item.keywords.includes(keyword))
    .slice(0, MENTION_LIMIT);
});

// 便签列表要读每条元信息，放到第一次 @ 时再拉，避免每个富文本块开门即 IPC
const loadNotes = async () => {
  if (isNotesLoaded || currentFilePath) return;
  isNotesLoaded = true;
  try {
    const entries = await loadNoteSetEntries(currentDir);
    noteItems.value = entries
      .filter((entry) => entry.fileName !== currentFileName)
      .map((entry) => ({
        key: `note:${entry.dir ?? ''}:${entry.fileName}`,
        kind: 'note' as const,
        label: entry.name || entry.fileName,
        description: '便签',
        icon: mdiNoteTextOutline,
        color: '',
        target: JSON.stringify({
          fileName: entry.fileName,
          ...(entry.dir ? { dir: entry.dir } : {}),
          ...(entry.filePath ? { filePath: entry.filePath } : {}),
        }),
        keywords: normalizeQueryText(
          `${entry.name} ${entry.fileName} ${entry.tag.join(' ')} 便签 bianqian`,
        ),
      }));
  } catch (error) {
    if (isTauri()) await logError(`[mention] 便签列表加载失败：${getErrorMessage(error)}`);
  }
};

const onQueryChange = (event: Event) => {
  query.value = String((event as CustomEvent<string>).detail ?? '');
};

const onOpenChange = (event: Event) => {
  if ((event as CustomEvent<boolean>).detail) void loadNotes();
};

const selectMention = (item: MentionItem) => {
  props.commands.insertMention({
    kind: item.kind,
    label: item.label,
    target: item.target,
    color: item.color,
  });
};

onMounted(async () => {
  try {
    await loadTagLibrary();
  } catch (error) {
    if (isTauri()) await logError(`[mention] 标签库加载失败：${getErrorMessage(error)}`);
  }
});
</script>

<template>
  <AutocompleteRoot
    :regex="MENTION_REGEX"
    :filter="() => true"
    @query-change="onQueryChange"
    @open-change="onOpenChange"
  >
    <AutocompletePositioner :offset="{ mainAxis: 6, crossAxis: 0 }">
      <AutocompletePopup class="mention-menu">
        <div class="mention-menu-list">
          <AutocompleteItem
            v-for="item in visibleMentions"
            :key="item.key"
            :value="item.key"
            class="mention-menu-item"
            @select="selectMention(item)"
          >
            <svg
              class="mention-menu-icon"
              viewBox="0 0 24 24"
              aria-hidden="true"
              :style="item.color ? { color: item.color } : undefined"
            >
              <path :d="item.icon" fill="currentColor" />
            </svg>
            <span class="mention-menu-text">
              <span class="mention-menu-label">{{ item.label }}</span>
              <span class="mention-menu-desc">{{ item.description }}</span>
            </span>
          </AutocompleteItem>
          <AutocompleteEmpty class="mention-menu-empty">
            {{ currentFilePath ? '没有匹配的标签' : '没有匹配的标签或便签' }}
          </AutocompleteEmpty>
        </div>
        <div class="mention-menu-hints" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd>选择</span>
          <span><kbd>Enter</kbd>插入</span>
          <span><kbd>Esc</kbd>关闭</span>
        </div>
      </AutocompletePopup>
    </AutocompletePositioner>
  </AutocompleteRoot>
</template>

<style scoped>
/* popover 属性的浏览器默认样式会给 positioner 加边框和内边距，关闭时会留下一个空框 */
:deep(prosekit-autocomplete-positioner) {
  border: none;
  padding: 0;
  margin: 0;
  background: none;
  overflow: visible;
}

:deep(prosekit-autocomplete-positioner[data-state='closed']) {
  display: none;
}

.mention-menu {
  display: flex;
  flex-direction: column;
  min-width: 240px;
  max-width: 320px;
  max-height: 280px;
  overflow: hidden;
  padding: 4px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  border-radius: 8px;
  background: rgb(var(--v-theme-surface));
  color: rgb(var(--v-theme-on-surface));
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
}

/* 自带 display:flex 会盖掉关闭态的原生隐藏 */
.mention-menu[hidden],
.mention-menu[data-state='closed'] {
  display: none;
}

.mention-menu-list {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
}

.mention-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
}

.mention-menu-item[hidden] {
  display: none;
}

.mention-menu-item:hover,
.mention-menu-item[data-highlighted] {
  background: rgba(var(--v-theme-on-surface), 0.08);
}

.mention-menu-icon {
  flex: none;
  width: 18px;
  height: 18px;
  opacity: 0.8;
}

.mention-menu-text {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.mention-menu-label {
  overflow: hidden;
  font-size: 14px;
  line-height: 20px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mention-menu-desc {
  flex: none;
  font-size: 11px;
  opacity: 0.55;
}

.mention-menu-empty {
  padding: 8px 10px;
  font-size: 13px;
  opacity: 0.6;
}

.mention-menu-hints {
  display: flex;
  flex: none;
  gap: 12px;
  padding: 6px 10px 4px;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.08);
  font-size: 11px;
  opacity: 0.55;
}

.mention-menu-hints span {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.mention-menu-hints kbd {
  padding: 0 4px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.2);
  border-radius: 4px;
  font-family: inherit;
  font-size: 10px;
  line-height: 16px;
}
</style>
