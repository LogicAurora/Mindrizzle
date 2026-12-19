<script setup lang="ts">
import { isTauri } from '@tauri-apps/api/core';
import {
  mdiAlertCircleOutline,
  mdiCheck,
  mdiClockOutline,
  mdiClose,
  mdiContentCopy,
  mdiCpu64Bit,
  mdiDownload,
  mdiGithub,
  mdiInformationOutline,
  mdiLaptop,
  mdiMonitor,
  mdiMonitorScreenshot,
  mdiPalette,
  mdiSourceCommit,
  mdiTagOutline,
  mdiTranslate,
  mdiWeb,
  mdiWindowMaximize,
} from '@mdi/js';
import { computed, ref } from 'vue';
import { useTheme } from 'vuetify';

import packageInfo from '../../../package.json';
import appIconUrl from '../../../src-tauri/icons/source/app-icon.png';
import AboutUpdatePanel from './AboutUpdatePanel.vue';
import MdrSettingsPageBase from './MdrSettingsPageBase.vue';
import { useSecretKnock } from '../../utils/easterEggs';
import { saveDeveloperMode } from '../../utils/developerMode';
import { pendingSettingsTab } from '../../utils/settingsTabIntent';
import { BRAND_CHINESE_TAGLINE, BRAND_ENGLISH_TAGLINE } from '../../utils/brandCopy';

const gitCommit = import.meta.env.VITE_GIT_HASH || '未知';
const isCopyComplete = ref(false);
const copyError = ref('');
const appVersion = packageInfo.version;
// 版权年份固定为发布年，不随运行年份漂移
const COPYRIGHT_YEAR = 2026;

const theme = useTheme();
const isSystemInfoOpen = ref(false);

const environment = computed(() => (isTauri() ? 'Tauri 桌面应用' : '浏览器预览'));
const systemPlatform = navigator.platform || '未知';
const browserInfo = navigator.userAgent;
const screenSize = `${window.screen.width} × ${window.screen.height}`;

interface SystemInfoRow {
  label: string;
  value: string;
  icon: string;
  isMono?: boolean;
}

const systemInfoItems = computed<SystemInfoRow[]>(() => {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memory = nav.deviceMemory ? `${nav.deviceMemory} GB` : '不可用';
  const scheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? '深色' : '浅色';
  return [
    { label: '应用版本', value: `v${appVersion}`, icon: mdiTagOutline },
    { label: 'Git 提交', value: gitCommit, icon: mdiSourceCommit },
    { label: '运行环境', value: environment.value, icon: mdiMonitor },
    { label: '系统平台', value: systemPlatform, icon: mdiLaptop },
    { label: '屏幕尺寸', value: screenSize, icon: mdiMonitorScreenshot },
    {
      label: '窗口尺寸',
      value: `${window.innerWidth} × ${window.innerHeight}`,
      icon: mdiWindowMaximize,
    },
    { label: '设备像素比', value: String(window.devicePixelRatio), icon: mdiMonitorScreenshot },
    { label: '语言', value: navigator.language, icon: mdiTranslate },
    {
      label: '时区',
      value: Intl.DateTimeFormat().resolvedOptions().timeZone,
      icon: mdiClockOutline,
    },
    {
      label: 'CPU 核心数',
      value: String(navigator.hardwareConcurrency || '未知'),
      icon: mdiCpu64Bit,
    },
    { label: '设备内存', value: memory, icon: mdiCpu64Bit },
    { label: '界面主题', value: theme.name.value, icon: mdiPalette },
    { label: '色彩偏好', value: scheme, icon: mdiPalette },
    { label: 'Tauri API', value: packageInfo.dependencies['@tauri-apps/api'], icon: mdiWeb },
    { label: '浏览器标识', value: browserInfo, icon: mdiWeb, isMono: true },
  ];
});

const quickLinks = [
  {
    name: '源代码',
    url: 'https://github.com/LogicAurora/Mindrizzle',
    icon: mdiGithub,
  },
  {
    name: '问题反馈',
    url: 'https://github.com/LogicAurora/Mindrizzle/issues',
    icon: mdiAlertCircleOutline,
  },
  {
    name: '版本发布',
    url: 'https://github.com/LogicAurora/Mindrizzle/releases',
    icon: mdiDownload,
  },
];

