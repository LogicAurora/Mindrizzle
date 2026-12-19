<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  mdiAccountMultipleOutline,
  mdiArrowLeft,
  mdiArrowRight,
  mdiAutoFix,
  mdiCheck,
  mdiCodeTags,
  mdiCogOutline,
  mdiCursorMove,
  mdiDragVariant,
  mdiFolderMultipleOutline,
  mdiFormatListChecks,
  mdiGestureSwipe,
  mdiGithub,
  mdiHandCoinOutline,
  mdiImageOutline,
  mdiKeyboardOutline,
  mdiMagnify,
  mdiOpenInNew,
  mdiPan,
  mdiPaperclip,
  mdiTable,
  mdiTagOutline,
  mdiText,
} from '@mdi/js';
import { useDisplay } from 'vuetify';

import packageInfo from '../../package.json';
import appIconUrl from '../../src-tauri/icons/source/app-icon.png';
import { isAdaptiveCursorEnabled, saveAdaptiveCursorPreference } from '../utils/adaptiveCursor';
import { BRAND_CHINESE_TAGLINE, BRAND_ENGLISH_TAGLINE } from '../utils/brandCopy';
import { commandPaletteShortcut } from '../utils/commandPaletteShortcut';
import { finishFirstRunSetup, isFirstRunSetupOpen } from '../utils/firstRunSetup';
import {
  isStartupPage,
  loadStartupPage,
  saveStartupPage,
  saveTitleRollDirection,
  startupPage,
  titleRollDirection,
} from '../utils/uiPreference';

const SETUP_STEPS = [
  { value: 1, title: '欢迎' },
  { value: 2, title: '光标与动效' },
  { value: 3, title: '功能一览' },
] as const;
const FIRST_STEP = 1;
const PROJECT_URL = 'https://github.com/LogicAurora/Mindrizzle';
// 与关于页一致：版权年份固定为发布年
const COPYRIGHT_YEAR = 2026;
const COPYRIGHT_TEXT = `Copyright © ${COPYRIGHT_YEAR} 胡刘嘉毅 and the LogicAurora Authors`;

const WELCOME_ACKS = [
  {
    id: 'non-profit',
    text: '我明白 Mindrizzle 是非盈利的开源项目，官方不会通过任何渠道收费；若在第三方处以付费方式获取，请告知商家并谨慎付款。',
  },
  {
    id: 'license',
    text: '我了解本项目以 GPL-3.0 许可证发布，使用与再分发需遵守许可证条款。',
  },
  {
    id: 'local-data',
    text: '我理解网页端下笔记数据保存在「浏览器缓存」中，桌面端下笔记数据保存在本地，「清除浏览数据」或「清理数据」前需自行备份，官方不会提供任何数据恢复服务。',
  },
];

const CANVAS_TIPS = [
  { icon: mdiGestureSwipe, title: '平移与缩放', subtitle: '拖动画布空白处平移，滚轮缩放。' },
  { icon: mdiCursorMove, title: '编辑与移动', subtitle: '点击卡片进入编辑，拖动标题栏移动位置。' },
];

