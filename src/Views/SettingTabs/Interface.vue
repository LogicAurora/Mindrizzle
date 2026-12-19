<script setup lang="ts">
import { mdiSwapVertical } from '@mdi/js';
import { onMounted, onUnmounted, ref } from 'vue';

import MdrSettingsPageBase from './MdrSettingsPageBase.vue';
import { isAdaptiveCursorEnabled, saveAdaptiveCursorPreference } from '../../utils/adaptiveCursor';
import {
  isEditorAutoSaveEnabled,
  loadEditorAutoSavePreference,
  saveEditorAutoSavePreference,
} from '../../utils/editorAutoSave';
import {
  applyCanvasAutoPan,
  CANVAS_AUTO_PAN_RANGE,
  canvasAutoPan,
  loadCanvasAutoPan,
  saveCanvasAutoPan,
} from '../../utils/canvasAutoPan';
import {
  commandPaletteShortcut,
  commandPaletteShortcutFromEvent,
  DEFAULT_COMMAND_PALETTE_SHORTCUT,
  loadCommandPaletteShortcut,
  saveCommandPaletteShortcut,
} from '../../utils/commandPaletteShortcut';
import {
  isStartupPage,
  isTitleRollDirection,
  loadStartupPage,
  loadTitleRollDirection,
  saveStartupPage,
  saveTitleRollDirection,
  startupPage,
  titleRollDirection,
} from '../../utils/uiPreference';

const settingsError = ref('');
const isCapturingShortcut = ref(false);

// 滑块每步都改内存值让画布即时响应，而 set_setting 会重写整份配置，所以停顿后再落盘
const AUTO_PAN_SAVE_DELAY = 300;
let autoPanSaveTimer = 0;

function queueAutoPanSave() {
  if (autoPanSaveTimer) clearTimeout(autoPanSaveTimer);
  autoPanSaveTimer = window.setTimeout(() => {
    autoPanSaveTimer = 0;
    void saveCanvasAutoPan().catch(reportSettingsError);
  }, AUTO_PAN_SAVE_DELAY);
}

function reportSettingsError(error: unknown) {
  settingsError.value = error instanceof Error ? error.message : String(error);
}

function selectTitleRollDirection(direction: unknown) {
  // 按钮组挂载时会带着当前值回调一次，相同值直接忽略，避免覆盖尚未读回的偏好
  if (!isTitleRollDirection(direction) || direction === titleRollDirection.value) return;
  void saveTitleRollDirection(direction).catch(reportSettingsError);
}

function selectStartupPage(page: unknown) {
  // 按钮组挂载时会带着当前值回调一次，相同值直接忽略，避免覆盖尚未读回的偏好
  if (!isStartupPage(page) || page === startupPage.value) return;
  void saveStartupPage(page).catch(reportSettingsError);
}

function toggleAdaptiveCursor(value: unknown) {
  if (typeof value !== 'boolean') return;
  void saveAdaptiveCursorPreference(value).catch(reportSettingsError);
}

function toggleEditorAutoSave(value: unknown) {
  if (typeof value !== 'boolean') return;
  void saveEditorAutoSavePreference(value).catch(reportSettingsError);
}

function updateAutoPanEdge(value: unknown) {
  if (typeof value !== 'number') return;
  applyCanvasAutoPan({ edge: value });
  queueAutoPanSave();
}

function updateAutoPanSpeed(value: unknown) {
  if (typeof value !== 'number') return;
  applyCanvasAutoPan({ speed: value });
  queueAutoPanSave();
}

function captureCommandPaletteShortcut(event: KeyboardEvent) {
  if (!isCapturingShortcut.value) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === 'Escape') {
    isCapturingShortcut.value = false;
    return;
  }
  const shortcut = commandPaletteShortcutFromEvent(event);
  if (!shortcut) {
    settingsError.value = '请同时按下 Ctrl、Alt 或 Meta 与其他按键。';
    return;
  }
  void saveCommandPaletteShortcut(shortcut)
    .then(() => {
      isCapturingShortcut.value = false;
      settingsError.value = '';
    })
    .catch(reportSettingsError);
}

onMounted(() => {
  void Promise.all([
    loadStartupPage(),
    loadTitleRollDirection(),
    loadCommandPaletteShortcut(),
    loadCanvasAutoPan(),
    loadEditorAutoSavePreference(),
  ]).catch(reportSettingsError);
});

