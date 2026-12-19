<script setup lang="ts">
import { computed, ref } from 'vue';
import { mdiChevronDown, mdiCircleSmall, mdiClose, mdiNoteTextOutline } from '@mdi/js';

import { Z_LAYER } from './Canvas/Core/zIndex';
import { activeTabKey, editorTabs, isEditorTabUnsaved, type EditorTab } from '../utils/editorTabs';

const emit = defineEmits<{
  select: [tab: EditorTab];
  close: [tab: EditorTab];
}>();

const isMenuOpen = ref(false);
const hasUnsavedTabs = computed(() => editorTabs.value.some((tab) => isEditorTabUnsaved(tab.key)));

function selectTab(tab: EditorTab): void {
  isMenuOpen.value = false;
  if (tab.key === activeTabKey.value) return;
  emit('select', tab);
}

function closeTab(tab: EditorTab): void {
  emit('close', tab);
}
</script>

<template>
  <Teleport to=".canvas-container" defer>
    <div
      v-if="editorTabs.length > 1"
      class="editor-tabs-anchor"
      :style="{ zIndex: Z_LAYER.editorTabs }"
      @click.stop
      @mousedown.stop
      @mouseup.stop
      @pointerdown.stop
      @pointerup.stop
    >
      <v-menu
        v-model="isMenuOpen"
        location="bottom end"
        transition="slide-y-transition"
        :close-on-content-click="false"
      >
        <template #activator="{ props: activatorProps }">
          <v-badge :model-value="hasUnsavedTabs" dot color="warning" offset-x="6" offset-y="6">
            <v-btn
              v-bind="activatorProps"
              v-tooltip:bottom="'切换标签'"
              :icon="mdiChevronDown"
              :aria-expanded="isMenuOpen"
              :aria-label="`切换标签（共 ${editorTabs.length} 个）`"
              size="small"
              variant="tonal"
              class="editor-tabs-trigger"
              :class="{ 'editor-tabs-trigger--open': isMenuOpen }"
            />
          </v-badge>
        </template>

        <v-list density="compact">
          <v-list-item
            v-for="tab in editorTabs"
            :key="tab.key"
            :active="tab.key === activeTabKey"
            :prepend-icon="mdiNoteTextOutline"
            @click="selectTab(tab)"
          >
            <v-list-item-title>{{ tab.title }}</v-list-item-title>
            <template #append>
              <v-icon
                v-if="isEditorTabUnsaved(tab.key)"
                :icon="mdiCircleSmall"
                size="small"
                color="warning"
                title="有未保存的修改"
                aria-label="有未保存的修改"
              />
              <v-btn
                :icon="mdiClose"
                size="small"
                variant="text"
                aria-label="关闭标签"
                @click.stop="closeTab(tab)"
              />
            </template>
          </v-list-item>
        </v-list>
      </v-menu>
    </div>
  </Teleport>
</template>

<style scoped>
.editor-tabs-anchor {
  position: absolute;
  top: 8px;
  left: 8px;
  pointer-events: auto;
}

.editor-tabs-trigger {
  transition: transform 200ms ease;
}

.editor-tabs-trigger--open {
  transform: rotate(180deg);
}
</style>
