<script setup lang="ts">
import { isTauri } from '@tauri-apps/api/core';
import { onMounted, onUnmounted, ref } from 'vue';
import { PhysicalPosition, PhysicalSize } from '@tauri-apps/api/dpi';
import { currentMonitor, getCurrentWindow } from '@tauri-apps/api/window';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { emit, listen } from '@tauri-apps/api/event';
import { exit } from '@tauri-apps/plugin-process';
import { mdiCameraOutline, mdiRecordCircleOutline } from '@mdi/js';
import { invokeCommand } from '../utils/invoke';
import { getSetting } from '../utils/settingsStore';

type MenuAction = 'capture' | 'open-main' | 'settings' | 'exit';

const ORB_SIZE = 36;
const ORB_MARGIN = 8;
const POINTER_DRAG_THRESHOLD = 8;
const DOCK_THRESHOLD = 24;
const MENU_SIZE = { width: 280, height: 320 };
type DockSide = 'left' | 'right' | 'top' | 'bottom';
type DockTarget = { side: DockSide; position: PhysicalPosition };
type DockBounds = {
  position: PhysicalPosition;
  size: PhysicalSize;
  monitor: NonNullable<Awaited<ReturnType<typeof currentMonitor>>>;
};
const isBrowserPreview =
  !isTauri() && new URLSearchParams(window.location.search).get('preview') === '1';
const menuOpen = ref(false);
const busy = ref(false);
const status = ref<'idle' | 'success' | 'error'>('idle');
const statusText = ref('');
const dockSide = ref<DockSide | null>(null);
const stopListeners: Array<() => void> = [];
let menuWindowPromise: Promise<WebviewWindow> | null = null;
let pointerStart: { x: number; y: number } | null = null;
let dragging = false;
let ignoreClick = false;

const startCapture = async (event?: MouseEvent | KeyboardEvent) => {
  if (busy.value || ignoreClick) return;
  if (isBrowserPreview) {
    window.parent.postMessage({ type: 'float-preview-menu' }, window.location.origin);
    return;
  }
  busy.value = true;
  status.value = 'idle';
  try {
    const mode = event?.altKey ? 'previous' : event?.shiftKey ? 'full' : 'select';
    await invokeCommand<void>('start_screenshot_session', { mode });
  } catch (error) {
    status.value = 'error';
    statusText.value = String(error);
  } finally {
    busy.value = false;
  }
};

const onPointerDown = (event: PointerEvent) => {
  if (event.button !== 0) return;
  pointerStart = { x: event.screenX, y: event.screenY };
  dragging = false;
};

const onPointerMove = (event: PointerEvent) => {
  if (!pointerStart || dragging) return;
  if (
    Math.hypot(event.screenX - pointerStart.x, event.screenY - pointerStart.y) <=
    POINTER_DRAG_THRESHOLD
  ) {
    return;
  }
  dragging = true;
  void getCurrentWindow().startDragging();
};

const findDockTarget = (
  position: PhysicalPosition,
  size: PhysicalSize,
  monitor: NonNullable<Awaited<ReturnType<typeof currentMonitor>>>,
): DockTarget | null => {
  const area = monitor.workArea;
  const right = area.position.x + area.size.width;
  const bottom = area.position.y + area.size.height;
  const edges: Array<{ side: DockSide; distance: number }> = [
    { side: 'left', distance: Math.abs(position.x - area.position.x) },
    { side: 'right', distance: Math.abs(right - position.x - size.width) },
    { side: 'top', distance: Math.abs(position.y - area.position.y) },
    { side: 'bottom', distance: Math.abs(bottom - position.y - size.height) },
  ];
  const nearest = edges.reduce((closest, edge) =>
    edge.distance < closest.distance ? edge : closest,
  );
  if (nearest.distance > DOCK_THRESHOLD * monitor.scaleFactor) return null;
  return {
    side: nearest.side,
    position: getDockPosition(nearest.side, { position, size, monitor }),
  };
};

const getDockPosition = (side: DockSide, bounds: DockBounds) => {
  const { position, size, monitor } = bounds;
  const area = monitor.workArea;
  const x =
    side === 'left'
      ? area.position.x
      : side === 'right'
        ? area.position.x + area.size.width - size.width
        : position.x;
  const y =
    side === 'top'
      ? area.position.y
      : side === 'bottom'
        ? area.position.y + area.size.height - size.height
        : position.y;
  return new PhysicalPosition(x, y);
};

const dockToNearestEdge = async () => {
  const window = getCurrentWindow();
  const monitor = await currentMonitor();
  if (!monitor) throw new Error('无法识别悬浮球所在显示器');
  const [position, size] = await Promise.all([window.outerPosition(), window.outerSize()]);
  const target = findDockTarget(position, size, monitor);
  if (!target) return;
  await window.setPosition(target.position);
  dockSide.value = target.side;
};

const settleFloatWindow = async () => {
  const window = getCurrentWindow();
  await dockToNearestEdge();
  await window.setAlwaysOnTop(true);
};

const onPointerUp = () => {
  const didDrag = pointerStart && dragging;
  if (didDrag) {
    ignoreClick = true;
    requestAnimationFrame(() => (ignoreClick = false));
    void settleFloatWindow().catch((error) => {
      status.value = 'error';
      statusText.value = String(error);
    });
  }
  pointerStart = null;
};

