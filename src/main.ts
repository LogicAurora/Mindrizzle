import { createApp } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import App from './App.vue';
import vuetify from './Vuetify.ts';
import Startup from './Views/Startup.vue';
import { routeTransition } from './utils/routeTransition.ts';
import { loadEditorComponent } from './utils/editorRoute';
import { isDeveloperMode, loadDeveloperMode } from './utils/developerMode';
import { restoreAppearance } from './utils/restoreAppearance';
import 'unfonts.css';
import './styles/overrides.css';

const routes = [
  { path: '/', component: Startup, meta: { level: 0, title: '默认画布' } },
  {
    path: '/home',
    component: () => import('./Views/Home.vue'),
    meta: { level: 1, title: '首页' },
  },
  {
    path: '/set',
    component: () => import('./Views/NoteSets.vue'),
    meta: { level: 1, title: '便签集' },
  },
  {
    path: '/workspaces',
    component: () => import('./Views/Workspaces.vue'),
    meta: { level: 1, title: '工作区' },
  },
  {
    path: '/stats',
    component: () => import('./Views/Stats.vue'),
    meta: { level: 2, title: '回顾与统计' },
  },
  {
    path: '/board',
    component: () => import('./Views/NoteBoard.vue'),
    meta: { level: 2, title: '记事板' },
  },
  {
    path: '/editor/:fileName',
    name: 'editor',
    component: loadEditorComponent,
    meta: { level: 100, title: '编辑' },
  },
  {
    path: '/settings/:tab',
    component: () => import('./Views/Settings.vue'),
    meta: { level: 3, title: '设置', toolbarTabs: true },
  },
  {
    path: '/debug',
    component: () => import('./Views/Debug.vue'),
    meta: { level: 4, title: '调试' },
  },
];

const router = createRouter({
  history: createMemoryHistory(),
  routes,
});

router.beforeEach((to, from) => {
  // 调试页属于隐藏入口，直接改 URL 也要拦住
  if (to.path === '/debug' && !isDeveloperMode.value) return '/set';

  const toLevel = (to.meta.level as number) ?? 0;
  const fromLevel = (from.meta.level as number) ?? 0;

  if (toLevel > fromLevel) {
    routeTransition.value = 'VSlideXReverseTransition';
  } else if (toLevel < fromLevel) {
    routeTransition.value = 'VSlideXTransition';
  } else {
    routeTransition.value = 'VFadeTransition';
  }
});

// 匹配懒加载 chunk 取不到的错误文案
const CHUNK_LOAD_ERROR =
  /Failed to fetch dynamically imported module|Importing a module script failed/;
const CHUNK_RELOAD_KEY = 'mindrizzle:chunk-reload';

// 因构建产物更新后旧 chunk 必然 404、只能重载入口恢复，故生产环境限次重载，避免停在空白页
router.onError((error) => {
  if (!import.meta.env.PROD || !CHUNK_LOAD_ERROR.test(String(error))) return;
  if (sessionStorage.getItem(CHUNK_RELOAD_KEY)) return;
  sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
  window.location.reload();
});

router.afterEach(() => sessionStorage.removeItem(CHUNK_RELOAD_KEY));

async function mountApplication() {
  try {
    await loadDeveloperMode();
  } catch (error) {
    console.error('读取开发者模式设置失败：', error);
  }

  try {
    // 启动时还没挂载 DOM，没有内容可过渡；且 View Transition 被中止会让主题静默不生效
    await restoreAppearance();
  } catch (error) {
    console.error('恢复外观设置失败：', error);
  }

  createApp(App).use(vuetify).use(router).mount('#app');
}

void mountApplication();
