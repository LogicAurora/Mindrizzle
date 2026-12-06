import { createApp } from 'vue';
import vuetify from '../Vuetify';
import { restoreAppearance } from '../utils/restoreAppearance';
import FloatMenu from './FloatMenu.vue';

createApp(FloatMenu).use(vuetify).mount('#app');
void restoreAppearance().catch((error) => console.error('恢复悬浮菜单外观失败：', error));
