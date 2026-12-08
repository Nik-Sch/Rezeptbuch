import { MantineColorScheme, MantineColorSchemeManager } from '@mantine/core';
import { localStorageDarkTheme } from './StorageKeys';

// TODO(mantine): offer 'auto' (follow the system) in the dark-mode switch
/** Keeps the colour scheme in the existing `darkTheme` key (a boolean; absent = follow the system). */
export function darkThemeColorSchemeManager(): MantineColorSchemeManager {
  let listener: ((event: StorageEvent) => void) | undefined;
  const parse = (value: string | null, fallback: MantineColorScheme): MantineColorScheme => {
    if (value === 'true') return 'dark';
    if (value === 'false') return 'light';
    return fallback;
  };
  return {
    get: (defaultValue) => {
      try {
        return parse(window.localStorage.getItem(localStorageDarkTheme), defaultValue);
      } catch {
        return defaultValue;
      }
    },
    set: (value) => {
      try {
        if (value === 'auto') window.localStorage.removeItem(localStorageDarkTheme);
        else window.localStorage.setItem(localStorageDarkTheme, String(value === 'dark'));
      } catch {
        // storage unavailable (private mode): the choice lasts until reload
      }
    },
    subscribe: (onUpdate) => {
      listener = (event) => {
        if (event.storageArea === window.localStorage && event.key === localStorageDarkTheme) {
          onUpdate(parse(event.newValue, 'auto'));
        }
      };
      window.addEventListener('storage', listener);
    },
    unsubscribe: () => {
      if (listener) window.removeEventListener('storage', listener);
    },
    clear: () => window.localStorage.removeItem(localStorageDarkTheme),
  };
}
