import { createApp } from 'vue';
import vuetify from '../Vuetify';
import { restoreAppearance } from '../utils/restoreAppearance';
import CaptureApp from './CaptureApp.vue';

createApp(CaptureApp).use(vuetify).mount('#app');
void restoreAppearance().catch((error) => console.error('恢复截图窗口外观失败：', error));