const openSourceProjects = [
  { name: 'Vue', url: 'https://github.com/vuejs/core' },
  { name: 'Vuetify', url: 'https://github.com/vuetifyjs/vuetify' },
  { name: 'Tauri', url: 'https://github.com/tauri-apps/tauri' },
  { name: 'ProseKit', url: 'https://github.com/ocavue/prosekit' },
  { name: 'ProseMirror', url: 'https://github.com/ProseMirror/prosemirror' },
  { name: 'KaTeX', url: 'https://github.com/KaTeX/KaTeX' },
  { name: 'highlight.js', url: 'https://github.com/highlightjs/highlight.js' },
  { name: 'Excalifont', url: 'https://github.com/excalidraw/excalidraw' },
  { name: '小赖字体', url: 'https://github.com/lxgw/kose-font' },
];

const diagnosticText = computed(() =>
  systemInfoItems.value.map((item) => `${item.label}：${item.value}`).join('\n'),
);

async function copyDiagnostics() {
  try {
    await navigator.clipboard.writeText(diagnosticText.value);
    isCopyComplete.value = true;
    copyError.value = '';
    window.setTimeout(() => {
      isCopyComplete.value = false;
    }, 2000);
  } catch {
    copyError.value = '无法访问剪贴板，请检查系统权限。';
  }
}

const knockVersion = useSecretKnock(() => {
  void openDeveloperTab();
});

const snackbar = ref(false);

function openDeveloperTab() {
  snackbar.value = true;
  void saveDeveloperMode(true).catch(() => undefined);
  pendingSettingsTab.value = 'developer';
}
</script>