const createMenuWindow = () => {
  const menu = new WebviewWindow('float-menu', {
    url: 'float-menu.html',
    title: 'Mindrizzle',
    width: MENU_SIZE.width,
    height: MENU_SIZE.height,
    resizable: false,
    decorations: false,
    transparent: true,
    shadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focus: false,
    visible: false,
  });
  return new Promise<WebviewWindow>((resolve, reject) => {
    void menu.once('tauri://created', () => resolve(menu));
    void menu.once<string>('tauri://error', (event) => reject(new Error(event.payload)));
  }).catch((error) => {
    menuWindowPromise = null;
    throw error;
  });
};

const getMenuWindow = async () => {
  const existing = await WebviewWindow.getByLabel('float-menu');
  if (existing) return existing;
  menuWindowPromise ??= createMenuWindow();
  return menuWindowPromise;
};

const centerMenuWindow = async (menu: WebviewWindow) => {
  const [monitor, scaleFactor] = await Promise.all([
    currentMonitor(),
    getCurrentWindow().scaleFactor(),
  ]);
  if (!monitor) throw new Error('无法识别悬浮球所在显示器');
  const width = Math.round(MENU_SIZE.width * scaleFactor);
  const height = Math.round(MENU_SIZE.height * scaleFactor);
  const x = monitor.position.x + Math.round((monitor.size.width - width) / 2);
  const y = monitor.position.y + Math.round((monitor.size.height - height) / 2);
  await menu.setPosition(new PhysicalPosition(x, y));
};

const openMenu = async () => {
  if (isBrowserPreview) {
    window.parent.postMessage({ type: 'float-preview-menu' }, window.location.origin);
    return;
  }
  if (menuOpen.value) return;
  menuOpen.value = true;
  try {
    const menu = await getMenuWindow();
    await centerMenuWindow(menu);
    await menu.show();
    await menu.setFocus();
  } catch (error) {
    menuOpen.value = false;
    status.value = 'error';
    statusText.value = String(error);
  }
};

const closeMenu = async () => {
  menuOpen.value = false;
  const menu = await WebviewWindow.getByLabel('float-menu');
  await menu?.hide();
};

const openMain = async () => {
  try {
    await closeMenu();
    const main = await WebviewWindow.getByLabel('main');
    if (!main) throw new Error('主窗口尚未创建');
    await main.show();
    await main.setFocus();
    await getCurrentWindow().hide();
    return true;
  } catch (error) {
    status.value = 'error';
    statusText.value = String(error);
    return false;
  }
};

const openSettings = async () => {
  if (!(await openMain())) return;
  try {
    await emit('open-capture-settings');
  } catch (error) {
    status.value = 'error';
    statusText.value = String(error);
  }
};

const isMenuAction = (action: unknown): action is MenuAction =>
  action === 'capture' || action === 'open-main' || action === 'settings' || action === 'exit';

const handleMenuAction = async (action: MenuAction) => {
  await closeMenu();
  if (action === 'capture') await startCapture();
  else if (action === 'open-main') await openMain();
  else if (action === 'settings') await openSettings();
  else exit(0);
};

onMounted(async () => {
  if (!isTauri()) return;
  const savedShortcut = await getSetting<string>('screenshot:shortcut').catch(() => null);
  if (savedShortcut) {
    await invokeCommand<void>('set_screenshot_shortcut', { accelerator: savedShortcut }).catch(
      (error) => {
        status.value = 'error';
        statusText.value = String(error);
      },
    );
  }
  stopListeners.push(
    await listen<string>('capture-error', (event) => {
      status.value = 'error';
      statusText.value = event.payload;
    }),
    await listen<string>('capture-success', (event) => {
      status.value = 'success';
      statusText.value = event.payload;
      setTimeout(() => (status.value = 'idle'), 800);
    }),
    await listen<unknown>('float-menu-action', (event) => {
      if (isMenuAction(event.payload)) void handleMenuAction(event.payload);
    }),
    await listen('float-menu-closed', () => {
      menuOpen.value = false;
    }),
  );
});

onUnmounted(() => stopListeners.forEach((stop) => stop()));
</script>

<template>
  <v-app :class="['float-app', dockSide ? `dock-${dockSide}` : '']">
    <v-btn
      class="capture-orb"
      :color="status === 'error' ? 'error' : status === 'success' ? 'tertiary' : 'primary'"
      variant="tonal"
      :size="ORB_SIZE"
      :style="{ margin: `${ORB_MARGIN}px` }"
      rounded="lg"
      elevation="2"
      :icon="status === 'success' ? mdiRecordCircleOutline : mdiCameraOutline"
      :aria-label="statusText || '截图并插入笔记'"
      :loading="busy"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @click.stop="startCapture"
      @contextmenu.prevent="openMenu"
    />
    <v-snackbar
      :model-value="status === 'error'"
      color="error"
      location="left"
      :timeout="5000"
      @update:model-value="(value) => !value && (status = 'idle')"
      >{{ statusText }}</v-snackbar
    >
  </v-app>
</template>

<style>
html,
body,
#app,
.float-app {
  width: 100%;
  height: 100%;
  margin: 0;
  overflow: visible;
  background: transparent !important;
}

.float-app {
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
}

.capture-orb {
  -webkit-app-region: no-drag;
}

.float-app.dock-left {
  justify-content: flex-start;
}

.float-app.dock-top {
  align-items: flex-start;
}
</style>
