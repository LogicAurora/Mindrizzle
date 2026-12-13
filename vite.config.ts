import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import vuetify from 'vite-plugin-vuetify';
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import ViteFonts from 'unplugin-fonts/vite';
import path from 'node:path';
import { ViteRsw } from 'vite-plugin-rsw';

const { TAURI_DEV_HOST: host, HOME: homeDir } = process.env;

// bun 的依赖是经 ~/.bun/install/cache 的符号链接暴露的，realpath 后落在 workspace 之外，
// 必须显式放行该缓存目录，否则 Vite 的 fs 守门会拒绝加载 Vuetify 等依赖的样式
const bunCacheDir = homeDir ? `${homeDir}/.bun/install/cache` : undefined;

function getGitHash(): string {
  // 优先使用外部环境变量（CI / tauri-action 场景）
  if (process.env.VITE_GIT_HASH) {
    return process.env.VITE_GIT_HASH;
  }
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'unknown';
  }
}

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [
    vue({
      script: {
        fs: {
          fileExists: (filePath) => fs.existsSync(filePath),
          readFile: (filePath) => fs.readFileSync(filePath, 'utf-8'),
        },
      },
    }),
    vuetify({
      styles: {
        configFile: 'src/styles/settings.scss',
      },
    }),
    ViteFonts({
      fontsource: {
        families: [
          {
            name: 'Roboto',
            weights: [100, 300, 400, 500, 700, 900],
            styles: ['normal', 'italic'],
          },
          {
            name: 'Noto Sans SC',
            weights: [400, 500, 700],
            styles: ['normal'],
          },
        ],
      },
    }),
    ViteRsw(),
  ],
  define: {
    'import.meta.env.VITE_GIT_HASH': JSON.stringify(getGitHash()),
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  resolve: {
    // bun 把依赖 realpath 到缓存目录，包内引用的同级依赖会解析失败，这里强制从项目 node_modules 取
    dedupe: ['vxe-table', '@vxe-ui/core', 'xe-utils', 'dom-zindex', 'prosemirror-model'],
  },
  build: {
    // Tauri 各平台 WebView 均为现代内核，无需为旧浏览器降级转译
    target: 'esnext',
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
        capture: path.resolve(import.meta.dirname, 'capture.html'),
        float: path.resolve(import.meta.dirname, 'float.html'),
        floatMenu: path.resolve(import.meta.dirname, 'float-menu.html'),
      },
    },
  },
  optimizeDeps: {
    entries: ['index.html', 'capture.html', 'float.html', 'float-menu.html', 'src/**/*.{vue,ts}'],
  },
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    fs: {
      allow: ['.', ...(bunCacheDir ? [bunCacheDir] : [])],
    },
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ['**/src-tauri/**'],
    },
  },
}));
