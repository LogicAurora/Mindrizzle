import { getSetting } from './settingsStore';
import { APPEARANCE_SETTING_KEY, isAppearancePreference } from './appearancePreference';
import vuetify, { defaultThemes } from '../Vuetify';

export async function restoreAppearance() {
  const preference = await getSetting<unknown>(APPEARANCE_SETTING_KEY);
  if (!isAppearancePreference(preference)) return;
  applySavedColors(
    vuetify.theme.themes.value.light.colors,
    defaultThemes.light.colors,
    preference.lightColors,
  );
  applySavedColors(
    vuetify.theme.themes.value.dark.colors,
    defaultThemes.dark.colors,
    preference.darkColors,
  );
  await vuetify.theme.change(preference.theme);
}

function applySavedColors(
  target: object,
  defaults: object,
  savedColors: Record<string, string | number>,
) {
  const validColors = Object.fromEntries(
    Object.entries(savedColors).filter(([name]) =>
      Object.prototype.hasOwnProperty.call(defaults, name),
    ),
  );
  Object.assign(target, validColors);
}