const FEATURE_GROUPS = [
  {
    title: '画布与块',
    icon: mdiDragVariant,
    items: [
      {
        icon: mdiCursorMove,
        title: '自由布局',
        subtitle: '笔记内容以「块」的形式摆在无限画布上，拖动标题栏移动，拖拽边角缩放。',
      },
      {
        icon: mdiGestureSwipe,
        title: '视图操作',
        subtitle: '滚轮缩放、拖拽空白处平移，框选可批量移动或调整选中块。',
      },
      {
        icon: mdiFormatListChecks,
        title: '多选与对齐',
        subtitle: '框选或按住修饰键多选，拖动时会给出对齐参考线。',
      },
    ],
  },
  {
    title: '富文本与代码',
    icon: mdiText,
    items: [
      {
        icon: mdiText,
        title: '富文本笔记',
        subtitle: '支持标题、列表、引用、表格、任务列表、行内公式与链接等常用排版。',
      },
      {
        icon: mdiCodeTags,
        title: '代码块',
        subtitle: '按语言高亮，可在块内直接编辑，适合记录片段与配置。',
      },
      {
        icon: mdiPaperclip,
        title: '组件嵌入',
        subtitle: '图片、附件、表格、任务等块可以拖入富文本中作为内嵌组件，随正文一起排版。',
      },
    ],
  },
  {
    title: '内容与文件',
    icon: mdiFolderMultipleOutline,
    items: [
      {
        icon: mdiImageOutline,
        title: '图片与附件',
        subtitle: '图片、文件以独立块保存，归档时随笔记一起打包，不依赖外部路径。',
      },
      {
        icon: mdiTable,
        title: '表格',
        subtitle: '块内表格支持增删行列与单元格编辑，适合整理对照信息。',
      },
      {
        icon: mdiFolderMultipleOutline,
        title: '便签集与记事板',
        subtitle: '首页管理本地笔记文件；便签集按工作区浏览，记事板汇总近期动态。',
      },
    ],
  },
  {
    title: '效率工具',
    icon: mdiKeyboardOutline,
    items: [
      {
        icon: mdiMagnify,
        title: '命令面板',
        subtitle: `按 ${commandPaletteShortcut.value} 搜索并打开笔记，快捷键可在「设置 → 界面」修改。`,
      },
      {
        icon: mdiPan,
        title: '画布自动平移',
        subtitle: '拖拽块、缩放手柄或框选时，指针移到画布边缘会自动滚动。',
      },
      {
        icon: mdiCogOutline,
        title: '更多设置',
        subtitle: '外观、界面、高级选项都在左侧菜单的「设置」里，可随时调整。',
      },
    ],
  },
];

const { mobile } = useDisplay();
const step = ref<number>(FIRST_STEP);
const settingsError = ref('');
// 必须保持数组，Vuetify 4 只在值为数组时按多选处理，null 会退化成单选
const acknowledged = ref<string[] | null>([]);

const isOpen = computed({
  get: () => isFirstRunSetupOpen.value,
  set: (open: boolean) => {
    if (!open) finishFirstRunSetup();
  },
});

const isLastStep = computed(() => step.value >= SETUP_STEPS.length);
const isWelcomeAcknowledged = computed(() =>
  WELCOME_ACKS.every((ack) => acknowledged.value?.includes(ack.id)),
);
const canGoNext = computed(() => step.value > FIRST_STEP || isWelcomeAcknowledged.value);

// 调试页会重复打开同一个弹窗，重新打开时回到第一步并清空勾选
watch(isOpen, (open) => {
  if (!open) return;
  step.value = FIRST_STEP;
  settingsError.value = '';
  acknowledged.value = [];
  void loadStartupPage().catch(reportSettingsError);
});

function reportSettingsError(error: unknown) {
  settingsError.value = error instanceof Error ? error.message : String(error);
}

function toggleAdaptiveCursor(value: unknown) {
  if (typeof value !== 'boolean') return;
  void saveAdaptiveCursorPreference(value).catch(reportSettingsError);
}

function selectStartupPage(page: unknown) {
  if (!isStartupPage(page) || page === startupPage.value) return;
  void saveStartupPage(page).catch(reportSettingsError);
}

function selectTitleRollDirection(direction: unknown) {
  if (direction !== 'top-down' && direction !== 'bottom-up') return;
  if (direction === titleRollDirection.value) return;
  void saveTitleRollDirection(direction).catch(reportSettingsError);
}

function goToStep(nextStep: number) {
  const clamped = Math.min(Math.max(nextStep, FIRST_STEP), SETUP_STEPS.length);
  if (clamped > step.value && step.value === FIRST_STEP && !isWelcomeAcknowledged.value) return;
  step.value = clamped;
}
</script>

