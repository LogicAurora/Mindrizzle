<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { mdiClose, mdiFileDocumentMultipleOutline, mdiNoteTextOutline } from '@mdi/js';

import { Z_LAYER } from './Canvas/Core/zIndex';
import { activeTabKey, editorTabs, isEditorTabUnsaved, type EditorTab } from '../utils/editorTabs';

const emit = defineEmits<{
  select: [tab: EditorTab];
  close: [tab: EditorTab];
}>();

const rootRef = ref<HTMLElement | null>(null);
const isExpanded = ref(false);
const hasUnsavedTabs = computed(() => editorTabs.value.some((tab) => isEditorTabUnsaved(tab.key)));

function selectTab(tab: EditorTab): void {
  isExpanded.value = false;
  if (tab.key === activeTabKey.value) return;
  emit('select', tab);
}

function closeTab(tab: EditorTab): void {
  emit('close', tab);
}

function handleOutsidePointerDown(event: PointerEvent): void {
  if (!isExpanded.value) return;
  const target = event.target;
  if (target instanceof Node && rootRef.value?.contains(target)) return;
  isExpanded.value = false;
}

watch(editorTabs, (tabs) => {
  if (tabs.length <= 1) isExpanded.value = false;
});

onMounted(() => document.addEventListener('pointerdown', handleOutsidePointerDown, true));
onBeforeUnmount(() => document.removeEventListener('pointerdown', handleOutsidePointerDown, true));
</script>

<template>
  <Teleport to=".canvas-container" defer>
    <div
      v-if="editorTabs.length > 1"
      ref="rootRef"
      class="editor-tabs-anchor"
      :style="{ zIndex: Z_LAYER.editorTabs }"
      @click.stop
      @mousedown.stop
      @mouseup.stop
      @pointerdown.stop
      @pointerup.stop
    >
      <div class="editor-tabs-trigger-wrap">
        <v-btn
          v-tooltip:right="'切换标签'"
          class="editor-tabs-trigger"
          :aria-expanded="isExpanded"
          aria-controls="editor-tabs-panel"
          :aria-label="`切换标签（共 ${editorTabs.length} 个）`"
          size="small"
          variant="tonal"
          @click="isExpanded = !isExpanded"
        >
          <v-icon :icon="mdiFileDocumentMultipleOutline" size="18" />
        </v-btn>
        <span class="editor-tabs-trigger__count">{{ editorTabs.length }}</span>
        <span
          v-if="hasUnsavedTabs"
          class="editor-tabs-trigger__unsaved"
          aria-label="有未保存的标签"
        />
      </div>

      <Transition name="tabs-pop">
        <div
          v-if="isExpanded"
          id="editor-tabs-panel"
          class="editor-tabs"
          role="tablist"
          aria-orientation="horizontal"
        >
          <div
            v-for="tab in editorTabs"
            :key="tab.key"
            class="editor-tab"
            :class="{ 'editor-tab--active': tab.key === activeTabKey }"
            role="tab"
            tabindex="0"
            :aria-selected="tab.key === activeTabKey"
            @click="selectTab(tab)"
            @keydown.enter.prevent="selectTab(tab)"
            @keydown.space.prevent="selectTab(tab)"
          >
            <v-icon :icon="mdiNoteTextOutline" size="14" class="editor-tab__icon" />
            <span class="editor-tab__title">{{ tab.title }}</span>
            <span
              v-if="isEditorTabUnsaved(tab.key)"
              class="editor-tab__unsaved"
              title="有未保存的修改"
              aria-label="有未保存的修改"
            />
            <v-btn
              class="editor-tab__close"
              :icon="mdiClose"
              size="x-small"
              variant="text"
              density="compact"
              aria-label="关闭标签"
              @click.stop="closeTab(tab)"
            />
          </div>
        </div>
      </Transition>
    </div>
  </Teleport>
</template>

<style scoped>
.editor-tabs-anchor {
  position: absolute;
  top: 8px;
  left: 8px;
  display: flex;
  align-items: center;
  gap: 6px;
  pointer-events: auto;
}

.editor-tabs-trigger-wrap {
  position: relative;
  flex-shrink: 0;
}

.editor-tabs-trigger {
  width: 32px;
  height: 32px;
  min-width: 32px;
  padding: 0;
}

.editor-tabs-trigger__count {
  position: absolute;
  right: -4px;
  bottom: -4px;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 7px;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-on-primary));
  font-size: 9px;
  font-weight: 600;
  line-height: 14px;
  text-align: center;
  pointer-events: none;
}

.editor-tabs-trigger__unsaved {
  position: absolute;
  top: 0;
  right: 0;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: rgb(var(--v-theme-warning));
  pointer-events: none;
}

.editor-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 36px;
  max-width: min(60vw, 520px);
  padding: 0 6px;
  overflow-x: auto;
  overflow-y: hidden;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
  border-radius: 10px;
  background: rgb(var(--v-theme-surface-container));
  box-shadow:
    0 2px 8px rgba(0, 0, 0, 0.16),
    0 1px 2px rgba(0, 0, 0, 0.12);
  scrollbar-width: none;
  transform-origin: left center;
}

.editor-tabs::-webkit-scrollbar {
  display: none;
}

.editor-tab {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
  max-width: 180px;
  height: 28px;
  padding: 0 2px 0 8px;
  border-radius: 8px;
  color: rgba(var(--v-theme-on-surface), 0.72);
  font-size: 12px;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.editor-tab:hover {
  background: rgba(var(--v-theme-on-surface), 0.08);
}

.editor-tab--active {
  background: rgba(var(--v-theme-primary), 0.14);
  color: rgb(var(--v-theme-on-surface));
  font-weight: 500;
}

.editor-tab--active:hover {
  background: rgba(var(--v-theme-primary), 0.2);
}

.editor-tab__icon {
  flex-shrink: 0;
  opacity: 0.6;
  transition: opacity 150ms ease;
}

.editor-tab--active .editor-tab__icon {
  color: rgb(var(--v-theme-primary));
  opacity: 1;
}

.editor-tab__title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.editor-tab__unsaved {
  flex-shrink: 0;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: rgb(var(--v-theme-warning));
}

.editor-tab__close {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  min-width: 20px;
  padding: 0;
  opacity: 0;
  transition: opacity 150ms ease;
}

.editor-tab:hover .editor-tab__close,
.editor-tab--active .editor-tab__close,
.editor-tab__close:focus-visible {
  opacity: 0.7;
}

.editor-tab__close:hover {
  opacity: 1;
}

.tabs-pop-enter-active,
.tabs-pop-leave-active {
  transition:
    opacity 160ms ease,
    transform 160ms ease;
}

.tabs-pop-enter-from,
.tabs-pop-leave-to {
  opacity: 0;
  transform: translateX(-4px) scale(0.98);
}
</style>