<template>
  <MdrSettingsPageBase>
    <!-- 品牌横幅 -->
    <template #header>
      <v-card class="about-hero fade-in" variant="tonal" color="primary">
        <v-card-text class="pa-6">
          <div class="about-hero-main">
            <v-avatar class="about-hero-logo" rounded="lg" variant="flat">
              <v-img :src="appIconUrl" alt="" />
            </v-avatar>
            <div class="about-hero-copy">
              <div class="about-hero-eyebrow">{{ BRAND_ENGLISH_TAGLINE }}</div>
              <h1 class="about-hero-title">Mindrizzle</h1>
              <p class="about-hero-tagline">{{ BRAND_CHINESE_TAGLINE }}</p>
            </div>
            <div class="about-hero-actions">
              <v-btn
                v-for="link in quickLinks"
                :key="link.name"
                :icon="link.icon"
                :href="link.url"
                target="_blank"
                rel="noopener noreferrer"
                :aria-label="link.name"
                :title="link.name"
                variant="text"
                size="small"
              />
            </div>
          </div>

          <div class="about-hero-meta">
            <div class="about-hero-chips">
              <v-chip
                class="about-hero-version"
                size="small"
                variant="flat"
                color="primary"
                :prepend-icon="mdiTagOutline"
                title="点击版本号"
                @click="knockVersion"
              >
                v{{ appVersion }}
              </v-chip>
              <span class="hero-meta-text">
                <v-icon :icon="mdiSourceCommit" size="14" />
                {{ gitCommit }}
              </span>
              <span class="hero-meta-text">
                <v-icon :icon="mdiMonitor" size="14" />
                {{ environment }}
              </span>
            </div>
            <v-btn
              :prepend-icon="mdiInformationOutline"
              variant="text"
              size="small"
              @click="isSystemInfoOpen = true"
            >
              系统信息
            </v-btn>
          </div>
        </v-card-text>
      </v-card>
    </template>

    <AboutUpdatePanel />
    <v-divider class="my-6" />
    <!-- 开源鸣谢 -->
    <section class="settings-section credits-section">
      <div class="settings-section-head">
        <div>
          <div class="settings-section-title">开源鸣谢</div>
          <div class="settings-section-caption">
            感谢以下项目与社区贡献者，让 Mindrizzle 得以持续成长。
          </div>
        </div>
      </div>
      <v-infinite-carousel class="keyword-strip" gap="3rem" tabindex="-1" draggable mask>
        <template #separator>
          <span class="separator">//</span>
        </template>
        <a
          v-for="project in openSourceProjects"
          :key="project.name"
          :href="project.url"
          target="_blank"
          rel="noopener noreferrer"
          class="keyword"
        >
          <span>{{ project.name }}</span>
        </a>
      </v-infinite-carousel>
      <div class="font-credits">
        <p class="font-credits-title">画布、批注与富文本使用以下字体：</p>
        <p>
          <a
            href="https://github.com/excalidraw/excalidraw"
            target="_blank"
            rel="noopener noreferrer"
          >
            Excalifont
          </a>
          — Copyright © 2024 Excalidraw · SIL Open Font License 1.1 ·
          <a
            href="https://github.com/LogicAurora/Mindrizzle/blob/main/license/Excalifont/OFL.txt"
            target="_blank"
            rel="noopener noreferrer"
          >
            许可证
          </a>
        </p>
        <p>
          <a href="https://github.com/lxgw/kose-font" target="_blank" rel="noopener noreferrer">
            小赖字体
          </a>
          — Copyright © 2020–2024 LXGW；Copyright © 2014 Nozomi Seto · SIL Open Font License 1.1 ·
          <a
            href="https://github.com/LogicAurora/Mindrizzle/blob/main/license/%E5%B0%8F%E8%B5%96%E5%AD%97%E4%BD%93/OFL.txt"
            target="_blank"
            rel="noopener noreferrer"
          >
            许可证
          </a>
        </p>
      </div>
    </section>

    <!-- 版权 -->
    <footer class="about-footer">
      <div class="footer-links">
        <a
          href="https://github.com/LogicAurora/Mindrizzle/graphs/contributors"
          target="_blank"
          rel="noopener noreferrer"
        >
          贡献者
        </a>
        <span class="footer-dot">·</span>
        <a
          href="https://github.com/LogicAurora/Mindrizzle/blob/main/LICENSE"
          target="_blank"
          rel="noopener noreferrer"
        >
          GPL-3.0-only
        </a>
        <span>特别感谢每一位为Mindrizzle做出贡献的开发者！！！</span>
      </div>
      <div class="footer-copy">
        Copyright © {{ COPYRIGHT_YEAR }} 胡刘嘉毅 and the LogicAurora Authors
      </div>
    </footer>

    <v-dialog v-model="isSystemInfoOpen" max-width="640">
      <v-card>
        <div class="sysinfo-head">
          <div>
            <div class="sysinfo-title">系统信息</div>
            <div class="sysinfo-caption">当前运行环境的详细参数</div>
          </div>
          <div class="sysinfo-actions">
            <v-btn
              :prepend-icon="isCopyComplete ? mdiCheck : mdiContentCopy"
              :color="isCopyComplete ? 'success' : 'primary'"
              variant="tonal"
              size="small"
              @click="copyDiagnostics"
            >
              {{ isCopyComplete ? '已复制' : '复制全部' }}
            </v-btn>
            <v-btn
              :icon="mdiClose"
              variant="text"
              size="small"
              aria-label="关闭"
              @click="isSystemInfoOpen = false"
            />
          </div>
        </div>
        <v-divider />
        <div class="sysinfo-list">
          <div v-for="item in systemInfoItems" :key="item.label" class="sysinfo-row">
            <v-icon :icon="item.icon" size="16" class="sysinfo-icon" />
            <span class="sysinfo-label">{{ item.label }}</span>
            <span class="sysinfo-value" :class="{ 'sysinfo-value--mono': item.isMono }">
              {{ item.value }}
            </span>
          </div>
        </div>
        <v-alert
          v-if="copyError"
          class="ma-4 mt-0"
          density="compact"
          type="error"
          variant="tonal"
          :icon="mdiAlertCircleOutline"
        >
          {{ copyError }}
        </v-alert>
      </v-card>
    </v-dialog>

    <v-snackbar v-model="snackbar" :timeout="3000" location="bottom"> 已开启开发者模式 </v-snackbar>
  </MdrSettingsPageBase>
</template>

<style scoped>
/* ---------- Hero ---------- */
.about-hero {
  overflow: hidden;
  color: rgb(var(--v-theme-on-surface));
}

.about-hero-main {
  display: flex;
  align-items: flex-start;
  gap: 20px;
}

.about-hero-logo {
  /* 尺寸写在这里覆盖 Vuetify density 默认值；用 size prop 会注入内联样式，
     小屏媒体查询改不动高度，logo 会被拉成 60×80 */
  flex: 0 0 72px;
  width: 72px;
  height: 72px;
  background: transparent;
}

.about-hero-copy {
  min-width: 0;
  flex: 1;
  padding-top: 2px;
}

.about-hero-eyebrow {
  font-size: 0.68rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  opacity: 0.55;
}

.about-hero-title {
  margin: 8px 0 0;
  font-size: 2rem;
  font-weight: 500;
  line-height: 1.1;
  letter-spacing: -0.02em;
}