<template>
  <v-dialog v-model="isOpen" max-width="680" :fullscreen="mobile" persistent scrollable>
    <v-card class="setup-card d-flex flex-column" :class="{ 'setup-card--fullscreen': mobile }">
      <v-card-item>
        <v-card-title class="d-flex align-center ga-2">
          <v-icon :icon="mdiAutoFix" color="primary" size="22" />
          初始设置
        </v-card-title>
        <v-card-subtitle>先按习惯调整几项交互，之后可在设置页随时修改。</v-card-subtitle>
      </v-card-item>

      <div class="setup-body">
        <v-stepper v-model="step" :items="SETUP_STEPS" :mobile="mobile" flat hide-actions>
          <template #item.1>
            <div class="setup-step welcome">
              <div class="welcome-brand">
                <v-avatar size="88" style="overflow: visible">
                  <v-img :src="appIconUrl" alt="Mindrizzle 应用图标" />
                </v-avatar>
                <h2 class="welcome-title">Mindrizzle</h2>
                <p class="welcome-tagline">{{ BRAND_ENGLISH_TAGLINE }}</p>
                <p class="setup-caption">{{ BRAND_CHINESE_TAGLINE }}</p>
              </div>

              <div class="d-flex flex-wrap align-center justify-center ga-2 welcome-meta">
                <v-chip :prepend-icon="mdiAccountMultipleOutline" size="small" variant="tonal" label
                  >以GPL-3.0协议开源</v-chip
                >
                <v-chip :prepend-icon="mdiTagOutline" size="small" variant="tonal" label
                  >v{{ packageInfo.version }}</v-chip
                >
              </div>

              <v-btn
                class="mx-auto welcome-link"
                :prepend-icon="mdiGithub"
                :append-icon="mdiOpenInNew"
                variant="text"
                :href="PROJECT_URL"
                target="_blank"
                rel="noopener"
                >github.com/LogicAurora/Mindrizzle</v-btn
              >
              <p class="welcome-footer">{{ COPYRIGHT_TEXT }}</p>

              <v-divider />

              <v-alert
                type="warning"
                variant="tonal"
                density="compact"
                :icon="mdiHandCoinOutline"
                title="非盈利项目声明"
                text="本项目完全免费。任何渠道的付费售卖都不是官方行为，付费购买不会获得额外的服务或授权。"
              />

              <div class="welcome-acks">
                <div class="text-subtitle-2 font-weight-medium mb-1">请逐项确认</div>
                <v-checkbox
                  v-for="ack in WELCOME_ACKS"
                  :key="ack.id"
                  v-model="acknowledged"
                  :value="ack.id"
                  :label="ack.text"
                  hide-details
                  density="compact"
                  color="primary"
                />
                <div v-if="!isWelcomeAcknowledged" class="text-caption text-medium-emphasis">
                  勾选以上全部事项后才能继续
                </div>
              </div>
            </div>
          </template>

          <template #item.2>
            <div class="setup-step">
              <v-row align="center" no-gutters>
                <v-col cols="12" sm="8">
                  <div class="text-subtitle-1 font-weight-medium">启动页面</div>
                  <div class="setup-caption">启动应用后自动打开的页面，默认首页。</div>
                </v-col>
                <v-col cols="12" sm="4" class="d-flex justify-sm-end mt-2 mt-sm-0">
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
                </v-col>
              </v-row>
              <v-divider />
              <v-row align="center" no-gutters>
                <v-col cols="12" sm="8">
                  <div class="text-subtitle-1 font-weight-medium">自适应光标</div>
                  <div class="setup-caption">光标会贴合按钮与文本输入框，关闭后恢复系统光标。</div>
                </v-col>
                <v-col cols="12" sm="4" class="d-flex justify-sm-end mt-2 mt-sm-0">
                  <v-switch
                    :model-value="isAdaptiveCursorEnabled"
                    color="primary"
                    inset
                    hide-details
                    @update:model-value="toggleAdaptiveCursor"
                  />
                </v-col>
              </v-row>
              <v-divider />
              <v-row align="center" no-gutters>
                <v-col cols="12" sm="8">
                  <div class="text-subtitle-1 font-weight-medium">工具栏标题滚动方向</div>
                  <div class="setup-caption">切换页面时标题的滚动动画方向。</div>
                </v-col>
                <v-col cols="12" sm="4" class="d-flex justify-sm-end mt-2 mt-sm-0">
                  <v-btn-toggle
                    :model-value="titleRollDirection"
                    mandatory
                    divided
                    @update:model-value="selectTitleRollDirection"
                  >
                    <v-btn value="top-down">从上往下</v-btn>
                    <v-btn value="bottom-up">从下往上</v-btn>
                  </v-btn-toggle>
                </v-col>
              </v-row>
              <v-alert
                v-if="settingsError"
                type="error"
                variant="tonal"
                density="compact"
                :text="settingsError"
              />
            </div>
          </template>

          <template #item.3>
            <div class="setup-step">
              <v-list :items="CANVAS_TIPS" lines="two" density="compact" class="setup-list">
                <template #prepend="{ item }">
                  <v-avatar color="primary" variant="tonal" size="36" class="mr-3">
                    <v-icon :icon="item.icon" size="18" />
                  </v-avatar>
                </template>
              </v-list>
              <v-expansion-panels multiple flat variant="accordion">
                <v-expansion-panel v-for="group in FEATURE_GROUPS" :key="group.title">
                  <v-expansion-panel-title>
                    <v-icon :icon="group.icon" color="primary" size="20" class="mr-3" />
                    <span class="font-weight-medium">{{ group.title }}</span>
                  </v-expansion-panel-title>
                  <v-expansion-panel-text>
                    <v-list :items="group.items" lines="two" density="compact" class="setup-list">
                      <template #prepend="{ item }">
                        <v-icon :icon="item.icon" size="18" class="mr-3 text-medium-emphasis" />
                      </template>
                    </v-list>
                  </v-expansion-panel-text>
                </v-expansion-panel>
              </v-expansion-panels>
            </div>
          </template>
        </v-stepper>
      </div>

      <v-divider />
      <v-card-actions class="setup-actions">
        <!-- 声明必须被确认，未勾选时连跳过也封住，否则没人会读 -->
        <v-btn
          variant="text"
          :disabled="step === FIRST_STEP && !isWelcomeAcknowledged"
          @click="finishFirstRunSetup"
          >跳过引导</v-btn
        >
        <v-spacer />
        <v-btn
          v-if="step > FIRST_STEP"
          variant="text"
          :prepend-icon="mdiArrowLeft"
          @click="goToStep(step - 1)"
          >上一步</v-btn
        >
        <v-btn
          v-if="!isLastStep"
          color="primary"
          :append-icon="mdiArrowRight"
          :disabled="!canGoNext"
          @click="goToStep(step + 1)"
          >下一步</v-btn
        >
        <v-btn v-else color="primary" :prepend-icon="mdiCheck" @click="finishFirstRunSetup"
          >开始使用</v-btn
        >
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.setup-card {
  max-height: 100%;
}

