import { createVuetify } from 'vuetify';
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg';
import 'vuetify/styles';
import { md3 } from 'vuetify/blueprints';
import { VLoadingIndicator } from 'vuetify/labs/VLoadingIndicator';
import { VCommandPalette } from 'vuetify/labs/VCommandPalette';

const vuetify = createVuetify({
  components: {
    VLoadingIndicator,
    VCommandPalette,
  },
  theme: {
    defaultTheme: 'light',
  },
  icons: {
    defaultSet: 'mdi',
    aliases,
    sets: {
      mdi,
    },
  },
  blueprint: md3,
  defaults: {
    global: {
      density: 'comfortable',
    },
    // 默认 elevated 与 surface 同色，按钮组看不出边界，统一改用 tonal 淡底
    VBtnToggle: {
      variant: 'tonal',
    },
  },
});

export const defaultThemes = {
  light: {
    ...vuetify.theme.themes.value.light,
    colors: { ...vuetify.theme.themes.value.light.colors },
  },
  dark: {
    ...vuetify.theme.themes.value.dark,
    colors: { ...vuetify.theme.themes.value.dark.colors },
  },
};

export default vuetify;
