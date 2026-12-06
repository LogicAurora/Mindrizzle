import { createApp } from 'vue';
import vuetify from '../Vuetify';
import { restoreAppearance } from '../utils/restoreAppearance';
import FloatApp from './FloatApp.vue';

createApp(FloatApp).use(vuetify).mount('#app');
void restoreAppearance().catch((error) => console.error('恢复悬浮窗外观失败：', error));
