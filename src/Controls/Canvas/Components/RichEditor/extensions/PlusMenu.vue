<script setup lang="ts">
import type { Editor } from '@prosekit/core';
import {
  AutocompleteEmpty,
  AutocompleteItem,
  AutocompletePopup,
  AutocompletePositioner,
  AutocompleteRoot,
} from 'prosekit/vue/autocomplete';

import { blockDefinitions, embeddedBlockOf } from '../../../Sdk/blockRegistry.ts';
import type { EditorCommands } from '../extension.ts';

interface InlineBlockItem {
  nodeName: string;
  title: string;
  description: string;
  icon: string;
  keywords: string;
}

const props = defineProps<{ editor: Editor }>();

// 只认行首/空白后的 +，避免 C++、a+b 之类误触发；90 字符上限防止长输入回溯
const PLUS_REGEX = /(?<!\S)\+(\S{0,90})?$/u;

const normalizeQueryText = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const INLINE_BLOCK_ITEMS: InlineBlockItem[] = blockDefinitions()
  .filter((definition) => definition.embed && !definition.devOnly)
  .sort(
    (first, second) =>
      (first.order ?? 0) - (second.order ?? 0) || first.key.localeCompare(second.key),
  )
  .map((definition) => ({
    nodeName: definition.embed!.nodeName,
    title: definition.title,
    description: definition.description ?? '',
    icon: definition.icon,
    keywords: normalizeQueryText(
      `${definition.key} ${definition.title} ${definition.description ?? ''} ${definition.embed!.nodeName}`,
    ),
  }));

const ENTRY_BY_NODE = new Map(INLINE_BLOCK_ITEMS.map((item) => [item.nodeName, item]));

const filterBlockItems = ({ value, query }: { value: string; query: string }) => {
  const entry = ENTRY_BY_NODE.get(value);
  if (!entry) return false;
  return entry.keywords.includes(normalizeQueryText(query));
};

const insertBlock = (item: InlineBlockItem) => {
  const definition = embeddedBlockOf(item.nodeName);
  if (!definition?.embed) return;
  const commands = props.editor.commands as EditorCommands;
  commands.insertVueComponent(item.nodeName, definition.embed.toProps(definition.defaultConfig()));
  // 菜单选择会把焦点留在列表项上，插入后把焦点还给编辑器，光标就不会消失
  props.editor.focus();
};
</script>

<template>
  <AutocompleteRoot :regex="PLUS_REGEX" :filter="filterBlockItems">
    <AutocompletePositioner :offset="{ mainAxis: 6, crossAxis: 0 }">
      <AutocompletePopup class="inline-block-menu">
        <div class="inline-block-menu-list">
          <AutocompleteItem
            v-for="item in INLINE_BLOCK_ITEMS"
            :key="item.nodeName"
            :value="item.nodeName"
            class="inline-block-menu-item"
            @select="insertBlock(item)"
          >
            <svg class="inline-block-menu-icon" viewBox="0 0 24 24" aria-hidden="true">
              <path :d="item.icon" fill="currentColor" />
            </svg>
            <span class="inline-block-menu-text">
              <span class="inline-block-menu-label">{{ item.title }}</span>
              <span class="inline-block-menu-desc">{{ item.description }}</span>
            </span>
          </AutocompleteItem>
          <AutocompleteEmpty class="inline-block-menu-empty">没有匹配的内联块</AutocompleteEmpty>
        </div>
        <div class="inline-block-menu-hints" aria-hidden="true">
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

.inline-block-menu {
  display: flex;
  flex-direction: column;
  min-width: 260px;
  max-height: 320px;
  overflow: hidden;
  padding: 4px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.12);
  border-radius: 8px;
  background: rgb(var(--v-theme-surface));
  color: rgb(var(--v-theme-on-surface));
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
}

/* 自带 display:flex 会盖掉关闭态的原生隐藏 */
.inline-block-menu[hidden],
.inline-block-menu[data-state='closed'] {
  display: none;
}

.inline-block-menu-list {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
}

.inline-block-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
}

.inline-block-menu-item[hidden] {
  display: none;
}

.inline-block-menu-item:hover,
.inline-block-menu-item[data-highlighted] {
  background: rgba(var(--v-theme-on-surface), 0.08);
}

.inline-block-menu-icon {
  flex: none;
  width: 20px;
  height: 20px;
  opacity: 0.72;
}

.inline-block-menu-text {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.inline-block-menu-label {
  font-size: 14px;
  line-height: 20px;
  white-space: nowrap;
}

.inline-block-menu-desc {
  font-size: 12px;
  line-height: 18px;
  opacity: 0.6;
  white-space: nowrap;
}

.inline-block-menu-empty {
  padding: 8px 10px;
  font-size: 13px;
  opacity: 0.6;
}

.inline-block-menu-hints {
  display: flex;
  flex: none;
  gap: 12px;
  padding: 6px 10px 4px;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.08);
  font-size: 11px;
  opacity: 0.55;
}

.inline-block-menu-hints span {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.inline-block-menu-hints kbd {
  padding: 0 4px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.2);
  border-radius: 4px;
  font-family: inherit;
  font-size: 10px;
  line-height: 16px;
}
</style>