.setup-card--fullscreen {
  height: 100%;
}

.setup-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.setup-step {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.setup-list {
  background: transparent;
}

.setup-caption {
  color: rgba(var(--v-theme-on-surface), 0.68);
}

.setup-actions {
  gap: 8px;
  flex-wrap: wrap;
}

.welcome {
  text-align: center;
}

.welcome-brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

/* 入场按图标 → 标题 → 标语 → 说明依次浮现，nth-child 控制节奏 */
.welcome-brand > * {
  animation: welcome-rise 480ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.welcome-brand > *:nth-child(2) {
  animation-delay: 80ms;
}

.welcome-brand > *:nth-child(3) {
  animation-delay: 160ms;
}

.welcome-brand > *:nth-child(4) {
  animation-delay: 240ms;
}

.welcome-meta,
.welcome-link,
.welcome-footer {
  animation: welcome-rise 480ms cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: 320ms;
}

.welcome-meta {
  animation-delay: 280ms;
}

.welcome-logo {
  animation:
    welcome-rise 520ms cubic-bezier(0.22, 1, 0.36, 1) both,
    welcome-pulse 3.2s ease-in-out 640ms infinite;
}

.welcome-title {
  margin: 0;
  font-size: 1.6rem;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.welcome-tagline {
  margin: 0;
  font-size: 1rem;
  font-weight: 500;
}

.welcome-link {
  text-transform: none;
}

.welcome-footer {
  margin: 0;
  color: rgba(var(--v-theme-on-surface), 0.55);
  font-size: 0.78rem;
}

.welcome-acks {
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
}

@keyframes welcome-rise {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes welcome-pulse {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba(var(--v-theme-primary), 0);
  }
  50% {
    box-shadow: 0 0 24px 4px rgba(var(--v-theme-primary), 0.28);
  }
}

@media (prefers-reduced-motion: reduce) {
  .welcome-brand > *,
  .welcome-meta,
  .welcome-link,
  .welcome-footer,
  .welcome-logo {
    animation: none;
  }
}
</style>