.about-hero-tagline {
  max-width: 540px;
  margin: 8px 0 0;
  font-size: 0.9rem;
  line-height: 1.6;
  opacity: 0.75;
}

.about-hero-actions {
  display: flex;
  flex: none;
  gap: 2px;
  margin-left: auto;
}

.about-hero-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.08);
}

.about-hero-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.about-hero-version {
  cursor: pointer;
}

.hero-meta-text {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), 0.62);
}

/* ---------- 系统信息弹窗 ---------- */
.sysinfo-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px 12px;
}

.sysinfo-title {
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.4;
}

.sysinfo-caption {
  margin-top: 2px;
  font-size: 0.78rem;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.sysinfo-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.sysinfo-list {
  max-height: 60vh;
  overflow-y: auto;
  padding: 8px 20px 16px;
}

.sysinfo-row {
  display: grid;
  grid-template-columns: 16px 96px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  padding: 8px 0;
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.07);
  font-size: 0.82rem;
}

.sysinfo-row:last-child {
  border-bottom: none;
}

.sysinfo-icon {
  margin-top: 2px;
  color: rgb(var(--v-theme-primary));
}

.sysinfo-label {
  color: rgba(var(--v-theme-on-surface), 0.58);
}

.sysinfo-value {
  color: rgb(var(--v-theme-on-surface));
  font-weight: 500;
  overflow-wrap: anywhere;
}

.sysinfo-value--mono {
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
  font-size: 0.72rem;
  font-weight: 400;
  line-height: 1.55;
  color: rgba(var(--v-theme-on-surface), 0.72);
}

/* ---------- 鸣谢 ---------- */
.keyword-strip {
  padding-block: 8px;
  font-size: 1.75rem;
  font-weight: 900;
  user-select: none;
  cursor: grab;
}
.keyword-strip:active {
  cursor: grabbing;
}

.keyword {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding-block: 1rem;
  color: rgb(var(--v-theme-on-surface));
  font-style: italic;
  text-transform: uppercase;
  text-decoration: none;
  white-space: nowrap;
  opacity: 0.5;
  transition: opacity 0.3s;
}
.keyword:hover {
  opacity: 1;
}

.separator {
  display: block;
  margin-top: -4px;
  letter-spacing: 0.2em;
  opacity: 0.5;
}

.font-credits {
  margin-top: 16px;
  padding: 12px 16px;
  border-left: 2px solid rgba(var(--v-theme-primary), 0.4);
  border-radius: 0 8px 8px 0;
  background: rgba(var(--v-theme-primary), 0.04);
}

.font-credits-title {
  margin: 0 0 6px;
  font-size: 0.75rem;
  font-weight: 500;
  color: rgb(var(--v-theme-on-surface));
}

.font-credits p {
  margin: 0;
  font-size: 0.75rem;
  line-height: 1.6;
  color: rgba(var(--v-theme-on-surface), 0.65);
}

.font-credits p + p {
  margin-top: 4px;
}

.font-credits a {
  color: rgb(var(--v-theme-primary));
  text-decoration: none;
}

.font-credits a:hover {
  text-decoration: underline;
}

/* ---------- 页脚 ---------- */
.about-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 20px;
  margin-top: 32px;
  padding-top: 16px;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.08);
  color: rgba(var(--v-theme-on-surface), 0.55);
  font-size: 0.75rem;
}

.footer-links {
  display: flex;
  align-items: center;
  gap: 6px;
}

.footer-links a {
  color: rgb(var(--v-theme-primary));
  text-decoration: none;
}
.footer-links a:hover {
  text-decoration: underline;
}

.footer-dot {
  opacity: 0.5;
}

/* ---------- 入场 ---------- */
.fade-in {
  animation: fade-in 0.5s ease both;
}
@keyframes fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

/* ---------- 响应式 ---------- */
@media (max-width: 600px) {
  .about-hero :deep(.v-card-text) {
    padding: 16px !important;
  }
  .about-hero-main {
    gap: 14px;
  }
  .about-hero-logo {
    flex-basis: 56px;
    width: 56px;
    height: 56px;
  }
  .about-hero-actions {
    flex-direction: column;
  }
  .about-hero-title {
    font-size: 1.6rem;
  }
  .about-hero-tagline {
    font-size: 0.85rem;
  }
  .sysinfo-row {
    grid-template-columns: 16px 1fr;
  }
  .sysinfo-value {
    grid-column: 1 / -1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .about-hero-version {
    transition: none !important;
  }
}
</style>