// 切走页面时丢掉防抖会丢掉最后一步调整，所以立刻补存
onUnmounted(() => {
  if (!autoPanSaveTimer) return;
  clearTimeout(autoPanSaveTimer);
  autoPanSaveTimer = 0;
  void saveCanvasAutoPan().catch(reportSettingsError);
});
</script>
<template>
  <MdrSettingsPageBase title="界面" subtitle="调整应用界面的交互细节。" :icon="mdiSwapVertical">
    <section class="settings-section">
      <div class="settings-section-head">
        <div>
          <div class="settings-section-title">笔记自动保存</div>
          <div class="settings-section-caption">
            默认画布始终自动保存；开启后工作区笔记也会在编辑停顿后自动保存，关闭时需手动保存或离开确认。
          </div>
        </div>
      </div>
      <v-switch
        :model-value="isEditorAutoSaveEnabled"
        color="primary"
        label="非默认画布自动保存"
        hide-details
        @update:model-value="toggleEditorAutoSave"
      />
    </section>
    <section class="settings-section">
      <div class="settings-section-head">
        <div>
          <div class="settings-section-title">启动页面</div>
          <div class="settings-section-caption">启动应用后自动打开的页面，默认首页。</div>
        </div>
      </div>
      <v-btn-toggle
        :model-value="startupPage"
        mandatory
        divided
        @update:model-value="selectStartupPage"
      >
        <v-btn value="home">首页</v-btn>
        <v-btn value="canvas">默认画布</v-btn>
        <v-btn value="note-sets">便签集</v-btn>
      </v-btn-toggle>
    </section>
    <section class="settings-section">
      <div class="settings-section-head">
        <div>
          <div class="settings-section-title">自适应光标</div>
          <div class="settings-section-caption">
            光标会贴合按钮与文本输入框，关闭后恢复系统光标。
          </div>
        </div>
      </div>
      <v-switch
        :model-value="isAdaptiveCursorEnabled"
        color="primary"
        label="启用自适应光标"
        hide-details
        @update:model-value="toggleAdaptiveCursor"
      />
    </section>
    <section class="settings-section">
      <div class="settings-section-head">
        <div>
          <div class="settings-section-title">工具栏标题滚动方向</div>
          <div class="settings-section-caption">切换页面时标题的滚动动画方向，默认从上往下。</div>
        </div>
      </div>
      <v-btn-toggle
        :model-value="titleRollDirection"
        mandatory
        divided
        @update:model-value="selectTitleRollDirection"
      >
        <v-btn value="top-down">从上往下</v-btn>
        <v-btn value="bottom-up">从下往上</v-btn>
      </v-btn-toggle>
    </section>
    <section class="settings-section">
      <div class="settings-section-head">
        <div>
          <div class="settings-section-title">命令面板快捷键</div>
          <div class="settings-section-caption">
            在应用任意页面打开文件搜索。点击按钮后按下组合键，按 Esc 取消。
          </div>
        </div>
      </div>
      <div class="d-flex align-center ga-2 flex-wrap">
        <v-btn
          variant="outlined"
          data-shortcut-capture
          @click="isCapturingShortcut = true"
          @keydown="captureCommandPaletteShortcut"
        >
          {{ isCapturingShortcut ? '请按下快捷键…' : commandPaletteShortcut }}
        </v-btn>
        <v-btn
          v-if="commandPaletteShortcut !== DEFAULT_COMMAND_PALETTE_SHORTCUT"
          variant="text"
          @click="
            saveCommandPaletteShortcut(DEFAULT_COMMAND_PALETTE_SHORTCUT).catch(reportSettingsError)
          "
        >
          恢复默认
        </v-btn>
      </div>
      <div v-if="settingsError" class="text-error text-caption mt-2">
        {{ settingsError }}
      </div>
    </section>
    <section class="settings-section">
      <div class="settings-section-head">
        <div>
          <div class="settings-section-title">画布自动平移</div>
          <div class="settings-section-caption">
            拖拽块、缩放手柄或框选时，指针进入画布边缘即自动平移。灵敏度决定触发范围，速度决定每帧位移。
          </div>
        </div>
      </div>
      <div class="settings-sliders">
        <v-slider
          :model-value="canvasAutoPan.edge"
          :min="CANVAS_AUTO_PAN_RANGE.edge.min"
          :max="CANVAS_AUTO_PAN_RANGE.edge.max"
          :step="CANVAS_AUTO_PAN_RANGE.edge.step"
          label="灵敏度（边缘触发范围 / px）"
          thumb-label="hover"
          hide-details
          @update:model-value="updateAutoPanEdge"
        />
        <v-slider
          :model-value="canvasAutoPan.speed"
          :min="CANVAS_AUTO_PAN_RANGE.speed.min"
          :max="CANVAS_AUTO_PAN_RANGE.speed.max"
          :step="CANVAS_AUTO_PAN_RANGE.speed.step"
          label="速度（每帧位移 / px）"
          thumb-label="hover"
          hide-details
          @update:model-value="updateAutoPanSpeed"
        />
      </div>
    </section>
  </MdrSettingsPageBase>
</template>

<style scoped>
.settings-sliders {
  max-width: 460px;
}
</style>
